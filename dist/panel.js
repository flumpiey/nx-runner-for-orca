// src/protocol.ts
var workspaceKey = (workspace) => workspace ? JSON.stringify([workspace.id, workspace.hostId, workspace.path]) : void 0;
var sorted = (names) => [...new Set(names)].sort();
function canonical(request) {
  const { mode, targets: targets2, projects: projects2, base, head, configuration, parallel } = request;
  const affected = mode === "affected";
  return {
    mode,
    targets: sorted(targets2),
    projects: affected || projects2 === "all" ? "all" : sorted(projects2),
    ...affected && base !== void 0 && { base },
    ...affected && head && { head },
    ...configuration !== void 0 && { configuration },
    ...parallel && { parallel },
    skipCache: request.skipCache,
    exclude: sorted(request.exclude)
  };
}
function titleFor(mode, targets2) {
  const full = `\u23E9 nx ${mode} ${targets2.join(",")}`;
  return full.length > 60 ? `${full.slice(0, 57)}...` : full;
}
function genTitle(id) {
  const full = `\u2728 nx g ${id}`;
  return full.length > 60 ? `${full.slice(0, 57)}...` : full;
}
var STILL_WORKING = "Nx is still working; try again";
var STARTED_UNSAVED = "Nx started in its terminal, but the run was not saved";
var REF = /^[A-Za-z0-9][A-Za-z0-9._/~-]*$/;
var isRef = (value) => value.length <= 200 && REF.test(value);
var refusedText = (value) => /["%^!]|\\$|[\p{Cc}\u2028\u2029\uFEFF]/u.test(value);
var NO_NX_JSON = "No nx.json in this workspace";
var NOT_INSTALLED = "Nx is not installed in this workspace. Run your package install first.";
var SSH_UNSUPPORTED = "SSH workspaces are not supported yet";
var OFF = "Nx Runner is off for this project.";
var OFF_COMMAND = `${OFF} Open the Nx panel and click Enable Nx Runner here.`;

// src/panel/connection.ts
var PING_MS = 4e3;
var LONG_MS = 12e4;
var NO_RESULT_MS = 33e4;
var CHANGED = "The workspace changed; try again";
var StaleReply = class extends Error {
  constructor() {
    super("The reply came after the workspace changed");
  }
};
var LONG = /* @__PURE__ */ new Set([
  "nx.project",
  "nx.run",
  "nx.preview",
  "nx.runMany",
  "nx.generators",
  "nx.generatorSchema",
  "nx.genDryRun",
  "nx.generate",
  "nx.graph",
  "nx.affected"
]);
var RUNS = /* @__PURE__ */ new Set(["nx.run", "nx.runMany", "nx.genDryRun", "nx.generate"]);
var codeOf = (error) => error?.code;
function repeats(name) {
  const left = /* @__PURE__ */ new Map([
    ["conflict", 1],
    ["timeout", 5]
  ]);
  return (error) => {
    const code = codeOf(error);
    if (RUNS.has(name) && code === "timeout" && error.message !== STILL_WORKING) {
      throw error;
    }
    const count = left.get(code);
    if (!count) throw error;
    left.set(code, count - 1);
    return code;
  };
}
function createConnection(bridge, view2) {
  let sessionId;
  let current2;
  let generation2 = 0;
  let opening;
  let held = [];
  let openError;
  let discovering = false;
  let guard;
  function deliver(...[event, payload]) {
    if (payload.sessionId !== sessionId) return;
    if (event === "nx.projects") {
      view2.projects(payload.projects);
      return;
    }
    const detail = payload.state === "failed" && (payload.query ? payload.query === "project" : !discovering);
    if (!detail) watch(payload);
    view2.status(payload, detail);
  }
  function watch({ sessionId: id, state: state2 }) {
    clearTimeout(guard);
    discovering = state2 === "discovering";
    if (!discovering) return;
    guard = setTimeout(() => {
      discovering = false;
      const stderrTail = "No result 330 s after discovery started";
      view2.status({ sessionId: id, state: "failed", stderrTail }, false);
    }, NO_RESULT_MS);
  }
  const receive = (post) => sessionId ? deliver(...post) : held.push(post);
  bridge.on("nx.projects", (payload) => receive(["nx.projects", payload]));
  bridge.on("nx.status", (payload) => receive(["nx.status", payload]));
  async function connect() {
    clearTimeout(guard);
    discovering = false;
    sessionId = void 0;
    held = [];
    try {
      const answer = await bridge.request("nx.open", {});
      sessionId = answer.sessionId;
      const next = workspaceKey(answer.workspace);
      if (next !== current2) generation2++;
      current2 = next;
      view2.opened(answer);
      for (const post of held) deliver(...post);
    } catch (error) {
      openError = error;
      view2.lost(openError);
    }
  }
  function open() {
    opening ??= connect().finally(() => {
      opening = void 0;
    });
    return opening;
  }
  function dropLate(asked) {
    if (generation2 !== asked) throw new StaleReply();
  }
  function dropFailed(asked) {
    if (generation2 !== asked) throw new StaleReply();
  }
  function sameWorkspace(asked) {
    if (generation2 !== asked) throw new Error(CHANGED);
  }
  async function call2(name, input2) {
    const rendered = current2 === void 0 ? void 0 : generation2;
    if (!sessionId) await open();
    if (!sessionId) throw openError;
    const asked = rendered ?? generation2;
    const repeat = repeats(name);
    let long = LONG.has(name);
    for (; ; ) {
      sameWorkspace(asked);
      try {
        const options = long ? { timeoutMs: LONG_MS } : void 0;
        const answer = await bridge.request(name, { ...input2, sessionId }, options);
        dropLate(asked);
        return answer;
      } catch (error) {
        dropFailed(asked);
        if (repeat(error) === "conflict") await open();
        else long = true;
      }
    }
  }
  async function enable(on = true) {
    await call2("nx.enable", { on });
    await open();
  }
  async function ping() {
    if (opening) return;
    if (!sessionId) return open();
    try {
      const answer = await bridge.request("nx.ping", { sessionId });
      if (!answer.current) await open();
      else view2.answered();
    } catch (error) {
      if (codeOf(error) === "conflict") await open();
      else view2.lost(error);
    }
  }
  function start() {
    void open();
    setInterval(() => void ping(), PING_MS);
  }
  return { start, open, ping, call: call2, enable };
}

// src/panel/tree.ts
var TREE_CAP = 500;
var detailOf = (details, name) => Object.hasOwn(details, name) ? details[name] : void 0;
function badge(name, projectType) {
  if (name.endsWith("-e2e")) return "e2e";
  if (projectType === "application") return "app";
  return projectType === "library" ? "lib" : void 0;
}
var targetText = (target) => target.command ?? target.executor ?? "";
function treeRows(names, details, expanded) {
  const rows = names.slice(0, TREE_CAP).map((name) => ({
    name,
    expanded: expanded.has(name),
    detail: detailOf(details, name)
  }));
  const more = names.length > TREE_CAP ? `Filter to see more of ${names.length} projects` : void 0;
  return { rows, more };
}

// src/panel/filter.ts
var DETAIL_MATCHES = 5;
function subsequence(query, text2) {
  const wanted = query.toLowerCase();
  const all = text2.toLowerCase();
  if (!wanted) return 0;
  let best;
  for (let start = all.indexOf(wanted.charAt(0)); start >= 0; start = all.indexOf(wanted.charAt(0), start + 1)) {
    let at = start;
    for (let i = 1; i < wanted.length && at >= 0; i++) at = all.indexOf(wanted.charAt(i), at + 1);
    if (at < 0) break;
    best = Math.min(best ?? Number.POSITIVE_INFINITY, at - start + 1);
  }
  return best;
}
function ranked(query, items, label) {
  return items.flatMap((item) => {
    const text2 = label(item);
    const span = subsequence(query, text2);
    return span === void 0 ? [] : [{ item, span, text: text2 }];
  }).sort(
    (a, b) => a.span - b.span || a.text.length - b.text.length || a.text.localeCompare(b.text)
  ).map((found) => found.item);
}
function matchProjects(query, names) {
  const [part = ""] = query.split(":", 1);
  return part ? ranked(part, names, (name) => name) : names;
}
var detailNames = (query, names) => query ? matchProjects(query, names).slice(0, DETAIL_MATCHES) : [];
var missingDetails = (names, details) => names.filter((name) => !detailOf(details, name));
var taskLabel = (task) => [task.project, task.target, task.configuration].filter(Boolean).join(":");
var asMatch = (task) => ({ task, label: taskLabel(task) });
function matchTasks(query, names, details) {
  if (!query) return [];
  const candidates = names.flatMap(
    (project) => (detailOf(details, project)?.targets ?? []).flatMap(({ name: target, configurations }) => [
      asMatch({ project, target }),
      ...configurations.map((configuration) => asMatch({ project, target, configuration }))
    ])
  );
  return ranked(query, candidates, (match) => match.label);
}
function filterKey({ key: key2, repeat, isComposing }, selected2, count) {
  if (isComposing) return void 0;
  if (key2 === "ArrowDown") return { selected: Math.max(0, Math.min(selected2 + 1, count - 1)) };
  if (key2 === "ArrowUp") return { selected: Math.max(selected2 - 1, 0) };
  if (key2 === "Enter") return { selected: selected2, run: !repeat };
  return key2 === "Escape" ? { selected: 0, clear: true } : void 0;
}
async function loadInTurn(names, load2, stale) {
  for (const name of names) {
    if (stale()) return;
    await load2(name);
  }
}

// src/panel/off.ts
var isOff = (open, status) => open?.enabled === false || status?.state === "off";
var offLines = (open) => (open?.notice?.split("\n") ?? []).filter((line) => line !== OFF);
function blockedState(line) {
  if (line === NO_NX_JSON)
    return {
      icon: "folder",
      title: "No Nx workspace",
      message: "This folder has no nx.json."
    };
  if (line === NOT_INSTALLED)
    return {
      icon: "alert",
      title: "Nx is not installed",
      message: "Run your package install, then check again."
    };
  if (line === SSH_UNSUPPORTED)
    return {
      icon: "folder",
      title: "SSH is not supported yet",
      message: "Focus a local workspace."
    };
  return { icon: "alert", title: "Nx is unavailable", message: line };
}

// src/panel/settings.ts
var TABS = [
  { id: "tasks", label: "Tasks" },
  { id: "run", label: "Run" },
  { id: "generate", label: "Generate" },
  { id: "graph", label: "Graph" },
  { id: "settings", label: "Settings" }
];
var tabsShown = (open, status) => open?.enabled === true && !isOff(open, status);
var notLocal = (open) => !!open?.workspace && open.enabled === null;
var isRemote = (open) => !!open?.workspace?.hostId?.startsWith("runtime:");
var tabsFor = (open, status) => {
  if (tabsShown(open, status)) {
    return isRemote(open) ? TABS.filter(({ id }) => id !== "generate" && id !== "graph") : TABS;
  }
  return notLocal(open) ? TABS.filter(({ id }) => id === "tasks" || id === "graph") : [];
};
var TITLES = {
  runner: "Runner",
  shell: "Terminal shell",
  reuseTerminal: "Reuse terminal",
  recentLimit: "Recent limit",
  discoveryTimeoutSec: "Discovery timeout (seconds)",
  accentColour: "Accent colour",
  accentHex: "Custom colour (#RRGGBB)"
};
var HELP = {
  runner: "The package manager that starts Nx. Auto reads the lock file.",
  shell: "The syntax of the typed command. Auto uses PowerShell on Windows, else POSIX.",
  reuseTerminal: "A repeat run closes the old terminal of that target.",
  recentLimit: "Targets that Recent keeps. Set 0 to hide the list.",
  discoveryTimeoutSec: "How long to wait for Nx to list the projects.",
  accentColour: "The colour of Run buttons, the focus ring and selected items.",
  accentHex: "Used when Accent colour is Custom. The panel can shade it to stay readable."
};
var CHOICES = {
  auto: "Auto",
  bun: "Bun",
  powershell: "PowerShell",
  posix: "POSIX",
  nx: "Nx blue",
  navy: "Navy",
  blue: "Blue",
  green: "Green",
  amber: "Amber",
  red: "Red",
  purple: "Purple",
  grey: "Grey",
  custom: "Custom"
};
var isChanged = (rule, values) => values[rule.key] !== void 0 && values[rule.key] !== rule.default;
var show = (value) => typeof value === "boolean" ? value ? "on" : "off" : String(value);
function facts(rule) {
  const preset = `Default: ${rule.default === "nx" ? CHOICES.nx : show(rule.default)}.`;
  return rule.type === "integer" ? `${preset} Range: ${rule.minimum} to ${rule.maximum}.` : preset;
}
function controlOf(rule) {
  if (rule.type === "boolean") return { kind: "checkbox" };
  if (rule.type === "string") {
    return rule.enum ? { kind: "select", options: rule.enum } : { kind: "colour" };
  }
  return { kind: "number", min: rule.minimum, max: rule.maximum };
}
function parse(rule, raw) {
  if (rule.type !== "integer") return raw;
  return raw.trim() === "" ? Number.NaN : Number(raw);
}
function createSettings(call2) {
  const state2 = {
    values: {},
    rules: [],
    errors: {},
    /** What the user typed in a field and has not sent yet; a redraw must not lose it. */
    drafts: {}
  };
  async function open() {
    const answer = await call2("nx.settings", {});
    state2.values = answer.values;
    state2.rules = answer.rules;
    state2.errors = {};
    state2.drafts = {};
  }
  async function edit(key2, value) {
    delete state2.drafts[key2];
    try {
      const answer = await call2("nx.setting", { key: key2, value });
      state2.values = { ...state2.values, [key2]: answer.value };
      delete state2.errors[key2];
    } catch (error) {
      if (error instanceof StaleReply) throw error;
      console.error(`nx.setting ${key2}: failed`, error);
      state2.errors[key2] = error.message;
    }
  }
  async function reset() {
    for (const rule of state2.rules.filter((each) => isChanged(each, state2.values))) {
      await edit(rule.key, rule.default);
    }
  }
  const draft = (key2, raw) => {
    state2.drafts[key2] = raw;
  };
  return { state: state2, open, edit, reset, draft };
}

// src/panel/gen-form.ts
var NOT_FOUND = "Generator not found";
var CHANGED2 = "The options changed; run the dry run again";
var BUSY = "A dry run is running";
var OPTIONS_GONE = "Some saved options no longer exist";
var empty = () => ({
  generators: void 0,
  schema: void 0,
  lastDryRun: void 0,
  parent: void 0,
  folder: "",
  step: "generator",
  error: void 0,
  note: void 0,
  notes: [],
  query: "",
  listOpen: false,
  active: 0,
  generator: "",
  values: {},
  showDeprecated: false,
  busy: false,
  generating: false
});
var blank = (value) => value === void 0 || value === "" || /^ +$/.test(`${value}`);
function problem(field2, value) {
  if (typeof value !== "string" || blank(value)) return void 0;
  if (field2.kind === "text") return refusedText(value) ? "Character not supported" : void 0;
  if (field2.kind === "number") return /^\d+$/.test(value) ? void 0 : "Whole numbers only";
  return void 0;
}
var missing = (field2, value) => field2.required && field2.kind !== "boolean" && blank(value);
var ready = ({ schema, values }) => !!schema && schema.fields.every((field2) => !blocks(field2, values[field2.name]));
var isDirectory = (field2) => field2.name === "directory" && field2.kind === "text";
function steps({ schema }) {
  const first = { id: "generator", label: "Generator", fields: [] };
  if (!schema) return [first];
  const directory = schema.directories && schema.fields.find(isDirectory);
  const name = schema.fields.find((field2) => field2.name === "name");
  const pair = directory && name ? [name, directory] : [];
  const joined = pair.some((field2) => field2.required) ? pair : [];
  const asked = schema.fields.filter((field2) => field2.required && !joined.includes(field2));
  const own = asked.map((field2) => ({
    id: `opt:${field2.name}`,
    label: field2.name,
    fields: [field2]
  }));
  if (joined.length > 0) own.unshift({ id: "opt:directory", label: "Location", fields: joined });
  const placed = own.flatMap((step) => step.fields);
  const rest = schema.fields.filter((field2) => !placed.includes(field2));
  return [
    first,
    ...own,
    ...rest.length > 0 ? [{ id: "options", label: "Optional settings", fields: rest }] : [],
    { id: "dry", label: "Dry run", fields: [] },
    { id: "generate", label: "Generate", fields: [] }
  ];
}
var blocks = (field2, value) => missing(field2, value) || !!problem(field2, value);
function passable(form, step) {
  if (step.id === "generator") return !!form.schema;
  if (step.id === "dry") return form.lastDryRun?.ok === true;
  if (step.id === "options") return ready(form);
  return step.fields.every((field2) => !blocks(field2, form.values[field2.name]));
}
function current(form) {
  const all = steps(form);
  const asked = all.findIndex((step) => step.id === form.step);
  const stop = all.findIndex((step) => !passable(form, step));
  const last = stop === -1 ? all.length - 1 : stop;
  return all[Math.max(0, Math.min(asked, last))];
}
function folderOf({ schema, values, folder }) {
  if (!schema?.fields.some((field2) => field2.name === "name")) return folder.trim();
  return `${values.name ?? ""}`.trim().split("/").at(-1) ?? "";
}
function directoryValue(form, parent) {
  const folder = folderOf(form);
  if (!parent || !folder) return parent;
  return parent === "." ? folder : `${parent}/${folder}`;
}
var initial = (fields) => Object.fromEntries(
  fields.flatMap((field2) => {
    if (field2.deprecated !== void 0) return [];
    if (field2.default !== void 0) {
      return [
        [field2.name, field2.kind === "boolean" ? field2.default === true : String(field2.default)]
      ];
    }
    return field2.kind === "boolean" && field2.required ? [[field2.name, false]] : [];
  })
);
function requestOf(form) {
  const { schema, values, generator } = form;
  if (!schema || !generator) return void 0;
  const options = {};
  for (const field2 of schema.fields) {
    const value = values[field2.name];
    if (blank(value) || value === void 0) continue;
    options[field2.name] = value;
  }
  return { generator, options };
}
var active = ({ open, status }) => tabsShown(open, status) && open?.runner !== "";
var plural = (count) => `${count} ${count === 1 ? "change" : "changes"}`;
function createGenForm(call2, changed2, announce, drafts = { read: async () => void 0, write: async () => {
} }) {
  const form = empty();
  let restored = false;
  let waiting;
  let sequence = 0;
  let session = 0;
  let dryRequest = 0;
  let loading3;
  let writing = false;
  let unsent;
  function save() {
    if (form.generator && !form.schema) return;
    const { generator, step, values, parent: parent2, folder: folder2, showDeprecated } = form;
    unsent = { generator, step, values, parent: parent2, folder: folder2, showDeprecated };
    if (!writing) void flush();
  }
  async function flush() {
    writing = true;
    while (unsent) {
      const draft = unsent;
      unsent = void 0;
      try {
        await drafts.write(draft);
      } catch (error) {
        if (!(error instanceof StaleReply)) console.error("nx.genDraft: save failed", error);
      }
    }
    writing = false;
  }
  async function restore() {
    if (restored) return;
    restored = true;
    const own = sequence;
    try {
      const draft = await drafts.read();
      if (own !== sequence || !draft?.generator) return;
      const opening = open(draft.generator);
      const opened = sequence;
      await opening;
      if (opened !== sequence) return;
      if (form.schema) fillIn(form.schema, draft);
      else if (form.error === "Name not supported") {
        Object.assign(form, { generator: "", error: void 0 });
      } else waiting = draft;
    } catch (error) {
      if (!(error instanceof StaleReply)) console.error("nx.genDraft: read failed", error);
    }
    changed2();
  }
  function fillIn(schema, draft) {
    const known2 = new Set(schema.fields.map((field2) => field2.name));
    const kept = Object.entries(draft.values).filter(([name]) => known2.has(name));
    if (kept.length < Object.keys(draft.values).length) form.note = OPTIONS_GONE;
    const { step, parent: parent2, folder: folder2, showDeprecated } = draft;
    Object.assign(form, { values: Object.fromEntries(kept), step, parent: parent2, folder: folder2, showDeprecated });
  }
  const fail = (own, label, error) => {
    if (own !== sequence || error instanceof StaleReply) return;
    console.error(`${label}: failed`, error);
    form.error = error.message;
    announce(form.error);
  };
  function load2(source) {
    if (!active(source)) return Promise.resolve();
    return Promise.all([list2(), restore()]).then(() => {
    });
  }
  function list2() {
    if (loading3) return loading3;
    const own = sequence;
    form.error = void 0;
    loading3 = call2("nx.generators", {}).then((answer) => {
      if (own !== sequence) return;
      form.generators = answer.generators;
      form.notes = answer.notes;
    }).catch((error) => fail(own, "nx.generators", error)).finally(() => {
      loading3 = void 0;
      changed2();
    });
    return loading3;
  }
  async function choose(id, saved = {}) {
    const draft = waiting?.generator === id ? waiting : void 0;
    waiting = void 0;
    const opening = open(id, saved);
    const own = sequence;
    await opening;
    if (own !== sequence) return;
    if (draft && !form.schema) waiting = draft;
    else if (draft && form.schema) fillIn(form.schema, draft);
    save();
    if (draft) changed2();
  }
  async function open(id, saved = {}) {
    const own = ++sequence;
    Object.assign(form, empty(), {
      generators: form.generators,
      notes: form.notes,
      // The box reads as the chosen generator, so a stored request fills it too.
      query: id || form.query,
      generator: id,
      busy: form.busy
    });
    changed2();
    if (!id) return;
    try {
      const answer = await call2("nx.generatorSchema", { id });
      if (own !== sequence) return;
      if ("error" in answer) {
        form.error = answer.error;
        announce(answer.error);
        return;
      }
      form.schema = answer;
      form.values = initial(answer.fields);
      for (const [name, value] of Object.entries(saved)) {
        const field2 = answer.fields.find((each) => each.name === name);
        if (!field2) form.note = OPTIONS_GONE;
        else form.values[name] = field2.kind === "boolean" ? value === true : String(value);
      }
    } catch (error) {
      fail(own, "nx.generatorSchema", error);
    } finally {
      if (own === sequence) changed2();
    }
  }
  function edit(name, value) {
    form.values = { ...form.values, [name]: value };
    if (name === "name" && form.parent !== void 0) {
      form.values.directory = directoryValue(form, form.parent);
    }
    form.lastDryRun = void 0;
    form.error = void 0;
    save();
  }
  function parent(value) {
    form.parent = value;
    edit("directory", directoryValue(form, value));
  }
  function folder(value) {
    form.folder = value;
    if (form.parent === void 0) save();
    else edit("directory", directoryValue(form, form.parent));
  }
  function go(id) {
    form.step = id;
    form.step = current(form).id;
    save();
  }
  function deprecated(on) {
    form.showDeprecated = on;
    save();
  }
  function record(answer) {
    if ("error" in answer) {
      if (answer.error === "changed") return;
      form.error = answer.error === "busy" ? BUSY : answer.error;
      announce(form.error);
      return;
    }
    form.lastDryRun = answer;
    announce(
      answer.ok ? `Dry run finished: ${plural(answer.changes.length + answer.more)}` : answer.stderr
    );
  }
  async function dryRun(source) {
    const request = requestOf(form);
    if (form.busy || !request || !ready(form) || !active(source)) return;
    form.busy = true;
    form.lastDryRun = void 0;
    form.error = void 0;
    const own = sequence;
    const asked = session;
    const id = ++dryRequest;
    const current2 = () => id === dryRequest && asked === session && own === sequence && JSON.stringify(requestOf(form)) === JSON.stringify(request);
    changed2();
    try {
      const answer = await call2("nx.genDryRun", { request });
      if (current2()) record(answer);
    } catch (error) {
      if (current2()) fail(own, "nx.genDryRun", error);
    } finally {
      if (id === dryRequest) {
        form.busy = false;
        changed2();
      }
    }
  }
  const consume = (submitted) => {
    if (form.lastDryRun === submitted) form.lastDryRun = void 0;
  };
  function refusal2(own, submitted) {
    if (own !== sequence || form.lastDryRun && form.lastDryRun !== submitted) return void 0;
    form.lastDryRun = void 0;
    return { error: CHANGED2 };
  }
  function unsaved(error, submitted) {
    const { message: message2 } = error;
    if (error instanceof StaleReply || !message2.includes(STARTED_UNSAVED)) throw error;
    console.error("nx.generate: started, not saved", error);
    consume(submitted);
    return { error: message2 };
  }
  async function generate(source) {
    const request = requestOf(form);
    const submitted = form.lastDryRun;
    const key2 = submitted?.ok ? submitted.key : void 0;
    if (form.generating || !request || !key2 || !active(source)) return void 0;
    form.generating = true;
    const own = sequence;
    changed2();
    try {
      const answer = await call2("nx.generate", { request, key: key2 });
      if (!("error" in answer)) consume(submitted);
      else if (answer.error === "changed") return refusal2(own, submitted);
      return answer;
    } catch (error) {
      return unsaved(error, submitted);
    } finally {
      form.generating = false;
    }
  }
  async function fill(request, source, before) {
    if (form.busy) throw new Error(BUSY);
    const asked = sequence;
    if (!form.generators && active(source)) await list2();
    if (asked !== sequence) return true;
    if (!form.generators?.some((each) => each.id === request.generator)) return false;
    before();
    restored = true;
    waiting = void 0;
    const choosing = choose(request.generator, request.options);
    const own = sequence;
    await choosing;
    if (own === sequence && form.schema) {
      go("dry");
      await dryRun(source);
    }
    return true;
  }
  function expire() {
    session++;
    form.lastDryRun = void 0;
  }
  function reset() {
    sequence++;
    restored = false;
    waiting = void 0;
    unsent = void 0;
    loading3 = void 0;
    Object.assign(form, empty());
  }
  return {
    form,
    load: load2,
    choose,
    edit,
    parent,
    folder,
    go,
    deprecated,
    dryRun,
    generate,
    fill,
    expire,
    reset
  };
}

// src/panel/graph-state.ts
var baseOf = (graph2, open) => graph2.base ?? open?.defaultBase ?? "main";
var mayAsk = (open, status) => open?.enabled === true && open.runner !== "" && !isOff(open, status);
function refusal(base, head) {
  if (!base) return "Enter a branch or commit to compare with";
  return isRef(base) && (head === "" || isRef(head)) ? void 0 : "Name not allowed";
}
var view = () => ({
  focus: "",
  direction: "both",
  depth: 0,
  from: "",
  to: "",
  queries: { focus: "", from: "", to: "" },
  zoom: 100,
  fit: true
});
var blank2 = () => ({
  ...view(),
  data: void 0,
  error: void 0,
  selected: "",
  base: void 0,
  head: "",
  typed: [],
  highlight: void 0,
  affecting: false,
  affectedError: void 0,
  note: void 0
});
function createGraph(call2, draw2) {
  const form = blank2();
  let asked = 0;
  let affected = 0;
  function clearAffected() {
    affected++;
    form.affecting = false;
    form.highlight = void 0;
    form.affectedError = void 0;
    form.note = void 0;
  }
  function prune(names) {
    const known2 = new Set(names);
    for (const key2 of ["focus", "from", "to", "selected"])
      if (!known2.has(form[key2])) form[key2] = "";
  }
  async function load2(open, status) {
    if (!mayAsk(open, status)) return;
    const mine = ++asked;
    form.error = void 0;
    console.info("nx.graph: start");
    try {
      const answer = await call2("nx.graph", {});
      if (mine !== asked) return;
      if ("error" in answer) {
        console.error("nx.graph: failed", answer.error);
        form.data = void 0;
        form.error = answer.error;
      } else {
        console.info(`nx.graph: ${answer.names.length} projects`);
        form.data = answer;
        prune(answer.names);
        if (answer.noData) Object.assign(form, { focus: "", from: "", to: "" });
      }
    } catch (error) {
      if (mine !== asked || error instanceof StaleReply) return;
      console.error("nx.graph: failed", error);
      form.data = void 0;
      form.error = error.message;
    }
    draw2();
  }
  async function highlight(open) {
    if (form.affecting) return;
    clearAffected();
    const base = baseOf(form, open);
    const { head } = form;
    form.affectedError = refusal(base, head);
    if (form.affectedError) return draw2();
    const mine = affected;
    form.affecting = true;
    draw2();
    console.info("nx.affected: start");
    try {
      const answer = await call2("nx.affected", head ? { base, head } : { base });
      if (mine !== affected) return;
      if ("error" in answer) {
        console.error("nx.affected: failed", answer.error);
        form.affectedError = answer.error;
      } else {
        console.info(`nx.affected: ${answer.names.length} projects`);
        form.highlight = { base, head, names: new Set(answer.names) };
      }
    } catch (error) {
      if (mine !== affected || error instanceof StaleReply) return;
      console.error("nx.affected: failed", error);
      form.affectedError = error.message;
    }
    form.affecting = false;
    draw2();
  }
  return {
    form,
    load: load2,
    highlight,
    /** Discovery failed again, as on a Retry: the newest reason replaces the one shown. */
    failed(reason2) {
      if (form.error !== void 0 && reason2) form.error = reason2;
    },
    /** A change of base or head ends the highlight and any call on its way. */
    refs(patch) {
      if (patch.base !== void 0 || patch.head !== void 0) clearAffected();
      Object.assign(form, patch);
    },
    /** A reconnect can bring another default base, which ends the highlight made with the old one. */
    reopened(before, after) {
      if (baseOf(form, before) !== baseOf(form, after)) clearAffected();
    },
    /** The projects were read again, so a highlight speaks of an earlier state. */
    changed() {
      const discarded = form.affecting;
      clearAffected();
      if (discarded) form.note = "The projects changed. Click Highlight affected again.";
    },
    /** Focus, path and zoom do not outlive a tab switch; selection and highlight do. */
    leave() {
      Object.assign(form, view());
    },
    /** A workspace change or a switch-off clears everything. */
    reset() {
      asked++;
      affected++;
      Object.assign(form, blank2());
    }
  };
}

// src/panel/lists.ts
var focusNote = (focus) => focus?.ok === false ? focus.message : "";
var MISSING = "Not found in this workspace";
var isFavourite = (favourites, task) => favourites.some(
  (other) => other.project === task.project && other.target === task.target && other.configuration === task.configuration
);
function gone(task, names, details) {
  if (names.length === 0) return false;
  if (!names.includes(task.project)) return true;
  const detail = detailOf(details, task.project);
  if (!detail) return false;
  const target = detail.targets.find((other) => other.name === task.target);
  if (!target) return true;
  return task.configuration !== void 0 && !target.configurations.includes(task.configuration);
}
var row = (task, missing2, removable) => ({
  task,
  label: taskLabel(task),
  missing: missing2,
  removable
});
var key = (request) => JSON.stringify(canonical(request));
var isStarred = (favourites, request) => favourites.some((other) => key(other) === key(request));
var genKey = ({ generator, options }) => JSON.stringify([generator, Object.entries(options).sort(([a], [b]) => a < b ? -1 : 1)]);
var isGenStarred = (favourites, request) => favourites.some((other) => genKey(other) === genKey(request));
function genRow({ generator, options }, removable) {
  const note = Object.entries(options).sort(([a], [b]) => a < b ? -1 : 1).map(([name, value]) => `${name}=${value}`).join(", ");
  return {
    gen: { generator, options },
    label: genTitle(generator),
    note,
    // A generator that is gone shows its message on a click, so the row keeps its star.
    missing: false,
    removable
  };
}
function manyGone(request, names, details) {
  const { targets: targets2, projects: projects2, exclude, configuration } = request;
  if (names.length === 0) return false;
  const named2 = projects2 === "all" ? exclude : [...projects2, ...exclude];
  if (named2.some((name) => !names.includes(name))) return true;
  const relevant = projects2 === "all" ? names : projects2;
  const loaded = relevant.map((name) => detailOf(details, name)).filter((detail) => !!detail);
  if (loaded.length < relevant.length) return false;
  const found = loaded.flatMap((detail) => detail.targets);
  if (targets2.some((target) => !found.some((other) => other.name === target))) return true;
  return configuration !== void 0 && !found.some((t) => targets2.includes(t.name) && t.configurations.includes(configuration));
}
function describeRequest(request) {
  const { projects: projects2, base, head, configuration, parallel, skipCache, exclude } = request;
  return [
    request.mode === "affected" ? `base ${base}${head ? `, head ${head}` : ""}` : projects2 === "all" ? "all projects" : projects2.join(", "),
    configuration && `configuration ${configuration}`,
    parallel && `parallel ${parallel}`,
    skipCache && "skip cache",
    exclude.length > 0 && `without ${exclude.join(", ")}`
  ].filter(Boolean).join("; ");
}
function manyRow(entry, names, details, removable) {
  const request = canonical(entry);
  return {
    request,
    label: titleFor(request.mode, request.targets),
    note: describeRequest(request),
    // A Recent row stays runnable: the worker names what is wrong.
    missing: removable && manyGone(request, names, details),
    removable
  };
}
var SHOWN = 5;
function capRows(rows, all) {
  if (all || rows.length <= SHOWN + 1) return { shown: rows, hidden: 0 };
  return { shown: rows.slice(0, SHOWN), hidden: rows.length - SHOWN };
}
function listRows(lists2, names, details) {
  const { favourites, recent, many = { favourites: [], recent: [] } } = lists2;
  const gens = lists2.gen ?? { favourites: [], recent: [] };
  const singles = recent.filter((entry) => !isFavourite(favourites, entry)).map(({ at, ...task }) => ({ at, row: row(task, false, false) }));
  const multis = many.recent.filter((entry) => !isStarred(many.favourites, entry)).map((entry) => ({ at: entry.at, row: manyRow(entry, names, details, false) }));
  const generated = gens.recent.filter((entry) => !isGenStarred(gens.favourites, entry)).map(({ at, ...request }) => ({ at, row: genRow(request, false) }));
  return [
    {
      title: "Favourites",
      rows: [
        ...favourites.map((task) => row(task, gone(task, names, details), true)),
        ...many.favourites.map((request) => manyRow(request, names, details, true)),
        ...gens.favourites.map((request) => genRow(request, true))
      ]
    },
    {
      // The sort is stable: equal times stay single, multi, generator.
      title: "Recent",
      rows: [...singles, ...multis, ...generated].sort((a, b) => b.at - a.at).map((entry) => entry.row)
    }
  ];
}

// src/panel/run-form.ts
var DEBOUNCE_MS = 300;
var empty2 = () => ({
  mode: "run-many",
  targets: [],
  projects: [],
  base: void 0,
  head: "",
  typed: [],
  configuration: "",
  taskProject: "",
  taskTarget: "",
  taskConfiguration: "",
  moreProjects: "",
  moreTargets: "",
  parallel: "",
  skipCache: false,
  exclude: [],
  preview: void 0,
  error: void 0,
  running: false
});
var typesNames = (open) => isRemote(open) && (open?.remote?.at === void 0 || !!open.remote.failed);
var PARALLEL_MIN = 1;
var PARALLEL_MAX = 64;
function parallelRefusal(value) {
  if (value === "") return void 0;
  const fine = /^\d+$/.test(value) && Number(value) >= PARALLEL_MIN && Number(value) <= PARALLEL_MAX;
  return fine ? void 0 : `Runs at once must be a number from ${PARALLEL_MIN} to ${PARALLEL_MAX}`;
}
function typedTask(form) {
  const project = form.taskProject.trim();
  const target = form.taskTarget.trim();
  const configuration = form.taskConfiguration.trim();
  if (!project || !target) return void 0;
  return { project, target, ...configuration && { configuration } };
}
var words = (text2) => text2.split(/[\s,]+/).filter(Boolean);
var known = (picked2, names) => names.length > 0 ? picked2.filter((name) => names.includes(name)) : picked2;
function selected({ mode, projects: projects2 }, names) {
  if (mode === "affected" || projects2 === "all") return "all";
  const picked2 = known(projects2, names);
  return names.length > 0 && names.every((name) => picked2.includes(name)) ? "all" : picked2;
}
function summary(form, names, details) {
  const picked2 = selected(form, names);
  const chosen = picked2 === "all" ? names : picked2;
  const loaded = chosen.map((name) => detailOf(details, name)).filter((detail) => !!detail);
  const found = loaded.flatMap((detail) => detail.targets);
  const wanted = found.filter((target) => form.targets.includes(target.name));
  const complete = chosen.length > 0 && loaded.length === chosen.length;
  const runnable = complete ? form.targets.filter((name) => wanted.some((target) => target.name === name)) : form.targets;
  const configurations = [...new Set(wanted.flatMap((target) => target.configurations))].sort().map((name) => {
    const having = new Set(
      wanted.filter((target) => target.configurations.includes(name)).map((t) => t.name)
    );
    return { name, label: `${name} (${having.size} of ${runnable.length} targets)` };
  });
  const countable = form.mode === "run-many" && form.targets.length > 0 && complete;
  const runsOn = countable ? loaded.filter(
    (detail) => !form.exclude.includes(detail.name) && detail.targets.some((target) => form.targets.includes(target.name))
  ).length : void 0;
  const offered = chosen.length > 0 ? found : Object.values(details).flatMap((d) => d.targets);
  return {
    all: picked2 === "all",
    runsOn,
    // A selected target stays in the list, so that it can always be cleared.
    targets: [.../* @__PURE__ */ new Set([...offered.map((t) => t.name), ...form.targets])].sort(),
    runnable,
    configurations
  };
}
function picked(form, { names, details }) {
  const { configurations, runnable } = summary(form, names, details);
  const offered = configurations.some((c) => c.name === form.configuration);
  return {
    projects: selected(form, names),
    targets: runnable,
    configuration: offered ? form.configuration : void 0
  };
}
function typed(form, { names }) {
  const more = words(form.moreProjects);
  const projects2 = form.mode === "affected" || form.projects === "all" ? "all" : [.../* @__PURE__ */ new Set([...known(form.projects, names), ...more])];
  return {
    projects: projects2,
    targets: [.../* @__PURE__ */ new Set([...form.targets, ...words(form.moreTargets)])],
    configuration: form.configuration.trim() || void 0
  };
}
function buildRequest(form, source) {
  const chosen = (typesNames(source.open) ? typed : picked)(form, source);
  if (chosen.targets.length === 0 || chosen.projects.length === 0) return void 0;
  if (parallelRefusal(form.parallel)) return void 0;
  const noBase = !(form.base ?? source.open?.defaultBase);
  if (form.mode === "affected" && noBase && isRemote(source.open)) return void 0;
  return canonical({
    mode: form.mode,
    ...chosen,
    base: form.base ?? source.open?.defaultBase ?? "",
    head: form.head,
    parallel: form.parallel,
    skipCache: form.skipCache,
    exclude: known(form.exclude, source.names)
  });
}
function loadFailure(failures) {
  const [first] = failures;
  if (!first) return void 0;
  const [name, message2] = first;
  return `No details for ${failures.size === 1 ? name : `${failures.size} projects`}: ${message2}`;
}
function createRunForm(call2, changed2, report) {
  const form = empty2();
  let asked;
  let sequence = 0;
  let timer;
  let reported = false;
  function forget() {
    clearTimeout(timer);
    timer = void 0;
    sequence++;
    asked = void 0;
    form.preview = void 0;
    form.error = void 0;
    if (reported) report("");
    reported = false;
  }
  async function ask(request, own) {
    try {
      const answer = await call2("nx.preview", { request });
      if (own !== sequence) return;
      if ("error" in answer) {
        form.error = answer.error;
        reported = true;
        report(answer.error);
      } else {
        form.preview = answer;
      }
    } catch (error) {
      if (own !== sequence || error instanceof StaleReply) return;
      console.error("nx.preview: failed", error);
      form.error = error.message;
      reported = true;
      report(`Preview failed: ${form.error}`);
    }
    changed2();
  }
  function sync(source) {
    const on = tabsShown(source.open, source.status) && source.open?.runner !== "";
    if (on && source.tab !== "run") {
      if (timer !== void 0) forget();
      return;
    }
    const request = on ? buildRequest(form, source) : void 0;
    const key2 = request && JSON.stringify(request);
    if (key2 === asked) return;
    forget();
    if (!request) return;
    asked = key2;
    const own = sequence;
    timer = setTimeout(() => {
      timer = void 0;
      void ask(request, own);
    }, DEBOUNCE_MS);
  }
  let claim = 0;
  async function once(work) {
    if (form.running) return void 0;
    form.running = true;
    const own = ++claim;
    try {
      return await work();
    } finally {
      if (own === claim) form.running = false;
    }
  }
  async function send(source) {
    if (form.error) forget();
    sync(source);
    const request = buildRequest(form, source);
    const { preview } = form;
    if (!preview || !request || !tabsShown(source.open, source.status)) return void 0;
    const own = sequence;
    return once(async () => {
      const answer = await call2("nx.runMany", { request, command: preview.command });
      if ("preview" in answer && own === sequence) form.preview = answer.preview;
      return answer;
    });
  }
  const rerun = (request) => once(async () => {
    const preview = await call2("nx.preview", { request });
    if ("error" in preview) return preview;
    const answer = await call2("nx.runMany", { request, command: preview.command });
    return "preview" in answer ? { error: "The command changed while it started; run it again" } : answer;
  });
  const edit = (patch) => void Object.assign(form, patch);
  function pick(list2, name, on, names) {
    const now = form[list2];
    const picked2 = (now === "all" ? names : now).filter((other) => other !== name);
    form[list2] = on ? [...picked2, name] : picked2;
  }
  function reset() {
    forget();
    Object.assign(form, empty2());
  }
  return { form, edit, pick, sync, send, rerun, reset };
}

// src/panel/accent.ts
var PRESETS = {
  navy: ["#06004f", "#8b8cf0"],
  blue: ["#1d4ed8", "#60a5fa"],
  green: ["#15803d", "#4ade80"],
  amber: ["#b45309", "#fbbf24"],
  red: ["#b91c1c", "#f87171"],
  purple: ["#7e22ce", "#c084fc"],
  grey: ["#4b5563", "#9ca3af"]
};
var channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
function luminance(hex) {
  const [r = 0, g = 0, b = 0] = channels(hex).map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
var mix = (hex, towards, share) => `#${channels(hex).map((value) => Math.round(value + (towards - value) * share)).map((value) => value.toString(16).padStart(2, "0")).join("")}`;
function readable(hex, background, towards) {
  let shade = hex.toLowerCase();
  for (let step = 1; step <= 20 && contrast(shade, background) < 4.5; step++) {
    shade = mix(hex, towards, step / 20);
  }
  return shade;
}
function accentPair(accent) {
  if (accent?.name !== "custom") return PRESETS[accent?.name ?? ""];
  return [readable(accent.hex, "#ffffff", 0), readable(accent.hex, "#262626", 255)];
}

// src/panel/icons.ts
var ICONS = {
  run: "M5 3.5v9l7.5-4.5z",
  done: "M3 8.5l3.2 3L13 4.5",
  star: "M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z",
  clock: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3.2l2.2 1.3",
  chevron: "M6 3.5L10.5 8 6 12.5",
  power: "M8 2v6M4.8 4.2a5.5 5.5 0 1 0 6.4 0",
  folder: "M2 4.5v8h12v-7H8L6.5 3.5H2z",
  alert: "M8 2.5l6 11H2zM8 7v3M8 11.8v.1",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10.3 10.3L14 14",
  plus: "M8 3.5v9M3.5 8h9",
  minus: "M3.5 8h9",
  close: "M4 4l8 8M12 4l-8 8",
  help: "M6.2 6.2a1.9 1.9 0 1 1 2.7 1.7c-.6.3-.9.7-.9 1.4M8 11.8v.1"
};
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg2 = document.createElementNS(ns, "svg");
  svg2.setAttribute("viewBox", "0 0 16 16");
  svg2.setAttribute("aria-hidden", "true");
  svg2.setAttribute("class", `icon ${name}`);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  svg2.append(path);
  return svg2;
}

// src/panel/dom.ts
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function button(key2, text2, press, label) {
  const node = el("button", { type: "button", textContent: text2, onclick: press });
  node.dataset.key = key2;
  if (label) node.setAttribute("aria-label", label);
  return node;
}
function skeleton(rows = 4) {
  const node = el(
    "div",
    { className: "skeleton" },
    ...Array.from({ length: rows }, () => el("span"))
  );
  node.setAttribute("aria-hidden", "true");
  return node;
}
function loading(text2, rows = 0) {
  const words2 = el("p", { className: "muted" }, el("span", { className: "spinner" }), text2);
  const node = el("div", { className: "loading" }, words2, ...rows > 0 ? [skeleton(rows)] : []);
  node.setAttribute("role", "status");
  return node;
}
var muted = (text2) => el("p", { className: "muted", textContent: text2 });
var primary = (key2, text2, onclick) => Object.assign(button(key2, text2, onclick), { className: "primary" });
function tick(key2, text2, checked, change) {
  const box = el("input", { type: "checkbox", checked });
  box.dataset.key = key2;
  box.onchange = () => change(box.checked);
  return el("label", { className: "pick" }, box, el("span", { textContent: text2 }));
}
var WHOLE = /^-?\d+$/;
function stepper(options) {
  const { id, key: key2, label, value, min, max } = options;
  const commit = options.commit ?? options.input;
  const box = el("input", { id, type: "text", value, spellcheck: false });
  box.inputMode = "numeric";
  box.autocomplete = "off";
  box.dataset.key = key2;
  if (options.placeholder) box.placeholder = options.placeholder;
  if (options.invalid) {
    box.setAttribute("aria-invalid", "true");
    box.setAttribute("aria-describedby", options.invalid.describedby);
  }
  box.setAttribute("role", "spinbutton");
  if (min !== void 0) box.setAttribute("aria-valuemin", String(min));
  if (max !== void 0) box.setAttribute("aria-valuemax", String(max));
  const now = WHOLE.test(value.trim()) ? Number(value) : void 0;
  if (now !== void 0) box.setAttribute("aria-valuenow", String(now));
  const target = (by) => {
    if (now === void 0 && by < 0) return void 0;
    const from = now ?? (min ?? 0) - by;
    const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, from + by));
    return next === now ? void 0 : next;
  };
  const step = (by) => {
    const next = target(by);
    if (next !== void 0) commit(String(next));
  };
  box.oninput = () => options.input(box.value);
  box.onchange = () => commit(box.value);
  box.onkeydown = (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    step(event.key === "ArrowUp" ? 1 : -1);
  };
  const side = (name, by, text2) => {
    const node = button(`${key2} ${name}`, "", () => step(by), `${text2} ${label}`);
    node.append(icon(name));
    node.tabIndex = -1;
    node.setAttribute("aria-disabled", String(target(by) === void 0));
    return node;
  };
  const wrap = el(
    "div",
    { className: "stepper" },
    side("minus", -1, "Decrease"),
    box,
    side("plus", 1, "Increase")
  );
  return Object.assign(wrap, { field: box });
}
function disclosure(id, summary3, forced, panel, actions2, ...children) {
  const head = el(
    "summary",
    typeof summary3 === "string" ? { textContent: summary3 } : {},
    ...typeof summary3 === "string" ? [] : summary3
  );
  head.dataset.key = `disclose ${id}`;
  const node = el(
    "details",
    { className: "more", open: forced || panel.disclosed.has(id) },
    head,
    ...children
  );
  node.ontoggle = () => {
    if (!forced) actions2.disclose(id, node.open);
  };
  return node;
}
function segmented({ id, labelledBy, options, value, key: key2, change }) {
  const node = el(
    "div",
    { id, className: "choices" },
    ...options.map(([option, text2]) => {
      const radio = el("input", {
        type: "radio",
        name: id,
        value: option,
        checked: value === option
      });
      radio.dataset.key = key2(option);
      radio.onchange = () => change(option);
      return el("label", {}, radio, el("span", { textContent: text2 }));
    })
  );
  node.setAttribute("role", "radiogroup");
  node.setAttribute("aria-labelledby", labelledBy);
  return node;
}

// src/panel/gen-view.ts
var optionId = (name) => `gen-opt-${name}`;
var labelled = (text2, htmlFor, ...rest) => el("div", { className: "field" }, el("label", { htmlFor, textContent: text2 }), ...rest);
var named = (text2, id, ...rest) => el(
  "div",
  { className: "field" },
  el("span", { id, className: "legend", textContent: text2 }),
  ...rest
);
var SEGMENTS = 4;
function select(id, options, value, empty3, change, text2 = (name) => name) {
  const all = value && !options.includes(value) ? [value, ...options] : options;
  const node = el(
    "select",
    { id },
    ...["", ...all].map(
      (name) => el("option", { value: name, textContent: name ? text2(name) : empty3 })
    )
  );
  node.value = value;
  node.onchange = () => change(node.value);
  return node;
}
function textInput(id, value, change) {
  const input2 = el("input", { id, type: "text", value, spellcheck: false });
  input2.autocomplete = "off";
  input2.oninput = () => change(input2.value);
  return input2;
}
function control(field2, state2, actions2) {
  const { values, schema, parent } = state2.gen;
  const value = values[field2.name];
  const id = optionId(field2.name);
  const edit = (next) => actions2.genEdit(field2.name, next);
  const text2 = typeof value === "string" ? value : "";
  if (field2.kind === "boolean") {
    const box = el("input", { id, type: "checkbox", checked: value === true });
    box.onchange = () => edit(box.checked);
    return box;
  }
  const empty3 = field2.required ? "Choose" : "Not set";
  if (field2.kind === "enum") return enumControl(field2, id, text2, empty3, edit);
  if (field2.kind === "project") return select(id, state2.names, text2, empty3, edit);
  if (field2.name === "directory" && schema?.directories) {
    const root = (name) => name === "." ? "Workspace root" : name;
    return select(id, schema.directories, parent ?? text2, empty3, actions2.genParent, root);
  }
  if (field2.kind === "number") {
    return stepper({
      id,
      key: `gen-opt ${field2.name}`,
      label: field2.name,
      value: text2,
      input: edit
    });
  }
  return textInput(id, text2, edit);
}
function enumControl(field2, id, value, empty3, edit) {
  const values = field2.values ?? [];
  if (values.length > SEGMENTS) return select(id, values, value, empty3, edit);
  const options = values.map((each) => [each, each]);
  if (value && !values.includes(value)) options.unshift([value, value]);
  if (!field2.required) options.unshift(["", empty3]);
  return segmented({
    id,
    labelledBy: `${id}-label`,
    options,
    value,
    key: (each) => `gen-opt ${field2.name} ${each === "" ? "none" : each}`,
    change: edit
  });
}
function fieldLines(field2, refusal2) {
  const id = optionId(field2.name);
  const small = (props) => el("small", props);
  return [
    field2.description && small({ id: `${id}-help`, className: "muted", textContent: field2.description }),
    field2.deprecated && small({ className: "muted", textContent: `Deprecated: ${field2.deprecated}` }),
    refusal2 && small({ id: `${id}-error`, className: "error", textContent: refusal2 })
  ].filter((line) => !!line);
}
function directoryParts(state2, actions2) {
  const { schema, values, folder } = state2.gen;
  const path = `${values.directory ?? ""}`;
  const parts = [];
  if (!schema?.fields.some((each) => each.name === "name")) {
    const input2 = textInput("gen-folder", folder, actions2.genFolder);
    input2.dataset.key = "gen folder";
    parts.push(labelled("New folder name", "gen-folder", input2));
  }
  if (path) {
    const code = el("code", { textContent: path === "." ? "Workspace root" : path });
    parts.push(el("p", { className: "gen-path" }, el("span", { textContent: "Path " }), code));
  }
  return parts;
}
function markControl(target, field2, refusal2, lines) {
  if (refusal2) target.setAttribute("aria-invalid", "true");
  if (field2.required) target.setAttribute("aria-required", "true");
  const ids = lines.map((line) => line.id).filter(Boolean);
  if (ids.length > 0) target.setAttribute("aria-describedby", ids.join(" "));
}
function fieldNode(field2, state2, actions2) {
  const node = control(field2, state2, actions2);
  const target = "field" in node ? node.field : node;
  if (target === node) node.dataset.key = `gen-opt ${field2.name}`;
  const refusal2 = problem(field2, state2.gen.values[field2.name]);
  const lines = fieldLines(field2, refusal2);
  markControl(target, field2, refusal2, lines);
  const select2 = field2.name === "directory" && field2.kind === "text" && state2.gen.schema?.directories;
  const name = select2 ? "Parent directory" : field2.name;
  const title = field2.required ? `${name} (required)` : name;
  if (field2.kind === "boolean") {
    const box = el("label", { className: "pick" }, node, el("span", { textContent: title }));
    return [el("div", { className: "field" }, box, ...lines)];
  }
  const id = optionId(field2.name);
  const own = node.className === "choices" ? named(title, `${id}-label`, node, ...lines) : labelled(title, id, node, ...lines);
  return select2 ? [own, ...directoryParts(state2, actions2)] : [own];
}
function picker(state2, actions2) {
  const { generators = [], query, generator, listOpen, active: active2 } = state2.gen;
  const about = generators.find((each) => each.id === generator)?.description;
  const wanted = query === generator ? "" : query;
  const ids = generators.map((each) => each.id).filter((id) => subsequence(wanted, id) !== void 0);
  const at = Math.min(active2, ids.length - 1);
  const open = listOpen && ids.length > 0;
  const box = textInput("gen-search", query, actions2.genQuery);
  box.placeholder = "Search generators";
  box.dataset.key = "gen search";
  box.setAttribute("role", "combobox");
  box.setAttribute("aria-autocomplete", "list");
  box.setAttribute("aria-controls", "gen-options");
  box.setAttribute("aria-expanded", String(open));
  if (open) box.setAttribute("aria-activedescendant", `gen-option-${at}`);
  box.onfocus = () => {
    box.select();
    actions2.genList({ listOpen: true });
  };
  box.onblur = () => setTimeout(() => {
    if (document.activeElement?.id !== "gen-search") actions2.genList({ listOpen: false });
  });
  box.onkeydown = (event) => {
    const move = (to) => {
      event.preventDefault();
      actions2.genList({ listOpen: true, active: Math.max(0, Math.min(ids.length - 1, to)) });
    };
    if (event.key === "ArrowDown") move(open ? at + 1 : at);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Enter" && open && ids[at]) {
      event.preventDefault();
      actions2.genPick(ids[at]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      actions2.genList({ listOpen: false });
    }
  };
  const list2 = el(
    "div",
    { id: "gen-options", className: "gen-options" },
    ...open ? ids.map((id, index) => {
      const option = el("div", { id: `gen-option-${index}`, textContent: id });
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === at));
      option.onmousedown = (event) => event.preventDefault();
      option.onclick = () => actions2.genPick(id);
      return option;
    }) : []
  );
  list2.setAttribute("role", "listbox");
  list2.setAttribute("aria-label", "Generators");
  list2.hidden = !open;
  return [
    labelled("Generator", "gen-search", box),
    list2,
    ...ids.length === 0 ? [muted("No generator matches")] : [],
    ...about ? [muted(about)] : []
  ];
}
function loadState(state2, actions2) {
  const { generators, error } = state2.gen;
  if (generators?.length === 0) return [muted("No generators found")];
  if (generators) return [];
  if (!error) return [loading("Loading generators", 3)];
  const again = primary("gen retry", "Retry", () => actions2.genLoad());
  return [el("p", { className: "error", textContent: error }), again];
}
function generatorStep(state2, actions2) {
  const { schema, generator, error, note } = state2.gen;
  if (!generator) return picker(state2, actions2);
  if (!schema && !error) return [...picker(state2, actions2), loading("Loading options", 4)];
  if (!schema) {
    const again = primary("gen retry schema", "Retry", () => actions2.genPick(generator));
    const text2 = el("p", { className: "error", textContent: error });
    return [...picker(state2, actions2), text2, again];
  }
  const unsupported = schema.unsupported.join(", ");
  return [
    ...picker(state2, actions2),
    ...unsupported ? [muted(`Some options are not supported here: ${unsupported}`)] : [],
    ...note ? [muted(note)] : []
  ];
}
function changed(field2, value) {
  if (field2.kind === "boolean") return value === true !== (field2.default === true);
  return `${value ?? ""}` !== `${field2.default ?? ""}`;
}
function shownValue(field2, value) {
  if (field2.kind === "boolean") return value === true ? "on" : "off";
  return `${value ?? ""}` || "not set";
}
function optionRow(field2, state2, actions2) {
  const value = state2.gen.values[field2.name];
  const forced = changed(field2, value) || problem(field2, value) !== void 0;
  const head = [
    icon("chevron"),
    el("span", { className: "name", textContent: field2.name }),
    el("span", { className: "muted", textContent: shownValue(field2, value) })
  ];
  const row2 = disclosure(
    optionId(field2.name),
    head,
    forced,
    state2,
    actions2,
    ...fieldNode(field2, state2, actions2)
  );
  row2.className = "more option";
  return row2;
}
function optionsStep(step, state2, actions2) {
  const { showDeprecated } = state2.gen;
  const old = step.fields.some((field2) => field2.deprecated);
  const shown = step.fields.filter(
    (field2) => showDeprecated || !field2.deprecated || field2.required
  );
  return [
    // The Optional settings step holds every option left over, so each one is a closed row.
    ...shown.flatMap(
      (field2) => step.id === "options" ? [optionRow(field2, state2, actions2)] : fieldNode(field2, state2, actions2)
    ),
    ...old ? [tick("gen deprecated", "Show deprecated", showDeprecated, actions2.genDeprecated)] : []
  ];
}
function summary2(state2) {
  const request = requestOf(state2.gen);
  const rows = [["generator", state2.gen.generator], ...Object.entries(request?.options ?? {})];
  return el(
    "dl",
    { className: "gen-summary" },
    ...rows.flatMap(([name, value]) => [
      el("dt", { textContent: name }),
      el("dd", {}, el("code", { textContent: `${value}` }))
    ])
  );
}
function changes({ changes: lines, more, stderr }) {
  const notes = stderr ? [el("pre", { className: "muted", textContent: stderr })] : [];
  if (lines.length === 0) return [muted("The dry run reported no file changes"), ...notes];
  const items = lines.map(
    (line) => el(
      "li",
      {},
      el("span", { className: "kind", textContent: line.type }),
      el("code", { textContent: line.path })
    )
  );
  if (more > 0) items.push(el("li", { className: "muted", textContent: `and ${more} more` }));
  const list2 = el("ul", { className: "gen-changes" }, ...items);
  list2.dataset.scroll = "gen";
  list2.tabIndex = 0;
  list2.setAttribute("aria-label", "Changes");
  return [list2, ...notes];
}
function outcome({ gen }) {
  if (gen.error) return [el("p", { className: "error", textContent: gen.error })];
  const last = gen.lastDryRun;
  if (!last) return [];
  if (!last.ok) return [el("pre", { className: "error", textContent: last.stderr })];
  return changes(last);
}
function result(state2) {
  if (state2.gen.busy) return [loading("A dry run is running", 2)];
  const nodes = outcome(state2);
  return nodes.length > 0 ? [el("h3", { textContent: "Dry run result" }), ...nodes] : nodes;
}
function dryStep(state2, actions2) {
  const dry = primary("gen dry", "Dry run", () => actions2.genDryRun());
  dry.setAttribute("aria-disabled", String(!ready(state2.gen) || state2.gen.busy));
  dry.setAttribute("aria-describedby", "gen-note");
  const note = el("span", {
    id: "gen-note",
    className: "muted",
    textContent: "A dry run runs the generator's code"
  });
  return [summary2(state2), el("div", { className: "gen-actions" }, dry, note), ...result(state2)];
}
function generateStep(state2, actions2) {
  const go = primary("gen generate", "Generate", () => actions2.generate());
  go.setAttribute("aria-disabled", String(!state2.gen.lastDryRun?.ok || state2.gen.generating));
  go.setAttribute("aria-describedby", "gen-note");
  const note = el("span", {
    id: "gen-note",
    className: "muted",
    textContent: "Runs the generator in a new terminal"
  });
  return [summary2(state2), el("div", { className: "gen-actions" }, go, note), ...result(state2)];
}
function body(step, state2, actions2) {
  if (step.id === "generator") return generatorStep(state2, actions2);
  if (step.id === "dry") return dryStep(state2, actions2);
  if (step.id === "generate") return generateStep(state2, actions2);
  return optionsStep(step, state2, actions2);
}
function reason(step, state2) {
  if (step.id === "generator") return "Choose a generator to continue";
  if (step.id === "dry") return "Generate needs a dry run of these options";
  const { values, schema } = state2.gen;
  const fields = step.id === "options" ? schema?.fields ?? [] : step.fields;
  const refused = fields.find((field2) => problem(field2, values[field2.name]));
  if (refused) return `Change ${refused.name} to continue`;
  const empty3 = fields.find((field2) => !passable(state2.gen, { ...step, fields: [field2] }));
  if (!empty3) return `Enter ${step.label} to continue`;
  if (empty3.name === "directory" && state2.gen.schema?.directories) {
    return "Choose a parent directory to continue";
  }
  return `${empty3.kind === "text" || empty3.kind === "number" ? "Enter" : "Choose"} ${empty3.name} to continue`;
}
function navigation(step, state2, actions2) {
  const all = steps(state2.gen);
  const at = all.findIndex((each) => each.id === step.id);
  const back = all[at - 1];
  const next = all[at + 1];
  const row2 = [];
  if (back) row2.push(button("gen back", "Back", () => actions2.genStep(back.id)));
  const why = [];
  if (step.id !== "generate") {
    const can = !!next && passable(state2.gen, step);
    const label = step.id === "dry" ? "Continue to Generate" : "Next";
    const press = () => actions2.genStep(next?.id ?? step.id);
    const make = step.id === "dry" && !can ? button : primary;
    const forward = make("gen next", label, press);
    forward.setAttribute("aria-disabled", String(!can));
    row2.push(forward);
    if (!can) {
      forward.setAttribute("aria-describedby", "gen-reason");
      why.push(
        el("p", {
          id: "gen-reason",
          className: "muted gen-reason",
          textContent: reason(step, state2)
        })
      );
    }
  }
  return [el("div", { className: "gen-nav" }, ...row2), ...why];
}
function progress(step, state2) {
  const all = steps(state2.gen);
  const at = all.findIndex((each) => each.id === step.id);
  const items = all.map((each, index) => {
    const item = el(
      "li",
      { className: "gen-progress-step", title: each.label },
      el("span", { className: "hidden-label", textContent: each.label })
    );
    if (index === at) item.setAttribute("aria-current", "step");
    if (index < at) item.dataset.done = "true";
    return item;
  });
  const row2 = el("ol", { className: "gen-progress" }, ...items);
  row2.setAttribute("aria-label", "Steps");
  return row2;
}
function header(step, state2) {
  const title = el("h2", { id: "gen-step", textContent: step.label });
  title.tabIndex = -1;
  title.dataset.key = "gen step";
  return el("div", { className: "gen-head" }, progress(step, state2), title);
}
function genView(state2, actions2) {
  const { generators, notes } = state2.gen;
  const head = notes.map((line) => muted(line));
  if (!generators?.length)
    return [el("div", { className: "gen" }, ...head, ...loadState(state2, actions2))];
  const step = current(state2.gen);
  const rest = [
    header(step, state2),
    ...body(step, state2, actions2),
    ...navigation(step, state2, actions2)
  ];
  return [el("div", { className: "gen" }, ...head, ...rest)];
}

// src/panel/graph-layout.ts
var NODE_WIDTH = 200;
var NODE_HEIGHT = 28;
var COLUMN = NODE_WIDTH + 24;
var ROW = NODE_HEIGHT + 52;
var SWEEPS = 4;
function acyclic(next) {
  const below = new Map([...next.keys()].map((node) => [node, []]));
  const open = /* @__PURE__ */ new Set();
  const done = /* @__PURE__ */ new Set();
  const order = [];
  const visit = (node) => {
    open.add(node);
    for (const other of next.get(node) ?? []) {
      if (other === node) continue;
      if (open.has(other)) below.get(other)?.push(node);
      else {
        below.get(node)?.push(other);
        if (!done.has(other)) visit(other);
      }
    }
    open.delete(node);
    done.add(node);
    order.push(node);
  };
  for (const node of next.keys()) if (!done.has(node)) visit(node);
  return { below, order: order.reverse() };
}
function sweep(rows, near, column) {
  for (const row2 of rows) {
    const mean = new Map(
      row2.map((node) => {
        const others = near.get(node) ?? [];
        const sum = others.reduce((total, other) => total + (column.get(other) ?? 0), 0);
        return [node, others.length > 0 ? sum / others.length : column.get(node) ?? 0];
      })
    );
    row2.sort((a, b) => (mean.get(a) ?? 0) - (mean.get(b) ?? 0));
    for (const [i, node] of row2.entries()) column.set(node, i - (row2.length - 1) / 2);
  }
}
function ranked2(below, order) {
  const rank = new Map(order.map((node) => [node, 0]));
  const above = new Map(order.map((node) => [node, []]));
  const rows = [];
  const column = /* @__PURE__ */ new Map();
  for (const node of order) {
    const at = rank.get(node) ?? 0;
    rows[at] ??= [];
    rows[at].push(node);
    for (const other of below.get(node) ?? []) {
      above.get(other)?.push(node);
      rank.set(other, Math.max(rank.get(other) ?? 0, at + 1));
    }
  }
  for (const row2 of rows) {
    for (const [i, node] of row2.entries()) column.set(node, i - (row2.length - 1) / 2);
  }
  return { rows, above, column };
}
function place(rows) {
  const widest = rows.reduce((most, row2) => Math.max(most, row2.length), 0);
  const positions = /* @__PURE__ */ new Map();
  for (const [at, row2] of rows.entries()) {
    for (const [i, node] of row2.entries()) {
      const x = (i + (widest - row2.length) / 2) * COLUMN;
      positions.set(node, { rank: at, x, y: at * ROW });
    }
  }
  return {
    positions,
    width: widest > 0 ? widest * COLUMN - (COLUMN - NODE_WIDTH) : 0,
    height: rows.length > 0 ? rows.length * ROW - (ROW - NODE_HEIGHT) : 0
  };
}
function layout(nodes, edges) {
  const next = new Map(nodes.map((node) => [node, []]));
  for (let i = 0; i < edges.length; i += 2) {
    const to = edges[i + 1];
    if (next.has(to)) next.get(edges[i])?.push(to);
  }
  const { below, order } = acyclic(next);
  const { rows, above, column } = ranked2(below, order);
  for (let i = 0; i < SWEEPS; i++) {
    if (i % 2 === 0) sweep(rows, above, column);
    else sweep(rows.slice().reverse(), below, column);
  }
  return place(rows);
}

// src/panel/graph-query.ts
var LIMIT = 500;
var tooMany = (visible) => visible.length > LIMIT;
function adjacency(count, edges) {
  const dependencies = Array.from({ length: count }, () => []);
  const dependents = Array.from({ length: count }, () => []);
  for (let i = 0; i < edges.length; i += 2) {
    const from = edges[i];
    const to = edges[i + 1];
    dependencies[from]?.push(to);
    dependents[to]?.push(from);
  }
  return { dependencies, dependents };
}
function walk(next, start, depth = Number.POSITIVE_INFINITY) {
  const parent = /* @__PURE__ */ new Map([[start, start]]);
  let level = [start];
  for (let step = 0; step < depth && level.length > 0; step++) {
    const found = [];
    for (const node of level) {
      for (const other of next[node] ?? []) {
        if (parent.has(other)) continue;
        parent.set(other, node);
        found.push(other);
      }
    }
    level = found;
  }
  return parent;
}
function focused(graph2, start, direction, depth) {
  const nodes = /* @__PURE__ */ new Set();
  for (const way of ["dependencies", "dependents"]) {
    if (direction !== "both" && direction !== way) continue;
    for (const node of walk(graph2[way], start, depth).keys()) nodes.add(node);
  }
  return [...nodes];
}
function shortestPath(graph2, a, b) {
  for (const [from, to, reversed] of [
    [a, b, false],
    [b, a, true]
  ]) {
    const parent = walk(graph2.dependencies, from);
    if (!parent.has(to)) continue;
    const path = [to];
    for (let node = to; node !== from; ) {
      node = parent.get(node);
      path.push(node);
    }
    return { path: path.reverse(), reversed };
  }
  return void 0;
}

// src/panel/graph-view.ts
var NS = "http://www.w3.org/2000/svg";
var NAME_LIMIT = 24;
var MIN_ZOOM = 25;
var MAX_ZOOM = 200;
var PAD = 16;
var LANE = 12;
var TURN = 26;
function svg(tag, attributes, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
}
var text = (content2, attributes) => {
  const node = svg("text", attributes);
  node.textContent = content2;
  return node;
};
function live(id, role, content2 = "") {
  const node = document.getElementById(id) ?? el("p", { id });
  node.setAttribute("role", role);
  node.className = role === "alert" ? "error" : "graph-line";
  if (node.textContent !== content2) node.textContent = content2;
  return node;
}
var plural2 = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
function selectOf(key2, options, value, change) {
  const node = el(
    "select",
    { id: key2.replace(" ", "-") },
    ...options.map(([id, label]) => el("option", { value: id, textContent: label }))
  );
  node.value = value;
  node.dataset.key = key2;
  node.onchange = () => change(node.value);
  return node;
}
var field = (label, control2, id = control2.id) => el("div", { className: "field" }, el("label", { htmlFor: id, textContent: label }), control2);
function picker2(key2, label, empty3, state2, actions2) {
  const { queries, data } = state2.graph;
  const value = state2.graph[key2];
  const found = matchProjects(queries[key2], data?.names ?? []);
  const names = value && !found.includes(value) ? [value, ...found] : found;
  const box = el("input", {
    type: "search",
    value: queries[key2],
    placeholder: "Filter",
    spellcheck: false
  });
  box.setAttribute("aria-label", `Filter the ${label.toLowerCase()} list`);
  box.dataset.key = `graph ${key2} filter`;
  box.oninput = () => actions2.graphEdit({ queries: { ...queries, [key2]: box.value } });
  const options = [["", empty3], ...names.map((n) => [n, n])];
  const select2 = selectOf(
    `graph ${key2}`,
    options,
    value,
    (next) => actions2.graphEdit({ [key2]: next })
  );
  const node = field(label, select2);
  node.insertBefore(box, select2);
  return [node];
}
var DIRECTIONS = [
  ["both", "Both"],
  ["dependents", "Dependents"],
  ["dependencies", "Dependencies"]
];
var DEPTH_MAX = 10;
function focusControls(state2, actions2) {
  const { direction, depth } = state2.graph;
  const direct = segmented({
    id: "graph-direction",
    labelledBy: "graph-direction-label",
    options: DIRECTIONS,
    value: direction,
    key: (value) => `graph direction ${value}`,
    change: (value) => actions2.graphEdit({ direction: value })
  });
  const depthBox = stepper({
    id: "graph-depth",
    key: "graph depth",
    label: "Depth",
    value: String(depth),
    min: 0,
    max: DEPTH_MAX,
    // Typing sends nothing until the edit ends: a half-typed number is no depth.
    input: () => {
    },
    commit: (raw) => actions2.graphEdit(/^\d+$/.test(raw) ? { depth: Math.min(DEPTH_MAX, Number(raw)) } : {})
  });
  return el(
    "div",
    { className: "graph-group" },
    ...picker2("focus", "Focus", "No focus", state2, actions2),
    el(
      "div",
      { className: "field" },
      el("span", { id: "graph-direction-label", className: "legend", textContent: "Direction" }),
      direct
    ),
    field("Depth (0 = no limit)", depthBox, "graph-depth")
  );
}
function pathOf(graph2) {
  const { data, from, to } = graph2;
  if (!data || !from || !to) return { names: [], line: "" };
  const { names, edges } = data;
  const found = shortestPath(
    adjacency(names.length, edges),
    names.indexOf(from),
    names.indexOf(to)
  );
  if (!found) return { names: [], line: "No dependency path" };
  const path = found.path.map((at) => names[at]);
  if (path.length === 1) return { names: path, line: `Path: ${from} only` };
  const reversed = found.reversed ? `${from} does not depend on ${to}. Reverse path: ` : "Path: ";
  return { names: path, line: `${reversed}${path.join(" depends on ")}` };
}
function affectedControls(state2, actions2, { refField: refField2 }) {
  const { graph: graph2, open } = state2;
  const edit = { ...actions2, edit: actions2.graphRefs };
  const refs = open?.refs ?? [];
  const run2 = button("graph affected", "Highlight affected", actions2.graphAffected);
  run2.setAttribute("aria-disabled", String(graph2.affecting));
  return el(
    "div",
    { className: "graph-group" },
    ...refField2("Compare with", "base", baseOf(graph2, open), refs, graph2.typed, edit, false),
    ...refField2("Up to", "head", graph2.head, refs, graph2.typed, edit, false),
    run2
  );
}
function affectedLine(graph2, drawn2) {
  if (graph2.affecting) return "Reading the affected projects from Nx...";
  const { highlight, note } = graph2;
  if (!highlight) return note ?? "";
  const { base, head, names } = highlight;
  const shown = graph2.focus ? `, ${drawn2.filter((name) => names.has(name)).length} drawn` : "";
  const count = `${plural2(names.size, "project")} affected${shown}`;
  return `${count}. Compared with ${base}, up to ${head || "working tree"}.`;
}
var arranged;
function arrange(visible, edges) {
  const nodes = visible.join();
  if (arranged?.edges !== edges || arranged.nodes !== nodes)
    arranged = { edges, nodes, result: layout(visible, edges) };
  return arranged.result;
}
function edgePath(from, to, ends) {
  if (from === to) return `M${from.x + NODE_WIDTH} ${from.y + 6}c24 -6 24 22 0 16`;
  const down = to.y > from.y;
  const x = from.x + NODE_WIDTH / 2;
  const y = from.y + (down ? NODE_HEIGHT : 0);
  const toX = to.x + NODE_WIDTH / 2;
  const toY = to.y + (down ? 0 : NODE_HEIGHT);
  if (Math.abs(to.rank - from.rank) < 2) return `M${x} ${y}L${toX} ${toY}`;
  const skipped = ends.slice(Math.min(from.rank, to.rank) + 1, Math.max(from.rank, to.rank));
  const lane = Math.max(...skipped) + LANE;
  const turn = down ? TURN : -TURN;
  return `M${x} ${y}V${y + turn}H${lane}V${toY - turn}H${toX}V${toY}`;
}
function rankEnds(positions) {
  const ends = [];
  for (const { rank, x } of positions.values())
    ends[rank] = Math.max(ends[rank] ?? 0, x + NODE_WIDTH);
  return ends;
}
function edgeLines({ names, edges }, positions, path) {
  const onPath = (from, to) => path.some((name, i) => name === from && path[i + 1] === to);
  const lines = [];
  const ends = rankEnds(positions);
  for (let i = 0; i < edges.length; i += 2) {
    const from = positions.get(edges[i]);
    const to = positions.get(edges[i + 1]);
    if (!from || !to) continue;
    const thick = onPath(names[edges[i]] ?? "", names[edges[i + 1]] ?? "");
    lines.push(
      svg("path", {
        d: edgePath(from, to, ends),
        class: thick ? "edge on-path" : "edge",
        "marker-end": "url(#graph-arrow)"
      })
    );
  }
  return lines;
}
function nodeBox(name, { x, y }, marks, actions2) {
  const affected = marks.affected.has(name);
  const path = marks.path.includes(name);
  const classes = ["node", affected && "affected", name === marks.selected && "selected"];
  const tags = [affected && "affected", path && "path"].filter(Boolean).join(", ");
  const middle = x + NODE_WIDTH / 2;
  const title = svg("title", {});
  title.textContent = name;
  const node = svg(
    "g",
    { class: classes.filter(Boolean).join(" ") },
    title,
    svg("rect", { x, y, width: NODE_WIDTH, height: NODE_HEIGHT, rx: 4 })
  );
  if (path)
    node.append(
      svg("rect", {
        class: "outline",
        x: x - 3,
        y: y - 3,
        width: NODE_WIDTH + 6,
        height: NODE_HEIGHT + 6,
        rx: 6
      })
    );
  const letters = [...name];
  const shown = letters.length > NAME_LIMIT ? `${letters.slice(0, NAME_LIMIT - 1).join("")}\u2026` : name;
  node.append(text(shown, { x: middle, y: y + NODE_HEIGHT / 2 }));
  if (tags) node.append(text(tags, { class: "tag", x: middle, y: y + NODE_HEIGHT + 11 }));
  node.onclick = () => {
    const row2 = document.querySelector(
      `[data-key="${CSS.escape(`graph row ${name}`)}"]`
    );
    row2?.focus({ preventScroll: true });
    row2?.scrollIntoView({ block: "center" });
    actions2.graphSelect(name, true);
  };
  return node;
}
function fitPercent(width) {
  const available = document.getElementById("content")?.clientWidth;
  if (!available) return 100;
  return Math.min(100, Math.max(MIN_ZOOM, Math.floor((available - 2) / width * 100)));
}
function drawing(data, visible, zoom, marks, actions2) {
  const { positions, width, height } = arrange(visible, data.edges);
  const lines = edgeLines(data, positions, marks.path);
  const boxes = visible.map(
    (at) => nodeBox(
      data.names[at],
      positions.get(at),
      marks,
      actions2
    )
  );
  const arrow = svg(
    "marker",
    {
      id: "graph-arrow",
      viewBox: "0 0 6 6",
      refX: 6,
      refY: 3,
      markerWidth: 6,
      markerHeight: 6,
      markerUnits: "userSpaceOnUse",
      orient: "auto"
    },
    svg("path", { d: "M0 0L6 3L0 6z" })
  );
  const full = { width: width + PAD * 2, height: height + PAD * 2 };
  const percent = zoom === "fit" ? fitPercent(full.width) : zoom;
  const root = svg(
    "svg",
    {
      role: "img",
      "aria-label": `Dependency graph of ${plural2(visible.length, "project")} and ${plural2(lines.length, "dependency", "dependencies")}. The list after it names each one.`,
      viewBox: `${-PAD} ${-PAD} ${full.width} ${full.height}`,
      width: full.width * percent / 100,
      height: full.height * percent / 100
    },
    svg("defs", {}, arrow),
    ...lines,
    ...boxes
  );
  const scroll = el("div", { className: "graph-scroll", tabIndex: 0 });
  scroll.append(root);
  scroll.setAttribute("role", "group");
  scroll.setAttribute("aria-label", "Drawing; the arrow keys scroll it");
  scroll.dataset.scroll = "graph";
  scroll.dataset.key = "graph drawing";
  return { node: scroll, percent };
}
function zoomBar(percent, fit, actions2) {
  const zoom = fit ? Math.round(percent / 25) * 25 : percent;
  const step = (key2, label, by) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom + by));
    const node = button(`graph ${key2}`, label, () => actions2.graphEdit({ zoom: next }));
    node.setAttribute("aria-disabled", String(next === zoom));
    return node;
  };
  const whole = button("graph fit", "Fit", () => actions2.graphEdit({ fit: true }));
  whole.setAttribute("aria-pressed", String(fit));
  return el(
    "div",
    { className: "graph-zoom" },
    whole,
    step("out", "Zoom out", -25),
    el("span", { className: "muted", textContent: fit ? `Fit ${percent}%` : `${percent}%` }),
    step("in", "Zoom in", 25)
  );
}
function list(data, visible, marks, state2, actions2, { projectBody: projectBody2 }) {
  const { names, edges, noData } = data;
  const { dependencies, dependents } = adjacency(names.length, edges);
  const named2 = (label, at = []) => el("p", {
    className: "muted",
    textContent: `${label}: ${at.map((i) => names[i]).join(", ") || "none"}`
  });
  const sorted2 = visible.map((at) => [names[at], at]).sort(([a], [b]) => a.localeCompare(b));
  return el(
    "ul",
    { className: "graph-list" },
    ...sorted2.map(([name, at]) => {
      const pick = button(`graph row ${name}`, name, () => actions2.graphSelect(name));
      const selected2 = name === marks.selected;
      if (selected2) pick.setAttribute("aria-current", "true");
      const tags = [marks.affected.has(name) && "affected", marks.path.includes(name) && "path"];
      return el(
        "li",
        {},
        el(
          "div",
          { className: "row" },
          pick,
          ...tags.filter((tag) => !!tag).map(
            (tag) => el("span", { className: `graph-tag ${tag}`, textContent: tag })
          )
        ),
        ...noData || !selected2 ? [] : [named2("Depends on", dependencies[at]), named2("Used by", dependents[at])],
        ...selected2 ? [projectBody2(name, detailOf(state2.details, name), state2, actions2)] : []
      );
    })
  );
}
function drawn(data, visible, marks, state2, actions2, shared) {
  const { zoom, fit } = state2.graph;
  const picture = drawing(data, visible, fit ? "fit" : zoom, marks, actions2);
  return [
    zoomBar(picture.percent, fit, actions2),
    picture.node,
    list(data, visible, marks, state2, actions2, shared)
  ];
}
function moreControls(state2, actions2, shared, noData) {
  const { graph: graph2 } = state2;
  const used = graph2.from !== "" || graph2.to !== "" || graph2.base !== void 0 || graph2.head !== "" || graph2.typed.length > 0 || !!graph2.highlight || graph2.affecting || !!graph2.affectedError || !!graph2.note;
  const ends = noData ? [] : [
    el(
      "div",
      { className: "graph-group" },
      ...picker2("from", "Path from", "Choose a project", state2, actions2),
      ...picker2("to", "Path to", "Choose a project", state2, actions2)
    )
  ];
  return disclosure(
    "graph-more",
    "Path and affected",
    used,
    state2,
    actions2,
    ...ends,
    affectedControls(state2, actions2, shared)
  );
}
function graphView(state2, actions2, shared) {
  const { graph: graph2 } = state2;
  const { data, error } = graph2;
  const alert = live("graph-error", "alert", error);
  if (!data)
    return error ? [alert, primary("graph refresh", "Retry", actions2.graphRefresh)] : [loading("Reading the graph from Nx...", 4)];
  const { names, edges, noData } = data;
  if (names.length === 0) return [alert, muted("This workspace has no projects.")];
  const start = names.indexOf(graph2.focus);
  const visible = start < 0 ? names.map((_, at) => at) : focused(adjacency(names.length, edges), start, graph2.direction, graph2.depth || void 0);
  const over = tooMany(visible);
  const cap = start < 0 ? `${names.length} projects, more than ${LIMIT}. Choose a focus project to draw the graph.` : `The focus reaches ${visible.length} projects, more than ${LIMIT}. Choose a smaller depth or another focus.`;
  const path = pathOf(graph2);
  const marks = {
    affected: graph2.highlight?.names ?? /* @__PURE__ */ new Set(),
    path: path.names,
    selected: graph2.selected
  };
  const drawnNames = over ? [] : visible.map((at) => names[at]);
  return [
    alert,
    ...noData ? [
      el("p", { textContent: "No dependency data" }),
      primary("graph refresh", "Refresh", actions2.graphRefresh)
    ] : [focusControls(state2, actions2)],
    moreControls(state2, actions2, shared, noData),
    live("graph-path", "status", path.line),
    live("graph-affected", "status", affectedLine(graph2, drawnNames)),
    live("graph-affected-error", "alert", graph2.affectedError),
    live("graph-cap", "status", over ? cap : ""),
    ...over ? [] : drawn(data, visible, marks, state2, actions2, shared)
  ];
}

// src/panel/view.ts
var MATCH_ROWS = 50;
function emptyState(name, title, message2, ...after) {
  return el(
    "div",
    { className: "state" },
    el("span", { className: "state-icon" }, icon(name)),
    el("p", { className: "state-title", textContent: title }),
    muted(message2),
    ...after
  );
}
function labelNode(text2, className = "label") {
  const at = text2.indexOf(":");
  const node = el("span", { className, title: text2 });
  if (at < 0) node.textContent = text2;
  else {
    node.append(
      el("span", { className: "project", textContent: text2.slice(0, at) }),
      el("span", { className: "colon", textContent: ":" }),
      el("span", { className: "target", textContent: text2.slice(at + 1) })
    );
  }
  return node;
}
function runButton(area, task, state2, actions2) {
  const label = taskLabel(task);
  const started = state2.started.has(label);
  const name = started ? `Run ${label}, started` : `Run ${label}`;
  const node = button(`${area}run ${label}`, "", () => actions2.run(task), name);
  node.className = started ? "run started" : "run";
  node.append(icon(started ? "done" : "run"));
  node.title = state2.running.has(label) ? `${label} is starting` : `Run ${label} in an Orca terminal. A repeat run can close its old terminal.`;
  node.setAttribute("aria-disabled", String(state2.running.has(label)));
  return node;
}
function star(area, task, state2, actions2) {
  const label = taskLabel(task);
  const on = isFavourite(state2.lists.favourites, task);
  const node = button(
    `${area}star ${label}`,
    "",
    () => actions2.star(task, !on),
    `Favourite ${label}`
  );
  node.className = "star";
  node.append(icon("star"));
  node.tabIndex = -1;
  node.setAttribute("aria-pressed", String(on));
  node.title = on ? `Remove ${label} from Favourites` : `Add ${label} to Favourites`;
  return node;
}
function taskRow(task, name, text2, state2, actions2) {
  const title = el("span", { className: "name" }, el("span", { textContent: name }));
  title.title = name;
  if (text2) title.append(el("code", { className: "muted", textContent: text2, title: text2 }));
  return el(
    "div",
    { className: "row" },
    title,
    star("tree ", task, state2, actions2),
    runButton("tree ", task, state2, actions2)
  );
}
function targets(project, detail, state2, actions2) {
  if (detail.targets.length === 0) return muted("No targets");
  return el(
    "ul",
    { className: "targets" },
    ...detail.targets.map((target) => {
      const task = { project, target: target.name };
      const configurations = target.configurations.map(
        (configuration) => el("li", {}, taskRow({ ...task, configuration }, `:${configuration}`, "", state2, actions2))
      );
      return el(
        "li",
        {},
        taskRow(task, target.name, targetText(target), state2, actions2),
        ...configurations.length > 0 ? [el("ul", { className: "configs" }, ...configurations)] : []
      );
    })
  );
}
function projectBody(name, detail, state2, actions2) {
  if (detail) return targets(name, detail, state2, actions2);
  const failure2 = state2.failures.get(name);
  if (!failure2) return muted("Loading targets from Nx...");
  return el(
    "div",
    {},
    el("p", { className: "error", textContent: failure2 }),
    button(`retry ${name}`, "Retry", () => actions2.load(name), `Retry ${name}`)
  );
}
function projectItem(row2, state2, actions2) {
  const { name, detail, expanded } = row2;
  const toggle = button(`project ${name}`, "", () => actions2.toggle(name));
  toggle.className = "toggle";
  toggle.title = name;
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.append(icon("chevron"), el("span", { className: "project-name", textContent: name }));
  const type = badge(name, detail?.projectType);
  if (type) toggle.append(el("span", { className: "badge muted", textContent: type }));
  const item = el("li", {}, el("div", { className: "row" }, toggle));
  if (expanded) {
    const body2 = el("div", { id: `body-${name}` }, projectBody(name, detail, state2, actions2));
    toggle.setAttribute("aria-controls", body2.id);
    item.append(body2);
  }
  return item;
}
function ageOf(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 6e4);
  if (minutes < 1) return "just now";
  const [count, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 1440 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / 1440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}
function refreshPrompt({ status }, actions2) {
  if (status?.state === "discovering" || status?.state === "failed") return [];
  const again = primary("empty refresh", "Refresh", () => actions2.refresh());
  const message2 = "Refresh to list the projects of the paired server.";
  return [emptyState("folder", "No project list yet", message2, again)];
}
function remoteNotes(state2, actions2) {
  const { open } = state2;
  if (!open?.remote || !isRemote(open)) return [];
  const { at, failed } = open.remote;
  const settings2 = () => button("open settings", "Open Settings", () => actions2.tab("settings"));
  const unset = (text2) => open.runner === "" ? [el("p", { textContent: text2 }), settings2()] : [];
  if (at === void 0) {
    const note2 = unset("To run typed names, set the runner in Settings for this workspace");
    return [...refreshPrompt(state2, actions2), ...note2];
  }
  const listed = muted(`Listed ${ageOf(at)}${failed ? ". The last Refresh failed" : ""}`);
  const note = failed ? unset("Set the runner in Settings for this workspace") : [];
  return [listed, ...note];
}
function projectsHeading(state2) {
  const heading = el("h2", {}, icon("folder"), "Projects");
  if (state2.cached && !isRemote(state2.open)) {
    const cached = el("span", { className: "badge muted" }, "cached");
    cached.title = "Saved from the last scan. The list updates when Nx answers.";
    heading.append(cached);
  }
  if (state2.status?.state === "discovering" && state2.names.length > 0) {
    heading.append(el("span", { className: "muted" }, "Refreshing..."));
  }
  return heading;
}
function noProjects(state2, actions2, heading) {
  if (matchesOf(state2).length > 0) return [];
  if (state2.names.length > 0) {
    return [emptyState("search", "No matching project", "Clear the filter to see every project.")];
  }
  if (state2.status?.state === "discovering") {
    return [heading, loading("Asking Nx for the project list...", 4)];
  }
  if (state2.status?.state === "failed") return [];
  if (isRemote(state2.open) && state2.open?.remote?.at === void 0) return [];
  const again = primary("empty refresh", "Refresh", () => actions2.refresh());
  return [emptyState("folder", "No projects", "Nx returned none for this workspace.", again)];
}
function projects(state2, actions2) {
  const names = matchProjects(state2.query, state2.names);
  const { rows, more } = treeRows(names, state2.details, state2.expanded);
  const heading = projectsHeading(state2);
  if (rows.length === 0) return noProjects(state2, actions2, heading);
  const list2 = el("ul", {}, ...rows.map((row2) => projectItem(row2, state2, actions2)));
  return more ? [heading, list2, muted(more)] : [heading, list2];
}
function manyRowNode(area, row2, state2, actions2) {
  const { request, label, note, missing: missing2, removable } = row2;
  const id = JSON.stringify(request);
  const full = `${label} (${note})`;
  const title = el(
    "span",
    { className: missing2 ? "name muted" : "name", title: full },
    el("span", { className: "label", textContent: label }),
    el("code", { className: "muted", textContent: note })
  );
  if (missing2) title.append(el("small", { textContent: MISSING }));
  const node = el("div", { className: "row" }, title);
  if (missing2 && removable) {
    const remove = () => actions2.starMany(request, false);
    node.append(button(`${area}remove ${id}`, "Remove", remove, `Remove ${full}`));
    return el("li", {}, node);
  }
  const on = isStarred(state2.lists.many?.favourites ?? [], request);
  const text2 = {
    id,
    label,
    full,
    on,
    busy: state2.run.running,
    runLabel: `Run ${full}`,
    runTitle: `Run ${full} in an Orca terminal. A repeat run can close its old terminal.`
  };
  node.append(
    ...starAndRun(
      area,
      text2,
      () => actions2.starMany(request, !on),
      () => actions2.rerun(request)
    )
  );
  return el("li", {}, node);
}
function starAndRun(area, text2, toggle, run2) {
  const star2 = button(`${area}star ${text2.id}`, "", toggle, `Favourite ${text2.full}`);
  star2.className = "star";
  star2.append(icon("star"));
  star2.tabIndex = -1;
  star2.setAttribute("aria-pressed", String(text2.on));
  star2.title = text2.on ? `Remove ${text2.label} from Favourites` : `Add ${text2.label} to Favourites`;
  const go = button(`${area}run ${text2.id}`, "", run2, text2.runLabel);
  go.className = area.startsWith("Favourites") ? "run primary" : "run";
  go.append(icon("run"));
  go.title = text2.runTitle;
  go.setAttribute("aria-disabled", String(text2.busy));
  return [star2, go];
}
function genRowNode(area, row2, state2, actions2) {
  const { gen, label, note } = row2;
  const full = note ? `${label} (${note})` : label;
  const title = el(
    "span",
    { className: "name", title: full },
    el("span", { className: "label", textContent: label }),
    el("code", { className: "muted", textContent: note })
  );
  const on = isGenStarred(state2.lists.gen?.favourites ?? [], gen);
  const text2 = {
    id: JSON.stringify(gen),
    label,
    full,
    on,
    busy: state2.gen.busy,
    runLabel: `Dry run ${full}`,
    runTitle: `Fill the Generate form with ${full} and run its dry run. Nothing is generated.`
  };
  const buttons = starAndRun(
    area,
    text2,
    () => actions2.starGen(gen, !on),
    () => actions2.fillGen(gen)
  );
  return el("li", {}, el("div", { className: "row" }, title, ...buttons));
}
function listTitle(label, missing2) {
  const title = el("span", { className: missing2 ? "name muted" : "name" }, labelNode(label));
  if (missing2) title.append(el("small", { textContent: MISSING }));
  return title;
}
function listRow(area, row2, state2, actions2) {
  if ("request" in row2) return manyRowNode(area, row2, state2, actions2);
  if ("gen" in row2) return genRowNode(area, row2, state2, actions2);
  const { task, label, missing: missing2, removable } = row2;
  const node = el("div", { className: "row" }, listTitle(label, missing2));
  if (missing2 && removable) {
    const remove = () => actions2.star(task, false);
    node.append(button(`${area}remove ${label}`, "Remove", remove, `Remove ${label}`));
    return el("li", {}, node);
  }
  const run2 = runButton(area, task, state2, actions2);
  if (area.startsWith("Favourites")) run2.classList.add("primary");
  node.append(star(area, task, state2, actions2), run2);
  return el("li", {}, node);
}
var SECTION_ICONS = /* @__PURE__ */ new Map([["Favourites", "star"]]);
var sectionHeading = (title, total) => el("h2", {}, icon(SECTION_ICONS.get(title) ?? "clock"), total ? `${title} (${total})` : title);
var lists = (state2, actions2) => (
  // In the fallback the list is stale or absent, so it cannot show that a stored name is gone.
  listRows(state2.lists, typesNames(state2.open) ? [] : state2.names, state2.details).flatMap(
    (section) => {
      const { title } = section;
      const rows = section.rows.filter((row2) => subsequence(state2.query, row2.label) !== void 0);
      if (rows.length === 0) return [];
      const { shown, hidden } = capRows(rows, state2.showAll.has(title) || state2.query !== "");
      const list2 = el("ul", {}, ...shown.map((row2) => listRow(`${title} `, row2, state2, actions2)));
      const nodes = [sectionHeading(title, hidden ? rows.length : void 0), list2];
      if (hidden) {
        const more = button(`more ${title}`, "Show all", () => actions2.showAll(title));
        more.className = "link";
        nodes.push(more);
      }
      return nodes;
    }
  )
);
function tail(text2 = "", open, actions2) {
  const details = el(
    "details",
    { open },
    el("summary", { textContent: "Nx output" }),
    el("pre", { textContent: text2 })
  );
  details.ontoggle = () => actions2.tail(details.open);
  return details;
}
function readyNotice(state2) {
  const { status } = state2;
  if (status?.state !== "ready" || !status.notice) return [];
  return status.notice.split("\n").map((line) => el("p", { textContent: line }));
}
function armedButton(key2, text2, armedText, state2, actions2, act, className = "") {
  const on = state2.armed === key2;
  const node = button(key2, on ? armedText : text2, () => {
    if (!on) return actions2.arm(key2);
    actions2.arm(void 0);
    act();
  });
  node.className = on ? `${className} armed`.trim() : className;
  return node;
}
var turnOff = (state2, actions2) => armedButton(
  "turn-off",
  "Turn off for this project",
  "Press again to turn off",
  state2,
  actions2,
  () => actions2.turnOff()
);
var turnOffButton = (state2, actions2) => state2.open?.enabled ? [turnOff(state2, actions2)] : [];
function failure(state2, actions2) {
  const { status } = state2;
  if (status?.state !== "failed") return [];
  const retry = primary("retry", "Retry", () => actions2.retry());
  return [
    emptyState(
      "alert",
      "Nx could not list projects",
      "Check the Nx output below, then retry.",
      retry,
      ...turnOffButton(state2, actions2)
    ),
    ...status.notice ? [el("p", { textContent: status.notice })] : [],
    tail(status.stderrTail, state2.tailOpen, actions2)
  ];
}
var blocked = (state2) => state2.open?.runner === "" && !isRemote(state2.open);
var off = (state2) => isOff(state2.open, state2.status);
function offView(state2, actions2) {
  return [
    emptyState(
      "power",
      "Nx Runner is off for this project",
      "Enable it to list projects and run targets.",
      ...offLines(state2.open).map((line) => el("p", { className: "error", textContent: line })),
      primary("enable", "Enable Nx Runner here", () => actions2.enable())
    )
  ];
}
var tabOf = (state2) => tabsFor(state2.open, state2.status).some(({ id }) => id === state2.tab) ? state2.tab : "tasks";
function choiceControl(rule, id, options, state2, actions2) {
  const { key: key2 } = rule;
  return segmented({
    id,
    labelledBy: `${id}-label`,
    options: options.map((option) => [option, CHOICES[option] ?? option]),
    value: String(state2.settings.values[key2]),
    key: (option) => `setting ${key2} ${option}`,
    change: (option) => actions2.setting(key2, option)
  });
}
function selectControl(rule, id, options, state2, actions2) {
  const node = el(
    "select",
    { id },
    ...options.map(
      (option) => el("option", { value: option, textContent: CHOICES[option] ?? option })
    )
  );
  node.value = String(state2.settings.values[rule.key]);
  node.onchange = () => actions2.setting(rule.key, node.value);
  return node;
}
function colourControl(rule, id, state2, actions2) {
  const { key: key2 } = rule;
  const stored = String(state2.settings.values[key2]);
  const picker3 = el("input", { type: "color", value: stored.toLowerCase() });
  picker3.dataset.key = `setting ${key2} picker`;
  picker3.setAttribute("aria-label", "Pick a custom colour");
  picker3.onchange = () => actions2.setting(key2, picker3.value.toUpperCase());
  const text2 = el("input", {
    id,
    type: "text",
    value: state2.settings.drafts[key2] ?? stored,
    maxLength: rule.maxLength ?? 7,
    spellcheck: false
  });
  text2.dataset.key = `setting ${key2}`;
  text2.oninput = () => actions2.draft(key2, text2.value);
  text2.onchange = () => actions2.setting(key2, text2.value.trim());
  return el("div", { className: "colour" }, picker3, text2);
}
function checkControl(rule, id, state2, actions2) {
  const node = el("input", {
    id,
    type: "checkbox",
    checked: state2.settings.values[rule.key] === true
  });
  node.onchange = () => actions2.setting(rule.key, node.checked);
  return node;
}
function numberControl(rule, id, state2, actions2) {
  const { key: key2, minimum, maximum } = rule;
  return stepper({
    id,
    key: `setting ${key2}`,
    label: TITLES[key2] ?? key2,
    value: state2.settings.drafts[key2] ?? String(state2.settings.values[key2]),
    min: minimum,
    max: maximum,
    input: (raw) => actions2.draft(key2, raw),
    commit: (raw) => actions2.setting(key2, parse(rule, raw))
  });
}
function listControl(rule, id, options, state2, actions2) {
  const build = options.length > 5 ? selectControl : choiceControl;
  return build(rule, id, options, state2, actions2);
}
function controlNode(rule, id, state2, actions2) {
  const control2 = controlOf(rule);
  if (control2.kind === "select") return listControl(rule, id, control2.options, state2, actions2);
  if (control2.kind === "colour") return colourControl(rule, id, state2, actions2);
  if (control2.kind === "checkbox") return checkControl(rule, id, state2, actions2);
  return numberControl(rule, id, state2, actions2);
}
function resetButton(rule, state2, actions2) {
  if (!isChanged(rule, state2.settings.values)) return [];
  const reset = () => actions2.setting(rule.key, rule.default);
  const node = button(`reset ${rule.key}`, "Reset", reset, `Reset ${TITLES[rule.key]}`);
  node.className = "link";
  return [node];
}
function settingRow(rule, state2, actions2) {
  const { key: key2 } = rule;
  const id = `setting-${key2}`;
  const error = state2.settings.errors[key2];
  const control2 = controlNode(rule, id, state2, actions2);
  const group = control2.getAttribute("role") === "radiogroup";
  const target = "field" in control2 ? control2.field : control2;
  if (!group && control2.className !== "colour" && target === control2) {
    control2.dataset.key = `setting ${key2}`;
  }
  target.setAttribute("aria-describedby", error ? `${id}-help ${id}-error` : `${id}-help`);
  const label = el(group ? "span" : "label", {
    id: `${id}-label`,
    className: "title",
    textContent: TITLES[key2]
  });
  if (label instanceof HTMLLabelElement) label.htmlFor = id;
  if (state2.saved === key2)
    label.append(el("span", { className: "muted saved", textContent: "Saved" }));
  const about = disclosure(
    `about-${key2}`,
    "About",
    false,
    state2,
    actions2,
    el(
      "p",
      { id: `${id}-help`, className: "hint muted" },
      el("span", { textContent: HELP[key2] }),
      el("span", { textContent: facts(rule) })
    )
  );
  about.className = "more about";
  const row2 = el(
    "div",
    { className: rule.type === "boolean" ? "setting inline" : "setting" },
    label,
    control2,
    ...resetButton(rule, state2, actions2),
    about
  );
  if (error) {
    target.setAttribute("aria-invalid", "true");
    row2.append(
      el("p", { id: `${id}-error`, className: "error", role: "alert", textContent: error })
    );
  }
  return row2;
}
function settingsView(state2, actions2) {
  const { rules } = state2.settings;
  if (rules.length === 0) return [muted("Loading settings...")];
  const changed2 = rules.some((rule) => isChanged(rule, state2.settings.values));
  const all = armedButton(
    "reset-all",
    "Reset all settings",
    "Press again to reset all",
    state2,
    actions2,
    () => actions2.resetSettings(),
    "reset-all"
  );
  all.setAttribute("aria-disabled", String(!changed2));
  if (!changed2) all.onclick = null;
  return [
    ...rules.filter((rule) => rule.key !== "accentHex" || state2.settings.values.accentColour === "custom").filter((rule) => rule.key !== "shell" || !isRemote(state2.open)).map((rule) => settingRow(rule, state2, actions2)),
    all,
    el(
      "section",
      { className: "workspace-switch" },
      el("h2", {}, "This project"),
      muted(
        "Nx Runner is on for every workspace of this project. Turn it off to stop all Nx runs. Your settings and lists stay."
      ),
      turnOff(state2, actions2)
    )
  ];
}
function tasksView(state2, actions2) {
  const lines = state2.open?.notice?.split("\n") ?? [];
  const paragraphs = (rest) => rest.map((line) => el("p", { textContent: line }));
  if (blocked(state2)) {
    const [first = "", ...rest] = lines;
    const { icon: name, title, message: message2 } = blockedState(first);
    const again = primary("reconnect", "Check again", () => actions2.reconnect());
    const off2 = turnOffButton(state2, actions2);
    return [emptyState(name, title, message2, ...paragraphs(rest), again, ...off2)];
  }
  const notices = paragraphs(lines);
  return [
    ...notices,
    ...remoteNotes(state2, actions2),
    ...typedRun(state2, actions2),
    ...readyNotice(state2),
    ...failure(state2, actions2),
    ...lists(state2, actions2),
    ...projects(state2, actions2)
  ];
}
function checks(legend, list2, options, ticked, actions2, ...before) {
  const boxes = options.map((name) => {
    const box = el("input", { type: "checkbox", checked: ticked(name) });
    box.dataset.key = `pick ${list2} ${name}`;
    box.onchange = () => actions2.pick(list2, name, box.checked);
    return el("label", { className: "pick", title: name }, box, el("span", { textContent: name }));
  });
  const scroll = boxes.length > 0 ? el("div", { className: "picks" }, ...boxes) : muted("No projects yet.");
  scroll.dataset.scroll = list2;
  return el("fieldset", {}, el("legend", { textContent: legend }), ...before, scroll);
}
function textField(label, key2, value, actions2, hint = "", invalid = false) {
  const input2 = el("input", { type: "text", id: `run-${key2}`, value, spellcheck: false });
  input2.autocomplete = "off";
  input2.placeholder = hint;
  input2.dataset.key = `run ${key2}`;
  input2.oninput = () => actions2.edit({ [key2]: input2.value });
  if (invalid) {
    input2.setAttribute("aria-invalid", "true");
    input2.setAttribute("aria-describedby", "run-command");
  }
  return el("div", { className: "field" }, el("label", { htmlFor: input2.id }, label), input2);
}
var OTHER = " other";
function refField(label, key2, value, refs, typed2, actions2, invalid) {
  const hint = key2 === "head" ? "Working tree" : "";
  const text2 = textField(label, key2, value, actions2, hint, invalid);
  if (refs.length === 0) return [text2];
  const other = typed2.includes(key2);
  const names = key2 === "head" ? ["", ...refs] : refs;
  const all = names.includes(value) || !value && key2 === "base" ? names : [value, ...names];
  const select2 = el(
    "select",
    { id: `run-${key2}-list` },
    ...all.map((name) => {
      const refused = name !== "" && !isRef(name);
      const text3 = refused ? `${name} (Name not allowed)` : name || "Working tree";
      return el("option", { value: name, textContent: text3, disabled: refused });
    }),
    el("option", { value: OTHER, textContent: "Other branch or commit..." })
  );
  select2.value = other ? OTHER : value;
  select2.dataset.key = `run ${key2} list`;
  select2.onchange = () => {
    const rest = typed2.filter((name) => name !== key2);
    if (select2.value === OTHER) actions2.edit({ typed: [...rest, key2] });
    else actions2.edit({ typed: rest, [key2]: select2.value });
  };
  const list2 = el("label", { htmlFor: select2.id }, label);
  return [el("div", { className: "field" }, list2, select2), ...other ? [text2] : []];
}
function typedRun({ open, run: run2 }, actions2) {
  if (!typesNames(open)) return [];
  const task = typedTask(run2);
  const go = primary("typed run", "Run", () => {
    if (task) actions2.run(task);
  });
  go.setAttribute("aria-disabled", String(!task));
  return [
    el("h2", {}, "Run by name"),
    textField("Project name", "taskProject", run2.taskProject, actions2),
    textField("Target name", "taskTarget", run2.taskTarget, actions2),
    textField("Configuration (optional)", "taskConfiguration", run2.taskConfiguration, actions2),
    go
  ];
}
function modeControl(state2, actions2) {
  const modes = [
    ["run-many", "Run many"],
    ["affected", "Affected"]
  ];
  const radios = modes.map(([mode, text2]) => {
    const radio = el("input", { type: "radio", name: "run-mode", value: mode });
    radio.checked = state2.run.mode === mode;
    radio.dataset.key = `run mode ${mode}`;
    radio.onchange = () => actions2.edit({ mode });
    return el("label", {}, radio, el("span", { textContent: text2 }));
  });
  const legend = el("legend", { className: "hidden-label", textContent: "Mode" });
  return el("fieldset", {}, legend, el("div", { className: "choices" }, ...radios));
}
function projectFields(state2, all, actions2) {
  const { run: run2, names } = state2;
  const box = tick(
    "run all",
    "All projects",
    all,
    (on) => actions2.edit({ projects: on ? "all" : [] })
  );
  const ticked = (name) => all || run2.projects.includes(name);
  box.className = "pick plain";
  const picks = checks("Projects", "projects", names, ticked, actions2, box);
  if (!typesNames(state2.open)) return [picks];
  return [picks, textField("Other projects", "moreProjects", run2.moreProjects, actions2)];
}
function configurationField(run2, options, actions2) {
  const select2 = el(
    "select",
    { id: "run-configuration" },
    el("option", { value: "", textContent: "Default" }),
    ...options.map((c) => el("option", { value: c.name, textContent: c.label }))
  );
  select2.value = options.some((c) => c.name === run2.configuration) ? run2.configuration : "";
  select2.dataset.key = "run configuration";
  select2.onchange = () => actions2.edit({ configuration: select2.value });
  const label = el("label", { htmlFor: select2.id }, "Configuration");
  return el("div", { className: "field" }, label, select2);
}
function previewBlock(run2, actions2) {
  const text2 = parallelRefusal(run2.parallel) ?? run2.preview?.command ?? run2.error;
  const shown = el("pre", {
    id: "run-command",
    className: run2.error || parallelRefusal(run2.parallel) ? "error" : run2.preview ? "" : "muted",
    textContent: text2 ?? "Select targets and projects to see the command."
  });
  const go = primary("run send", "Run", () => actions2.send());
  go.setAttribute("aria-disabled", String(!run2.preview || run2.running));
  go.setAttribute("aria-describedby", shown.id);
  return [el("h2", {}, "Command"), shown, go];
}
function runFailure({ failures }, actions2) {
  const text2 = loadFailure(failures);
  if (!text2) return [];
  const again = () => {
    for (const name of [...failures.keys()]) actions2.load(name);
  };
  return [
    el("p", { className: "error", textContent: text2 }),
    button("run retry", "Retry", again, "Retry loading project details")
  ];
}
function refFields({ run: run2, open }, actions2) {
  const noBase = isRemote(open) && !(run2.base ?? open?.defaultBase);
  const badRef = run2.error === "Name not allowed";
  const field2 = (label, key2, value, invalid) => refField(label, key2, value, open?.refs ?? [], run2.typed, actions2, invalid);
  const refs = [
    // In the name of the field, so that a screen reader says it on focus.
    ...field2(
      noBase ? "Compare with (required)" : "Compare with",
      "base",
      run2.base ?? open?.defaultBase ?? "",
      badRef
    ),
    ...field2("Up to (optional)", "head", run2.head, badRef && !!run2.head)
  ];
  return noBase ? [...refs, muted("Type a branch or commit to compare with")] : refs;
}
function excludeField(state2, actions2) {
  const { run: run2, names } = state2;
  const chips = run2.exclude.map((name) => {
    const chip = button(
      `run unexclude ${name}`,
      "",
      () => actions2.pick("exclude", name, false),
      `Include ${name} again`
    );
    chip.className = "chip";
    chip.title = `Include ${name} again`;
    chip.append(el("span", { textContent: name }), icon("close"));
    return chip;
  });
  const left = names.filter((name) => !run2.exclude.includes(name));
  const add = el(
    "select",
    { id: "run-exclude-add" },
    el("option", { value: "", textContent: "Add a project" }),
    ...left.map((name) => el("option", { value: name, textContent: name }))
  );
  add.value = "";
  add.dataset.key = "run exclude add";
  add.onchange = () => {
    if (add.value) actions2.pick("exclude", add.value, true);
  };
  const label = el("label", { htmlFor: add.id, textContent: "Exclude" });
  const group = el("div", { className: "chips" }, ...chips);
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Excluded projects");
  if (names.length === 0 && chips.length === 0) return muted("No projects yet.");
  return el("div", { className: "field" }, label, ...chips.length > 0 ? [group] : [], add);
}
function parallelField(run2, actions2) {
  const invalid = parallelRefusal(run2.parallel) !== void 0 || run2.error?.startsWith("Runs at once");
  const label = "Runs at once (1 to 64)";
  const input2 = (parallel) => actions2.edit({ parallel });
  const box = stepper({
    id: "run-parallel",
    key: "run parallel",
    label: "Runs at once",
    value: run2.parallel,
    min: PARALLEL_MIN,
    max: PARALLEL_MAX,
    placeholder: "Nx default",
    invalid: invalid ? { describedby: "run-command" } : void 0,
    input: input2
  });
  return el(
    "div",
    { className: "field" },
    el("label", { htmlFor: "run-parallel", textContent: label }),
    box
  );
}
function runView(state2, actions2) {
  const { run: run2, names, details } = state2;
  const affected = run2.mode === "affected";
  const found = summary(run2, names, details);
  const unlisted = failure(state2, actions2);
  const failed = runFailure(state2, actions2);
  const targets2 = found.targets.length > 0 ? [checks("Targets", "targets", found.targets, (t) => run2.targets.includes(t), actions2)] : failed.length === 0 && unlisted.length === 0 ? [muted("No targets loaded yet.")] : [];
  const typing = typesNames(state2.open);
  const all = typing ? run2.projects === "all" : found.all;
  const count = typing ? void 0 : found.runsOn;
  const runsOn = `Runs on ${count} ${count === 1 ? "project that has" : "projects that have"} the target`;
  return [
    modeControl(state2, actions2),
    ...remoteNotes(state2, actions2),
    ...unlisted,
    ...targets2,
    ...failed,
    ...typing ? [textField("Other targets", "moreTargets", run2.moreTargets, actions2)] : [],
    ...affected ? refFields(state2, actions2) : projectFields(state2, all, actions2),
    ...!affected && all ? [muted("all projects")] : [],
    ...count === void 0 ? [] : [muted(runsOn)],
    moreOptions(state2, actions2, found.configurations),
    runBar(state2, actions2)
  ];
}
function moreOptions(state2, actions2, configurations) {
  const { run: run2 } = state2;
  const used = run2.configuration !== "" || run2.parallel !== "" || run2.skipCache || run2.exclude.length > 0;
  return disclosure(
    "run-more",
    "More options",
    used,
    state2,
    actions2,
    typesNames(state2.open) ? textField("Configuration (optional)", "configuration", run2.configuration, actions2) : configurationField(run2, configurations, actions2),
    parallelField(run2, actions2),
    tick(
      "run skip",
      "Skip the Nx cache",
      run2.skipCache,
      (skipCache) => actions2.edit({ skipCache })
    ),
    excludeField(state2, actions2)
  );
}
function runBar(state2, actions2) {
  const { run: run2, lists: lists2 } = state2;
  const request = buildRequest(run2, state2);
  const starred = !!request && isStarred(lists2.many?.favourites ?? [], request);
  const star2 = button("run star", "", () => {
    if (run2.preview && request) actions2.starMany(request, !starred);
  });
  star2.className = "fav";
  star2.append(icon("star"), el("span", { textContent: "Favourite" }));
  star2.setAttribute("aria-pressed", String(starred));
  star2.title = starred ? "Remove this run from Favourites" : "Save this run to Favourites";
  star2.setAttribute("aria-disabled", String(!run2.preview));
  const reset = button("run reset", "Reset", () => actions2.resetRun());
  const extra = el("div", { className: "run-extra" }, star2, reset);
  return el("div", { className: "run-bar" }, ...previewBlock(run2, actions2), extra);
}
function localOnly({ open }, tab) {
  if (tab === "graph" && notLocal(open))
    return [muted("The graph is available for local workspaces only")];
  return void 0;
}
var TAB_HELP = {
  tasks: [
    "Type in the filter to find a target, then press Enter to run it.",
    "Open a project to see its targets.",
    "Star a target to keep it in Favourites."
  ],
  run: [
    "Pick targets and projects, then check the command.",
    "Run starts it in an Orca terminal.",
    "Affected runs only the projects that changed since the branch or commit that you compare with."
  ],
  generate: [
    "Pick a generator and fill in its options.",
    "Run a dry run to see the file changes.",
    "Generate runs it for real, after a dry run of the same options."
  ],
  graph: [
    "Pick a project in the drawing or in the list to select it.",
    "Choose a focus project to draw only what it depends on or what uses it.",
    "Highlight affected marks the projects that changed."
  ]
};
function helpFor(tab, state2, actions2) {
  const lines = TAB_HELP[tab];
  if (!lines) return [];
  const node = disclosure(
    `help-${tab}`,
    [icon("help"), el("span", { textContent: "Help" })],
    false,
    state2,
    actions2,
    ...lines.map((line) => el("p", { className: "muted", textContent: line }))
  );
  node.className = "more help";
  return [node];
}
function content(state2, actions2) {
  if (off(state2)) return offView(state2, actions2);
  const tab = tabOf(state2);
  if (tab === "settings") return settingsView(state2, actions2);
  const refused = localOnly(state2, tab);
  if (refused) return refused;
  if (blocked(state2)) return tasksView(state2, actions2);
  const help = helpFor(tab, state2, actions2);
  if (tab === "generate") return [...help, ...genView(state2, actions2)];
  if (tab === "graph") return [...help, ...graphView(state2, actions2, { projectBody, refField })];
  return [...help, ...tab === "run" ? runView(state2, actions2) : tasksView(state2, actions2)];
}
function matchesOf(state2) {
  if (off(state2) || tabOf(state2) !== "tasks") return [];
  return matchTasks(state2.query, state2.names, state2.details).slice(0, MATCH_ROWS);
}
function renderMatches(state2, actions2) {
  const input2 = document.getElementById("filter");
  const list2 = document.getElementById("matches");
  const matches = matchesOf(state2);
  const selected2 = Math.min(state2.selected, matches.length - 1);
  list2.replaceChildren(
    ...matches.map(({ task, label }, index) => {
      const option = el("div", { id: `match-${index}` }, labelNode(label));
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === selected2));
      option.onmousedown = (event) => event.preventDefault();
      option.onclick = () => actions2.run(task);
      return option;
    })
  );
  const open = matches.length > 0 && !state2.matchesShut;
  list2.hidden = !open;
  input2.setAttribute("aria-expanded", String(open));
  if (!open) input2.removeAttribute("aria-activedescendant");
  else input2.setAttribute("aria-activedescendant", `match-${selected2}`);
  list2.children[selected2]?.scrollIntoView({ block: "nearest" });
}
function renderTabs(state2, actions2) {
  const strip = document.getElementById("tabs");
  const root = document.getElementById("content");
  const tabs = tabsFor(state2.open, state2.status);
  const shown = tabs.length > 0;
  strip.hidden = !shown;
  if (shown) {
    root.setAttribute("role", "tabpanel");
    root.setAttribute("aria-labelledby", `tab-${tabOf(state2)}`);
  } else {
    root.removeAttribute("role");
    root.removeAttribute("aria-labelledby");
  }
  strip.replaceChildren(
    ...tabs.map(({ id, label }) => {
      const node = button(`tab ${id}`, label, () => actions2.tab(id));
      node.setAttribute("role", "tab");
      node.setAttribute("aria-selected", String(id === tabOf(state2)));
      node.setAttribute("aria-controls", "content");
      node.id = `tab-${id}`;
      node.tabIndex = id === tabOf(state2) ? 0 : -1;
      return node;
    })
  );
}
function renderChrome(state2) {
  const tasks = !off(state2) && tabOf(state2) === "tasks";
  document.getElementById("filter").hidden = blocked(state2) || !tasks;
  const lists2 = tasks || !off(state2) && tabOf(state2) === "run";
  const refresh = document.getElementById("refresh");
  refresh.hidden = blocked(state2) || !lists2;
  const busy = isRemote(state2.open) && state2.status?.state === "discovering";
  refresh.setAttribute("aria-disabled", String(busy));
  const { path = "", name, project } = state2.open?.workspace ?? {};
  const workspace = document.getElementById("workspace");
  const folder = path.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  workspace.textContent = [.../* @__PURE__ */ new Set([project, name || folder])].filter(Boolean).join(" / ");
  workspace.title = path;
  workspace.hidden = !path;
  document.getElementById("footer").hidden = !tasks;
}
function paintAccent(accent) {
  const pair = accentPair(accent);
  for (const [index, name] of ["--accent-light", "--accent-dark"].entries()) {
    if (pair) document.documentElement.style.setProperty(name, pair[index] ?? "");
    else document.documentElement.style.removeProperty(name);
  }
}
var find = (selector) => document.querySelector(selector);
function focusTarget(focused2) {
  const again = find(`[data-key="${CSS.escape(focused2)}"]`);
  const [verb, name] = focused2.split(" ");
  if (verb?.startsWith("gen")) return again ?? document.getElementById("gen-step");
  if (again || verb !== "reset") return again;
  return find(`[data-key="setting ${name}"], [data-key^="setting ${name} "]:checked`);
}
function render(state2, actions2) {
  paintAccent(state2.accent);
  const root = document.getElementById("content");
  const focused2 = document.activeElement?.dataset.key;
  renderChrome(state2);
  renderTabs(state2, actions2);
  renderMatches(state2, actions2);
  const active2 = document.activeElement;
  const caret = active2 instanceof HTMLInputElement ? active2.selectionStart : null;
  const end = active2 instanceof HTMLInputElement ? active2.selectionEnd : null;
  const scrolled = new Map(
    [...root.querySelectorAll("[data-scroll]")].map((node) => [
      node.dataset.scroll,
      [node.scrollTop, node.scrollLeft]
    ])
  );
  root.replaceChildren(...content(state2, actions2));
  for (const node of root.querySelectorAll("[data-scroll]")) {
    [node.scrollTop, node.scrollLeft] = scrolled.get(node.dataset.scroll) ?? [0, 0];
  }
  if (!focused2) return;
  const last = isRemote(state2.open) && tabOf(state2) === "run" ? "refresh" : "filter";
  const next = focusTarget(focused2) ?? (tabOf(state2) === "graph" ? find('[data-key="graph focus"]') : document.getElementById(last));
  const still = tabOf(state2) === "graph" && !focused2.startsWith("tree ") && next?.dataset?.key === focused2;
  next?.focus(still ? { preventScroll: true } : void 0);
  if (caret !== null && next instanceof HTMLInputElement) next.setSelectionRange(caret, end);
}

// src/panel/panel.ts
var element = (id) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`panel.html has no #${id} element`);
  return node;
};
var input = element("filter");
var message = element("message");
var call = (name, input2) => connection.call(name, input2);
var settings = createSettings(call);
var runForm = createRunForm(
  call,
  () => draw(),
  (message2) => say(message2, message2 !== "")
);
var genForm = createGenForm(
  call,
  () => draw(),
  (text2) => say(text2),
  {
    read: () => call("nx.genDraft", {}).then((answer) => answer.draft),
    write: (draft) => call("nx.genDraft", { draft }).then(() => {
    })
  }
);
var graph = createGraph(call, () => draw());
var state = {
  names: [],
  cached: false,
  tailOpen: false,
  lists: { recent: [], favourites: [] },
  details: {},
  expanded: /* @__PURE__ */ new Set(),
  failures: /* @__PURE__ */ new Map(),
  running: /* @__PURE__ */ new Set(),
  query: "",
  selected: 0,
  tab: "tasks",
  settings: settings.state,
  started: /* @__PURE__ */ new Set(),
  showAll: /* @__PURE__ */ new Set(),
  disclosed: /* @__PURE__ */ new Set(),
  run: runForm.form,
  gen: genForm.form,
  graph: graph.form
};
var BRIEF_MS = 4e3;
var alertNode = element("alert");
var expiry;
var armedTimer;
var generation = 0;
var loading2 = /* @__PURE__ */ new Map();
var filterLoads = Promise.resolve();
var lostMessage = false;
var detailFailed = false;
var workspaceId;
var reveal;
var focusedKey = () => document.activeElement?.dataset?.key;
var draw = () => {
  runForm.sync(state);
  const held = state.tab === "graph" ? focusedKey() : void 0;
  render(state, actions);
  if (held?.startsWith("tree ") || held?.startsWith("retry ")) holdRow(held);
  revealRun();
};
function holdRow(key2) {
  const kept = `[data-key="${CSS.escape(key2)}"]`;
  if (document.querySelector(".graph-list button.run") || document.querySelector(kept)) return;
  const row2 = document.querySelector(".graph-list [aria-current]");
  if (!row2) return;
  row2.scrollIntoView({ block: "center" });
  row2.focus({ preventScroll: true });
  reveal = state.graph.selected;
}
function revealRun() {
  const name = reveal;
  if (name === void 0) return;
  if (state.tab !== "graph" || state.graph.selected !== name || focusedKey() !== `graph row ${name}`) {
    reveal = void 0;
    return;
  }
  const run2 = document.querySelector(".graph-list button.run");
  if (!run2 && !Object.hasOwn(state.details, name)) return;
  reveal = void 0;
  run2?.scrollIntoView({ block: "center" });
}
var withNote = (text2, note) => [
  text2,
  ...note ? [
    " ",
    Object.assign(document.createElement("span"), { className: "muted", textContent: note })
  ] : []
];
function say(text2, failed = false, note = "", brief = false) {
  lostMessage = false;
  clearTimeout(expiry);
  const [node, other] = failed ? [alertNode, message] : [message, alertNode];
  other.replaceChildren();
  if (node.textContent !== `${text2}${note && ` ${note}`}`) {
    node.replaceChildren(...withNote(text2, note));
    if (failed && text2) node.scrollIntoView({ block: "nearest" });
  }
  if (brief) expiry = setTimeout(() => say(""), BRIEF_MS);
}
async function attempt(what, work, failure2 = (reason2) => `${what} failed: ${reason2}`) {
  console.info(`${what}: start`);
  try {
    await work();
    console.info(`${what}: done`);
  } catch (error) {
    if (!(error instanceof StaleReply)) {
      console.error(`${what}: failed`, error);
      say(failure2(error.message), true);
    }
  }
  draw();
}
function load(name) {
  if (Object.hasOwn(state.details, name)) return Promise.resolve();
  let pending = loading2.get(name);
  if (pending) return pending;
  const asked = generation;
  state.failures.delete(name);
  pending = connection.call("nx.project", { name }).then((detail) => {
    if (asked !== generation) return;
    state.details = { ...state.details, [name]: detail };
  }).catch((error) => {
    if (error instanceof StaleReply) return;
    console.error(`nx.project ${name}: failed`, error);
    if (asked === generation) state.failures.set(name, error.message);
  }).finally(() => {
    if (asked !== generation) return;
    loading2.delete(name);
    draw();
  });
  loading2.set(name, pending);
  return pending;
}
function forgetDetails() {
  generation++;
  loading2.clear();
  state.details = {};
  state.failures.clear();
}
var onDemandOnly = () => !!state.open?.remote?.namesOnly;
var loadMatches = () => {
  if (onDemandOnly()) return;
  const { query } = state;
  filterLoads = filterLoads.then(
    () => loadInTurn(detailNames(query, state.names), load, () => query !== state.query)
  );
};
function loadRunDetails() {
  if (onDemandOnly()) return;
  void filterLoads.then(() => {
    const { names } = state;
    const stale = () => state.tab !== "run" || state.names !== names;
    return loadInTurn(missingDetails(names, state.details), load, stale);
  });
}
function reload() {
  loadRunDetails();
  const shown = /* @__PURE__ */ new Set([...state.expanded, state.graph.selected]);
  const open = onDemandOnly() ? [] : [...shown].filter((name) => state.names.includes(name));
  filterLoads = filterLoads.then(() => loadInTurn(open, load, () => false));
  if (state.query) loadMatches();
}
var readLists = () => attempt("Reading Recent and Favourites", async () => {
  const lists2 = await connection.call("nx.lists", {});
  const problem2 = lists2.many?.problem;
  if (problem2 && problem2 !== state.lists.many?.problem) say(problem2, true);
  const genProblem = lists2.gen?.problem;
  if (genProblem && genProblem !== state.lists.gen?.problem) say(genProblem, true);
  state.lists = lists2;
});
var readTargets = () => attempt("Reading targets", async () => {
  const asked = generation;
  const { details } = await connection.call("nx.targets", {});
  if (asked === generation) state.details = { ...details, ...state.details };
});
async function run(task) {
  const label = taskLabel(task);
  if (state.running.has(label)) return;
  state.running.add(label);
  state.matchesShut = true;
  say(`Starting nx ${label}. A repeat run can close the terminal "nx ${label}".`);
  draw();
  await attempt(
    `Running nx ${label}`,
    async () => {
      const answer = await connection.call("nx.run", task);
      if ("error" in answer) return say(answer.error, true);
      const note = focusNote(answer.focus);
      say(`Started nx ${label}`, false, note, !note);
      state.started.add(label);
      setTimeout(() => {
        state.started.delete(label);
        draw();
      }, BRIEF_MS);
      await readLists();
    },
    (reason2) => `nx ${label} did not start. ${reason2}`
  );
  state.running.delete(label);
  draw();
}
async function runMany(work) {
  await attempt("Running Nx", async () => {
    const answer = await work();
    draw();
    if (!answer) return;
    if ("error" in answer) {
      const changed2 = answer.error === "changed";
      return say(changed2 ? "The command changed; check the new preview" : answer.error, true);
    }
    const note = focusNote(answer.focus);
    say(`Started ${answer.command}`, false, note, !note);
    await readLists();
  });
}
var actions = {
  edit: (patch) => {
    runForm.edit(patch);
    draw();
  },
  pick: (list2, name, on) => {
    runForm.pick(list2, name, on, state.names);
    if (on && list2 === "projects") void load(name);
    draw();
  },
  send: () => {
    void runMany(() => runForm.send(state));
    draw();
  },
  resetRun: () => {
    const { mode } = runForm.form;
    runForm.reset();
    runForm.edit({ mode });
    draw();
  },
  rerun: (request) => {
    say("Starting Nx...");
    void runMany(() => runForm.rerun(request));
    draw();
  },
  starMany: (request, on) => void attempt("Saving the favourite", async () => {
    await connection.call("nx.favouriteMany", { request, on });
    await readLists();
  }),
  run: (task) => void run(task),
  star: (task, on) => void attempt("Saving the favourite", async () => {
    const answer = await connection.call("nx.favourite", { ...task, on });
    state.lists = { ...state.lists, favourites: answer.favourites };
  }),
  toggle: (name) => {
    if (!state.expanded.delete(name)) {
      state.expanded.add(name);
      void load(name);
    }
    draw();
  },
  load: (name) => {
    void load(name);
    draw();
  },
  // A new session reads the workspace names and branches again, and starts discovery.
  refresh: () => {
    state.failures.clear();
    if (!isRemote(state.open)) return void connection.open();
    if (state.status?.state === "discovering") return;
    void attempt("Refreshing", async () => {
      await connection.call("nx.refresh", {});
    });
  },
  retry: () => {
    const failed = detailFailed ? [...state.failures.keys()] : [];
    if (failed.length === 0) return actions.refresh();
    state.status = void 0;
    for (const name of failed) void load(name);
    draw();
  },
  reconnect: () => void connection.open(),
  graphEdit: (patch) => {
    Object.assign(graph.form, patch);
    if (patch.zoom !== void 0) graph.form.fit = false;
    draw();
  },
  graphSelect: (name, wanted) => {
    graph.form.selected = name;
    reveal = wanted ? name : void 0;
    void load(name);
    draw();
  },
  graphRefs: (patch) => {
    graph.refs(patch);
    draw();
  },
  graphAffected: () => void graph.highlight(state.open),
  graphRefresh: () => void attempt("Reading the projects again", async () => {
    await connection.call("nx.refresh", {});
  }),
  tab: (tab) => {
    if (tab !== state.tab) graph.leave();
    state.tab = tab;
    draw();
    loadRunDetails();
    if (tab === "settings") void loadSettings();
    if (tab === "generate" && !isRemote(state.open)) void genForm.load(state);
    if (tab === "graph" && !isRemote(state.open)) void graph.load(state.open, state.status);
  },
  genLoad: () => void genForm.load(state),
  genQuery: (query) => {
    Object.assign(genForm.form, { query, listOpen: true, active: 0 });
    draw();
  },
  genList: (patch) => {
    const form = genForm.form;
    const same = Object.keys(patch).every((k) => form[k] === patch[k]);
    if (same) return;
    Object.assign(form, patch);
    draw();
  },
  genPick: (id) => void genForm.choose(id),
  fillGen: (request) => void attempt("Reading the generator", async () => {
    const found = await genForm.fill(request, state, () => {
      state.tab = "generate";
      draw();
    });
    if (!found) say(NOT_FOUND, true);
  }),
  starGen: (request, on) => void attempt("Saving the favourite", async () => {
    await connection.call("nx.favouriteGen", { request, on });
    await readLists();
  }),
  genEdit: (name, value) => {
    genForm.edit(name, value);
    draw();
  },
  genDeprecated: (on) => {
    genForm.deprecated(on);
    draw();
  },
  genParent: (path) => {
    genForm.parent(path);
    draw();
  },
  genFolder: (name) => {
    genForm.folder(name);
    draw();
  },
  genStep: (id) => {
    const before = current(genForm.form).id;
    genForm.go(id);
    draw();
    if (current(genForm.form).id === before) {
      return say(document.getElementById("gen-reason")?.textContent ?? "");
    }
    say("");
    element("gen-step").focus();
  },
  genDryRun: () => void attempt("Dry run", () => genForm.dryRun(state)),
  generate: () => void attempt(
    "Generating",
    async () => {
      const answer = await genForm.generate(state);
      if (!answer) return;
      if ("error" in answer) return say(answer.error, true);
      const note = focusNote(answer.focus);
      say(`Started ${answer.command}`, false, note, !note);
      await readLists();
    },
    (reason2) => `The generator did not start. ${reason2}`
  ),
  setting: (key2, value) => void attempt("Saving the setting", async () => {
    await settings.edit(key2, value);
    syncAccent();
    if (settings.state.errors[key2]) return;
    if (key2 === "runner") rereadRunner();
    state.saved = key2;
    setTimeout(() => {
      state.saved = void 0;
      document.querySelector(".saved")?.remove();
    }, BRIEF_MS);
  }),
  resetSettings: () => void attempt("Resetting the settings", async () => {
    await settings.reset();
    syncAccent();
    rereadRunner();
  }),
  arm: (key2) => {
    clearTimeout(armedTimer);
    state.armed = key2;
    if (key2) {
      armedTimer = setTimeout(() => {
        state.armed = void 0;
        draw();
      }, BRIEF_MS);
    }
    draw();
  },
  disclose: (id, open) => {
    if (open) state.disclosed.add(id);
    else state.disclosed.delete(id);
  },
  showAll: (title) => {
    state.showAll.add(title);
    draw();
  },
  draft: (key2, raw) => settings.draft(key2, raw),
  turnOff: () => void attempt("Turning Nx Runner off", () => connection.enable(false)),
  enable: () => void attempt("Enabling Nx Runner", () => connection.enable()),
  tail: (open) => {
    state.tailOpen = open;
  }
};
var rereadRunner = () => {
  if (isRemote(state.open)) void connection.open();
};
var loadSettings = () => attempt("Reading settings", async () => {
  await settings.open();
  syncAccent();
});
function syncAccent() {
  const { accentColour: name, accentHex: hex } = settings.state.values;
  if (name !== void 0) state.accent = { name: String(name), hex: String(hex) };
}
function keepTab(answer) {
  if (!tabsFor(answer).some(({ id }) => id === state.tab)) state.tab = "tasks";
  else if (state.tab === "settings") void loadSettings();
  else if (isRemote(answer)) return;
  else if (state.tab === "generate") void genForm.load(state);
  else if (state.tab === "graph") void graph.load(answer);
}
function forgetWorkspace() {
  clearFilter();
  arm(false);
  state.started.clear();
  state.showAll.clear();
  state.disclosed.clear();
  clearTimeout(armedTimer);
  state.armed = void 0;
  state.expanded.clear();
  state.lists = { recent: [], favourites: [] };
  runForm.reset();
  genForm.reset();
  graph.reset();
  say("");
}
function clearLost() {
  if (lostMessage) say("");
}
function sayRemote({ state: now, stderrTail }) {
  if (now === "failed") say(stderrTail ?? "", true);
  else say(now === "discovering" ? "Asking the paired server for the project list..." : "");
}
function collapseNamesOnly({ remote }) {
  if (remote?.namesOnly) state.expanded.clear();
}
var connection = createConnection(orca.plugin, {
  opened(answer) {
    const id = workspaceKey(answer.workspace);
    const same = id === workspaceId;
    if (!same) forgetWorkspace();
    const failed = same && isRemote(answer) && state.status?.state === "failed";
    collapseNamesOnly(answer);
    genForm.expire();
    workspaceId = id;
    clearLost();
    forgetDetails();
    graph.reopened(state.open, answer);
    state.open = answer;
    state.accent = answer.accent;
    if (answer.enabled === false) graph.reset();
    state.names = answer.projects;
    state.cached = answer.cached;
    if (!failed) state.status = void 0;
    keepTab(answer);
    draw();
    if (blocked(state) || answer.enabled === false) return;
    void readLists();
    filterLoads = filterLoads.then(readTargets);
    reload();
  },
  projects(names) {
    forgetDetails();
    state.names = names;
    state.cached = false;
    graph.changed();
    if (state.tab === "graph" && !isRemote(state.open)) void graph.load(state.open);
    draw();
    filterLoads = filterLoads.then(readTargets);
    if (!isRemote(state.open)) reload();
  },
  status(status, detail) {
    const remote = isRemote(state.open) && status.state !== "off";
    if (remote) sayRemote(status);
    if (remote && detail) return draw();
    if (status.state === "off") {
      say("");
      state.tab = "tasks";
      graph.reset();
    }
    if (status.state === "failed" && !detail) graph.failed(status.stderrTail);
    state.status = status;
    detailFailed = detail;
    draw();
    if (remote && status.state !== "discovering") void connection.open();
  },
  lost(error) {
    console.error("Nx Runner worker did not answer", error);
    say(`Nx Runner is not answering: ${error.message}`, true);
    lostMessage = true;
  },
  answered: clearLost
});
input.addEventListener("input", () => {
  state.query = input.value.trim();
  state.selected = 0;
  state.matchesShut = false;
  say("");
  draw();
  loadMatches();
});
input.addEventListener("focus", () => {
  state.matchesShut = false;
  const list2 = element("matches");
  list2.hidden = list2.childElementCount === 0;
  input.setAttribute("aria-expanded", String(!list2.hidden));
});
input.addEventListener("blur", () => {
  state.matchesShut = true;
  element("matches").hidden = true;
  input.setAttribute("aria-expanded", "false");
});
element("matches").addEventListener("mousedown", (event) => event.preventDefault());
async function runSelected() {
  const { query } = state;
  if (query) say("Loading targets...");
  await filterLoads;
  if (query !== state.query) return;
  const match = matchesOf(state)[state.selected];
  if (match) await run(match.task);
  else if (query) say("No matching target", true);
}
function clearFilter() {
  input.value = "";
  state.query = "";
  say("");
}
input.addEventListener("keydown", (event) => {
  const key2 = filterKey(event, state.selected, matchesOf(state).length);
  if (!key2) return;
  event.preventDefault();
  state.matchesShut = false;
  state.selected = key2.selected;
  if (key2.clear) clearFilter();
  if (key2.run) void runSelected();
  draw();
});
element("refresh").addEventListener("click", () => actions.refresh());
var closer = element("close-terminals");
var CLOSE_LABEL = "Close Nx Runner terminals";
var disarm;
function arm(on) {
  clearTimeout(disarm);
  closer.classList.toggle("armed", on);
  closer.textContent = on ? "Press again to close them" : CLOSE_LABEL;
  if (on) disarm = setTimeout(() => arm(false), BRIEF_MS);
}
closer.addEventListener("click", () => {
  if (!closer.classList.contains("armed")) return arm(true);
  arm(false);
  void attempt("Closing terminals", async () => {
    const { closed } = await connection.call("nx.closeTerminals", {});
    say(`Closed ${closed} ${closed === 1 ? "terminal" : "terminals"}`, false, "", true);
  });
});
element("content").addEventListener("keydown", (event) => {
  const from = event.target;
  const row2 = from.closest(".row");
  if (!row2 || !event.key.startsWith("Arrow")) return;
  const buttons = [...row2.querySelectorAll("button")];
  const at = buttons.indexOf(from);
  let next;
  if (event.key === "ArrowLeft") next = buttons[at - 1];
  else if (event.key === "ArrowRight") next = buttons[at + 1];
  else {
    const rows = [...element("content").querySelectorAll(".row")];
    const other = rows[rows.indexOf(row2) + (event.key === "ArrowDown" ? 1 : -1)];
    const there = [...other?.querySelectorAll("button") ?? []];
    next = there.find((node) => node.className === from.className) ?? there.at(-1);
  }
  if (!next) return;
  event.preventDefault();
  next.focus();
});
document.addEventListener("keydown", (event) => {
  const typing = event.target.matches("input, select");
  if (event.key !== "/" || typing || input.hidden) return;
  event.preventDefault();
  input.focus();
});
element("tabs").addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const step = event.key === "ArrowRight" ? 1 : -1;
  const tabs = tabsFor(state.open, state.status);
  if (tabs.length === 0) return;
  const at = tabs.findIndex((tab) => tab.id === state.tab);
  actions.tab(tabs[(at + step + tabs.length) % tabs.length]?.id ?? "tasks");
  element(`tab-${state.tab}`).focus();
});
orca.on("workspace.changed", () => void connection.ping());
connection.start();
