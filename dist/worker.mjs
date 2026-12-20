// src/worker/main.ts
import { execFile as execFile4 } from "node:child_process";
import { fileURLToPath } from "node:url";

// src/protocol.ts
var sorted = (names) => [...new Set(names)].sort();
function canonical(request) {
  const { mode, targets, projects, base, head, configuration, parallel } = request;
  const affected = mode === "affected";
  return {
    mode,
    targets: sorted(targets),
    projects: affected || projects === "all" ? "all" : sorted(projects),
    ...affected && base !== void 0 && { base },
    ...affected && head && { head },
    ...configuration !== void 0 && { configuration },
    ...parallel && { parallel },
    skipCache: request.skipCache,
    exclude: sorted(request.exclude)
  };
}
function titleFor(mode, targets) {
  const full = `\u23E9 nx ${mode} ${targets.join(",")}`;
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
var REMOTE_ONLY_LOCAL = "Available for local workspaces only";
var OFF_COMMAND = `${OFF} Open the Nx panel and click Enable Nx Runner here.`;

// src/worker/shell/quote.ts
var BARE = /^[A-Za-z0-9/._:-]+$/;
function quote(value, shell) {
  if (BARE.test(value)) return value;
  if (new RegExp("\\p{Cc}", "u").test(value)) throw new Error("Value has a control character");
  if (shell === "posix") return `'${value.replaceAll("'", "'\\''")}'`;
  if (shell === "powershell") return `'${value.replace(/['‘-‛]/g, "$&$&")}'`;
  if (/["%!]/.test(value)) throw new Error('cmd cannot quote ", % or !');
  return `"${value}"`;
}

// src/worker/command.ts
var NAME = /^[A-Za-z0-9@][A-Za-z0-9@/._:-]*$/;
var OPTION_NAME = /^[A-Za-z][A-Za-z0-9-]*$/;
function resolveShell(setting, platform) {
  if (setting === void 0 || setting === "auto") {
    return platform === "win32" ? "powershell" : "posix";
  }
  if (setting === "powershell" || setting === "posix" || setting === "cmd") return setting;
  throw new Error(`Unknown shell setting: ${String(setting)}`);
}
function checked(value, known) {
  if (typeof value !== "string" || !NAME.test(value) || known?.includes(value) === false) {
    throw new Error("Name not supported");
  }
  return value;
}
function checkedProject(value, known) {
  const name = checked(value, known);
  if (/^(nx-cloud|tag|directory):/.test(name)) throw new Error("Name not supported");
  return name;
}
var PATHLIKE = /\/(\.{0,2})(\/|$)/;
var nameGlob = (name) => `name:${name.replace(/./, "[$&]")}`;
function only(name) {
  if (PATHLIKE.test(name)) throw new Error("Name not supported");
  return nameGlob(name);
}
function buildCommand(task, latest, runner, shell) {
  const within2 = (names) => latest.typed ? void 0 : names;
  const project = checkedProject(task.project, within2(latest.projects));
  const detail = latest.detail?.name === project ? latest.detail : void 0;
  const targets = detail?.targets ?? [];
  const target = checked(task.target, within2(targets.map((t) => t.name)));
  const configurations = targets.find((t) => t.name === target)?.configurations ?? [];
  const configuration = task.configuration === void 0 ? void 0 : checked(task.configuration, within2(configurations));
  const id = [project, target, configuration].filter((part) => part !== void 0).join(":");
  const q = (token2) => quote(token2, shell);
  const args = `run-many -t ${q(target)} -p ${q(latest.exact ? only(project) : project)}${configuration ? ` -c ${q(configuration)}` : ""}`;
  const command = `${runner} ${args}`;
  if (latest.typed && command.length > 7e3) {
    throw new Error("Too many items; narrow the selection");
  }
  return { command, title: `\u26A1 nx ${id}` };
}
var DISCOVERY_SCRIPT = [
  `const fs=require("fs"),cp=require("child_process"),crypto=require("crypto"),zlib=require("zlib");`,
  `const [nonce,project]=process.argv.slice(1),nl=String.fromCharCode(10),mark="<<"+"NXR:"+nonce+":";`,
  `const at=(id)=>require.resolve(id,{paths:[process.cwd()]});`,
  `try{`,
  `if(fs.existsSync("nx.json")===false)throw new Error("No nx.json in the workspace root");`,
  `const bin=at("nx/bin/nx.js");`,
  `const env={...process.env,NX_NO_CLOUD:"true",NX_TUI:"false",NX_DAEMON:"false"};`,
  `const r=cp.spawnSync(process.execPath,[bin,"graph","--file=stdout"],{shell:false,encoding:"utf8",env,timeout:300000,maxBuffer:33554432});`,
  `if(r.error)throw r.error;`,
  `if(r.status===0){}else throw new Error((r.stderr||r.stdout).split(nl).join(" ").trim().slice(-200));`,
  // Only a plain object is slimmed or taken for the nodes; any other value stays as it is.
  `const obj=(o,f)=>o&&typeof o==="object"&&Array.isArray(o)===false?f(o):o;`,
  `let nodes;`,
  `for(let i=r.stdout.indexOf("{"),n=0;i>=0&&n<200&&nodes===undefined;i=r.stdout.indexOf("{",i+1),n++){`,
  `try{obj(JSON.parse(r.stdout.slice(i)).graph.nodes,(v)=>{nodes=v})}catch{}}`,
  `if(nodes===undefined)throw new Error("Nx printed no graph");`,
  `const said=[r.stdout,r.stderr].find((s)=>/Showing partial graph/i.test(s))||"";`,
  `const warning=said.slice(said.search(/Showing partial graph/i)).slice(0,400);`,
  `const slim=(s)=>obj(s,(t)=>({executor:t.executor,command:t.command,options:t.options&&{command:t.options.command},`,
  `configurations:obj(t.configurations,(c)=>Object.fromEntries(Object.keys(c).map((k)=>[k,0]))),defaultConfiguration:t.defaultConfiguration}));`,
  `const data=(d)=>d&&{name:d.name,root:d.root,projectType:d.projectType,tags:d.tags,`,
  `targets:obj(d.targets,(o)=>Object.fromEntries(Object.entries(o).map(([k,t])=>[k,slim(t)])))};`,
  `const rows=Object.entries(nodes).filter(([k])=>project===undefined||k===project);`,
  `if(project&&rows.length===0)throw new Error("Project not found");`,
  `const found=[["pnpm",["pnpm-lock.yaml"]],["yarn",["yarn.lock"]],["bun",["bun.lock","bun.lockb"]],["npm",["package-lock.json"]]]`,
  `.filter(([,files])=>files.some((f)=>fs.existsSync(f)));`,
  `let read;try{read=require(at("nx/src/utils/fileutils")).readJsonFile}catch{read=(f)=>JSON.parse(fs.readFileSync(f,"utf8"))}`,
  `const nx=read("nx.json");`,
  `const pack=(namesOnly)=>zlib.gzipSync(JSON.stringify({pm:found.length?found[0][0]:"npm",lockfiles:found.length,`,
  `defaultBase:nx.defaultBase||(nx.affected&&nx.affected.defaultBase)||"main",platform:process.platform,shell:process.env.SHELL||"",`,
  `namesOnly,warning,graph:{nodes:Object.fromEntries(rows.map(([k,v])=>[k,{data:namesOnly?{}:data(v&&v.data)}]))}})).toString("base64");`,
  `let text=pack(false);`,
  `if(text.length>24576&&project===undefined)text=pack(true);`,
  `if(text.length>24576)throw new Error("The answer is too large for the terminal");`,
  `const hash=crypto.createHash("sha256").update(text).digest("hex").slice(0,16);`,
  `const lines=text.match(/.{1,64}/g).map((l,i)=>String(i+1).padStart(4,"0")+":"+l);`,
  `process.stdout.write([mark+"BEGIN:"+text.length+":"+hash+">>",...lines,mark+"END>>",""].join(nl));`,
  `}catch(e){process.stdout.write(mark+"ERR>>"+nl+String(e.message).split(nl).join(" ").slice(0,200)+nl)}`
].join("");
function buildDiscovery(nonce, project, known = []) {
  if (!/^[0-9a-f]{16}$/.test(nonce)) throw new Error("Nonce not supported");
  const one = project === void 0 ? "" : ` ${quote(checkedProject(project, known), "posix")}`;
  return `node -e ${quote(DISCOVERY_SCRIPT, "posix")} ${nonce}${one}`;
}
function checkedRef(value) {
  if (typeof value !== "string" || !isRef(value)) {
    throw new Error("Name not allowed");
  }
  return value;
}
function checkedList(values, check) {
  return [...new Set(values.map(check))].sort();
}
function excludeList(names, projects) {
  const odd = projects.find((p) => PATHLIKE.test(p));
  if (odd !== void 0) throw new Error(`Cannot exclude while a project is named ${odd}`);
  return names.map(nameGlob).join(",");
}
function oneTask(project, targets, configuration) {
  const chosen = (project?.targets ?? []).filter((t) => targets.includes(t.name));
  const ids = chosen.map((t) => {
    const used = configuration !== void 0 && t.configurations.includes(configuration) ? configuration : t.defaultConfiguration;
    return used === void 0 ? t.name : `${t.name}:${used}`;
  });
  return new Set(ids).size < ids.length;
}
function buildMany(mode, request, latest, selected, flags, runner, shell) {
  const found = selected.flatMap((name) => latest.details[name]?.targets ?? []);
  const within2 = (names2) => latest.typed ? void 0 : names2;
  const names = found.map((t) => t.name);
  const targets = checkedList(request.targets, (t) => checked(t, within2(names)));
  if (targets.length === 0) throw new Error("Name not supported");
  const exclude = checkedList(request.exclude, (p) => checkedProject(p, within2(latest.projects)));
  const q = (token2) => quote(token2, shell);
  const args = [mode, "-t", q(targets.join(",")), ...flags];
  if (request.configuration !== void 0) {
    const known = found.filter((t) => targets.includes(t.name)).flatMap((t) => t.configurations);
    args.push("-c", q(checked(request.configuration, within2(known))));
  }
  const kept = selected.filter((name) => !exclude.includes(name));
  if (kept.some((name) => oneTask(latest.details[name], targets, request.configuration))) {
    throw new Error("Two targets give one Nx task; narrow the selection");
  }
  const { parallel } = request;
  if (parallel !== void 0 && parallel !== "") {
    if (!/^\d+$/.test(parallel) || Number(parallel) < 1 || Number(parallel) > 64) {
      throw new Error("Runs at once must be a number from 1 to 64");
    }
    args.push(`--parallel=${parallel}`);
  }
  if (request.skipCache) args.push("--skip-nx-cache");
  if (exclude.length > 0) {
    args.push("--exclude", q(excludeList(exclude, [...latest.projects, ...exclude])));
  }
  const command = `${runner} ${args.join(" ")}`;
  if (command.length > 7e3) throw new Error("Too many items; narrow the selection");
  return { command, title: titleFor(mode, targets) };
}
function buildRunMany(request, latest, runner, shell) {
  const projects = request.projects === "all" ? latest.projects : checkedList(
    request.projects,
    (p) => checkedProject(p, latest.typed ? void 0 : latest.projects)
  );
  const all = request.projects === "all" || !latest.typed && latest.projects.every((p) => projects.includes(p));
  if (projects.length === 0 && !(latest.typed && all)) throw new Error("Name not supported");
  const selectors = latest.exact ? projects.map(only) : projects;
  const flags = all ? [] : ["-p", quote(selectors.join(","), shell)];
  return buildMany("run-many", request, latest, projects, flags, runner, shell);
}
function buildAffected(request, latest, runner, shell) {
  const flags = ["--base", quote(checkedRef(request.base), shell)];
  if (request.head !== void 0 && request.head !== "") {
    flags.push("--head", quote(checkedRef(request.head), shell));
  }
  return buildMany("affected", request, latest, latest.projects, flags, runner, shell);
}
function checkedText(value, shell) {
  const shellRefuses = shell === "powershell" && typeof value === "string" && /[&|<>()]/.test(value);
  if (typeof value !== "string" || refusedText(value) || shellRefuses) {
    throw new Error("Character not supported");
  }
  return value;
}
var blank = (value) => value === void 0 || typeof value === "string" && /^ *$/.test(value);
function canonicalGen(request) {
  const entries = Object.keys(request.options).sort().map((key) => [key, request.options[key]]).filter(([, value]) => !blank(value)).map(([key, value]) => [key, typeof value === "number" ? String(value) : value]);
  return { generator: request.generator, options: Object.fromEntries(entries) };
}
function booleanPair(f, given) {
  if (given === void 0) {
    if (f.required) throw new Error("Required option missing");
    return void 0;
  }
  if (typeof given !== "boolean") throw new Error("Option not supported");
  if (given) return { flag: `--${f.name}` };
  return f.default === void 0 ? void 0 : { flag: `--no-${f.name}` };
}
function pairOf(f, given, latest, shell) {
  if (f.kind === "boolean") return booleanPair(f, given);
  if (!blank(given)) return { flag: `--${f.name}`, value: genValue(f, given, latest, shell) };
  if (f.required) throw new Error("Required option missing");
  return void 0;
}
function genPairs(request, latest, shell) {
  const id = checked(request.generator, latest.generators);
  for (const name of Object.keys(request.options)) {
    if (!OPTION_NAME.test(name) || !latest.fields.some((f) => f.name === name)) {
      throw new Error("Option not supported");
    }
  }
  const pairs = latest.fields.flatMap((f) => {
    const given = Object.hasOwn(request.options, f.name) ? request.options[f.name] : void 0;
    return pairOf(f, given, latest, shell) ?? [];
  });
  return { id, pairs };
}
function genValue(f, given, latest, shell) {
  if (f.kind === "text") return checkedText(given, shell);
  if (f.kind === "enum") return checked(given, f.values ?? []);
  if (f.kind === "project") return checkedProject(given, latest.projects);
  const digits = typeof given === "number" ? String(given) : given;
  if (typeof digits !== "string" || !/^\d+$/.test(digits)) throw new Error("Whole numbers only");
  return digits;
}
function genArgs(request, latest, shell) {
  const { id, pairs } = genPairs(request, latest, shell);
  return ["g", id, ...pairs.map((p) => p.value === void 0 ? p.flag : `${p.flag}=${p.value}`)];
}
function token(pair, shell) {
  return pair.value === void 0 ? pair.flag : `${pair.flag}=${quote(pair.value, shell)}`;
}
function buildGenerate(request, latest, runner, shell) {
  const { id, pairs } = genPairs(request, latest, shell);
  const command = [runner, "g", id, ...pairs.map((p) => token(p, shell)), "--no-interactive"].join(
    " "
  );
  if (command.length > 7e3) throw new Error("Too many items; narrow the selection");
  return { command, title: genTitle(id) };
}

// src/worker/remote.ts
import { randomBytes } from "node:crypto";
import { win32 } from "node:path";

// src/worker/nx/frame.ts
import { createHash } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
import { gunzipSync } from "node:zlib";

// src/worker/nx/parse.ts
function findJson(stdout, accept) {
  let tries = 0;
  for (const match of stdout.matchAll(/[[{]/g)) {
    if (++tries > 200) break;
    try {
      const value = JSON.parse(stdout.slice(match.index));
      if (accept(value)) return value;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  throw new Error(`Nx printed no usable JSON: ${stdout.slice(0, 200)}`);
}
var isNames = (value) => Array.isArray(value) && value.every((name) => typeof name === "string");
function parseProjects(stdout) {
  return findJson(stdout, isNames);
}
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isTarget = (value) => isObject(value) && isObject(value.configurations ?? {});
var isProject = (value) => {
  const project = value;
  return typeof project?.name === "string" && typeof project.root === "string" && Object.values(project.targets ?? {}).every(isTarget);
};
function toProject(raw) {
  return {
    name: raw.name,
    root: raw.root,
    projectType: raw.projectType ?? null,
    tags: raw.tags ?? [],
    targets: Object.entries(raw.targets ?? {}).map(([name, target]) => {
      const command = target.command ?? target.options?.command;
      return {
        name,
        ...target.executor !== void 0 && { executor: target.executor },
        ...typeof command === "string" && { command },
        configurations: Object.keys(target.configurations ?? {}),
        ...target.defaultConfiguration !== void 0 && {
          defaultConfiguration: target.defaultConfiguration
        }
      };
    })
  };
}
var parseProject = (stdout) => toProject(findJson(stdout, isProject));
var NotAGraph = class extends Error {
};
var isGraph = (value) => {
  const nodes = value?.graph?.nodes;
  return typeof nodes === "object" && nodes !== null && !Array.isArray(nodes);
};
function toEdges(names, dependencies) {
  if (!isObject(dependencies)) return null;
  const index = new Map(names.map((name, i) => [name, i]));
  const seen = /* @__PURE__ */ new Set();
  const edges = [];
  for (const [source, entries] of Object.entries(dependencies)) {
    const from = index.get(source);
    if (from === void 0 || !Array.isArray(entries)) continue;
    for (const entry of entries) {
      const to = index.get(entry?.target);
      if (to === void 0 || seen.has(from * names.length + to)) continue;
      seen.add(from * names.length + to);
      edges.push(from, to);
    }
  }
  return edges;
}
function parseGraph(stdout) {
  let graph;
  try {
    graph = findJson(stdout, isGraph);
  } catch {
    throw new NotAGraph(`Nx printed no graph nodes: ${stdout.slice(0, 200)}`);
  }
  const entries = Object.entries(graph.graph.nodes);
  const details = /* @__PURE__ */ Object.create(null);
  for (const [key, node] of entries) {
    const data = node?.data;
    const covered = data?.name === key && typeof data.root === "string" && isObject(data.targets) && Object.values(data.targets).every(isTarget);
    if (covered) details[key] = toProject(data);
  }
  const names = entries.map(([key]) => key);
  return { names, details, edges: toEdges(names, graph.graph.dependencies) };
}
function isUnknownGraph(output) {
  return /Cannot find project 'graph'|unknown command:?\s+['"]?graph\b/i.test(output);
}
function isUnknownCommand(output) {
  return /Cannot find project 'projects'|unknown command/i.test(output);
}

// src/worker/nx/frame.ts
var MAX_PAYLOAD = 32 * 1024 * 1024;
var isText = (value) => typeof value === "string";
function readPayload(json) {
  const value = JSON.parse(json);
  if (!["pnpm", "yarn", "bun", "npm"].includes(value?.pm) || typeof value?.lockfiles !== "number" || typeof value.namesOnly !== "boolean" || ![value.defaultBase, value.platform, value.shell, value.warning].every(isText)) {
    throw new Error("The discovery answer has an unexpected shape");
  }
  const { names, details } = parseGraph(json);
  const all = Object.values(details).flatMap(
    ({ targets }) => targets.flatMap((target) => [target.name, ...target.configurations])
  );
  if (!value.namesOnly && Object.keys(details).length !== names.length) {
    throw new Error("The discovery answer has an unexpected shape");
  }
  if (![...names, ...all].every((name) => NAME.test(name))) throw new Error("Name not supported");
  const { pm, lockfiles, defaultBase: defaultBase2, platform, shell, namesOnly, warning } = value;
  return { pm, lockfiles, defaultBase: defaultBase2, platform, shell, namesOnly, warning, names, details };
}
function throwRemote(after) {
  const [, line, next] = after.split("\n");
  const text3 = line?.replace(new RegExp("\\p{Cc}", "gu"), "").trim();
  if (text3 === void 0 || !text3 && next === void 0) return;
  throw new Error(text3.slice(0, 200) || "The remote host gave no error message");
}
function decodeFrame(output, nonce) {
  if (!/^[0-9a-f]{16}$/.test(nonce)) throw new Error("Nonce not supported");
  const text3 = stripVTControlCharacters(output);
  const mark = `<<NXR:${nonce}:`;
  const failed = text3.indexOf(`${mark}ERR>>`);
  if (failed >= 0) return throwRemote(text3.slice(failed + mark.length + "ERR>>".length));
  const begin = new RegExp(`${mark}BEGIN:(\\d+):([0-9a-f]{16})>>`).exec(text3);
  if (!begin) return;
  const from = begin.index + begin[0].length;
  const end = text3.indexOf(`${mark}END>>`, from);
  if (end < 0) return;
  let base64 = "";
  let count = 0;
  for (const line of text3.slice(from, end).split("\n")) {
    const numbered = /^(\d+):([A-Za-z0-9+/=]{1,64})$/.exec(line.trim());
    if (!numbered) continue;
    if (Number(numbered[1]) !== ++count) throw new Error("Discovery lines are out of order");
    base64 += numbered[2];
  }
  if (base64.length !== Number(begin[1])) throw new Error("Discovery answer has the wrong length");
  const hash2 = createHash("sha256").update(base64).digest("hex").slice(0, 16);
  if (hash2 !== begin[2]) throw new Error("Discovery answer has the wrong hash");
  const json = gunzipSync(Buffer.from(base64, "base64"), { maxOutputLength: MAX_PAYLOAD });
  return readPayload(json.toString("utf8"));
}

// src/worker/orca-cli.ts
import { execFile as execFile2 } from "node:child_process";
import { dirname, join as join2 } from "node:path";

// src/worker/nx/exec.ts
import { execFileSync, spawn } from "node:child_process";

// src/worker/nx/locate.ts
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
var resolved = /* @__PURE__ */ new Map();
var runnable = (file) => {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};
var anchored = (dir) => isAbsolute(dir) && (process.platform !== "win32" || /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(dir));
function onPath(name, pathVar) {
  const kept = pathVar === void 0 ? resolved.get(name) : void 0;
  if (kept) return kept;
  const extensions = process.platform === "win32" ? [".exe"] : [""];
  for (const entry of (pathVar ?? process.env.PATH ?? "").split(delimiter)) {
    const dir = entry.replace(/^"(.*)"$/, "$1");
    if (!anchored(dir)) continue;
    for (const extension of extensions) {
      const file = join(dir, name + extension);
      if (!runnable(file)) continue;
      if (pathVar === void 0) resolved.set(name, file);
      return file;
    }
  }
  throw new Error(`${name} was not found on PATH`);
}
function locateNx(root) {
  if (!existsSync(join(root, "nx.json"))) throw new Error(NO_NX_JSON);
  try {
    return createRequire(join(root, "package.json")).resolve("nx/bin/nx.js");
  } catch (cause) {
    if (cause.code !== "MODULE_NOT_FOUND") throw cause;
    throw new Error(NOT_INSTALLED, {
      cause
    });
  }
}
async function untrackedNx(root, signal) {
  try {
    const args = ["status", "--porcelain", "--untracked-files=all", "--", ".nx"];
    const { stdout } = await promisify(execFile)(onPath("git"), args, {
      cwd: root,
      timeout: 1e4,
      windowsHide: true,
      signal
    });
    return stdout.split("\n").some((line) => line.startsWith("?? "));
  } catch (error) {
    if (/not a git repository/i.test(error.stderr ?? "")) return false;
    throw error;
  }
}
async function branches(root, signal) {
  try {
    const format = "--format=%(if)%(symref)%(then)%(else)%(refname:short)%(end)";
    const args = ["for-each-ref", format, "refs/heads", "refs/remotes"];
    const { stdout } = await promisify(execFile)(onPath("git"), args, {
      cwd: root,
      timeout: 1e4,
      windowsHide: true,
      signal
    });
    return stdout.split("\n").filter(Boolean);
  } catch (error) {
    if (/not a git repository/i.test(error.stderr ?? "")) return [];
    throw error;
  }
}
async function projectKey(path) {
  if (!existsSync(path)) return path;
  try {
    const { stdout } = await promisify(execFile)(onPath("git"), ["rev-parse", "--git-common-dir"], {
      cwd: path,
      timeout: 1e4,
      windowsHide: true
    });
    return realpathSync.native(resolve(path, stdout.trim()));
  } catch (error) {
    if (/not a git repository/i.test(error.stderr ?? "")) return path;
    throw error;
  }
}
var nodeVersion = async (file, env) => {
  const options = { env, timeout: 1e4, windowsHide: true };
  return (await promisify(execFile)(file, ["-p", "process.versions.node"], options)).stdout;
};
async function findNode(execPath = process.execPath, probe = nodeVersion, which = onPath) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  const failures = [];
  for (const candidate of [execPath, "node"]) {
    try {
      const path = candidate === "node" ? which("node") : candidate;
      const version = (await probe(path, env)).trim();
      if (/^\d+\.\d+\.\d+/.test(version)) return { path, version };
      failures.push(`${path} printed ${version.slice(0, 100)}`);
    } catch (error) {
      failures.push(error);
    }
  }
  throw new Error("Node.js was not found on PATH", {
    cause: new AggregateError(failures, "No Node binary answered")
  });
}

// src/worker/nx/exec.ts
var NxError = class extends Error {
  constructor(reason, message2, tail2 = "") {
    super(message2);
    this.reason = reason;
    this.tail = tail2;
  }
  reason;
  tail;
};
function tail(output, bytes = 4096) {
  let start2 = Math.max(0, output.length - bytes);
  while (start2 > 0 && ((output[start2] ?? 0) & 192) === 128) start2++;
  return output.subarray(start2).toString("utf8");
}
function descendants(ps, pid) {
  const rows = ps.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const tree = [pid];
  for (const parent of tree) {
    for (const [child, ppid] of rows) if (child && ppid === parent) tree.push(child);
  }
  return tree.slice(1);
}
function killTree(child) {
  const { pid } = child;
  if (pid === void 0) return;
  if (process.platform === "win32") {
    execFileSync(onPath("taskkill"), ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  const ps = execFileSync(onPath("ps"), ["-A", "-o", "pid=,ppid="], { encoding: "utf8" });
  for (const id of [...descendants(ps, pid), pid]) {
    try {
      process.kill(id, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
}
function runNx(options) {
  const { node, nxBin, args, cwd, timeoutMs, watchdog, signal } = options;
  const maxBytes = options.maxBytes ?? 32 * 1024 * 1024;
  const env = {
    ...process.env,
    NX_DAEMON: "false",
    NX_NO_CLOUD: "true",
    NX_TUI: "false",
    FORCE_COLOR: "0",
    NO_COLOR: "1",
    ...options.env,
    // After the caller's variables: the runtime and the watchdog must not be overridden.
    ELECTRON_RUN_AS_NODE: "1",
    NX_RUNNER_WATCH_PID: String(process.pid),
    // Later than the timer below, which must find the child alive to kill its descendants.
    NX_RUNNER_DEADLINE: String(Date.now() + timeoutMs + 5e3)
  };
  return new Promise((resolve2, reject) => {
    if (signal?.aborted) {
      reject(new NxError("aborted", "Nx was stopped before it started"));
      return;
    }
    let stopped;
    const child = spawn(node, ["--require", watchdog, nxBin, ...args], {
      cwd,
      env,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // POSIX: its own process group, so one signal reaches every descendant.
      detached: process.platform !== "win32"
    });
    const out = [];
    const err = [];
    let failure;
    child.once("error", (error) => {
      failure = error;
    });
    child.once("close", (code, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      const stdout = Buffer.concat(out);
      const stderr = Buffer.concat(err);
      const output = tail(stderr.length > 0 ? stderr : stdout);
      if (stopped) {
        reject(new NxError(stopped.reason, stopped.message, output));
      } else if (failure) {
        reject(new NxError("spawn", failure.message, output));
      } else if (code !== 0) {
        reject(new NxError("exit", `Nx exited with ${exitSignal ?? `code ${code}`}`, output));
      } else {
        options.onStderr?.(tail(stderr));
        resolve2(stdout.toString("utf8"));
      }
    });
    child.once("exit", () => {
      if (process.platform === "win32" || child.pid === void 0) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    });
    const stop = (reason, message2) => {
      if (stopped) return;
      stopped = new NxError(reason, message2);
      try {
        killTree(child);
      } catch (error) {
        stopped = new NxError(reason, `${message2}; process tree kill failed: ${String(error)}`);
        child.kill("SIGKILL");
      }
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    const abort = () => stop("aborted", "Nx was stopped");
    signal?.addEventListener("abort", abort);
    const timer = setTimeout(
      () => stop("timeout", `Nx ran longer than ${timeoutMs} ms`),
      timeoutMs
    );
    for (const [stream, chunks] of [
      [child.stdout, out],
      [child.stderr, err]
    ]) {
      let bytes = 0;
      stream.on("data", (chunk) => {
        chunks.push(chunk);
        bytes += chunk.length;
        if (bytes > maxBytes) stop("overflow", `Nx printed more than ${maxBytes} bytes`);
      });
    }
  });
}

// src/worker/orca-cli.ts
function orcaCli() {
  const resources = process.resourcesPath ?? process.env.ORCA_APP_RESOURCES_PATH ?? join2(dirname(process.execPath), "resources");
  return join2(resources, "bin", process.platform === "win32" ? "orca.exe" : "orca");
}
var VERBS = {
  "environment list": { timeout: 15e3, flags: { "--json": "json" } },
  "worktree list": {
    timeout: 15e3,
    flags: { "--environment": "value", "--limit": "1000", "--json": "json" }
  },
  "terminal create": {
    timeout: 3e4,
    flags: {
      "--environment": "value",
      "--worktree": "id",
      "--title": "value",
      "--command": "value",
      "--json": "json"
    }
  },
  "terminal list": {
    timeout: 15e3,
    flags: { "--environment": "value", "--worktree": "id", "--limit": "1000", "--json": "json" }
  },
  "terminal read": {
    timeout: 1e4,
    flags: {
      "--environment": "value",
      "--terminal": "value",
      "--limit": "2000",
      "--json": "json",
      "--cursor": "value?"
    }
  },
  "terminal close": {
    timeout: 15e3,
    flags: { "--environment": "value", "--terminal": "value", "--json": "json" }
  },
  // A remote rename sends --json and settles on the answer; the local one settles on exit.
  // --environment is absent only for a local id.
  "terminal rename": {
    timeout: 1e4,
    flags: {
      "--environment": "value?",
      "--terminal": "value",
      "--title": "value",
      "--json": "json?"
    }
  }
};
var MAX_STDOUT = 32 * 1024 * 1024;
var fits = (rule, value) => {
  if (value === void 0 || value.startsWith("-")) return false;
  if (rule === "id") return value.startsWith("id:") && !value.startsWith("id:-") && value !== "id:";
  return rule.startsWith("value") || rule === value;
};
function readFlags(rules, args) {
  const values = /* @__PURE__ */ new Map();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const rule = Object.hasOwn(rules, flag) && !values.has(flag) ? rules[flag] : void 0;
    if (rule?.startsWith("json")) values.set(flag, "");
    else if (rule !== void 0 && fits(rule, args[i + 1])) values.set(flag, args[++i]);
    else return void 0;
  }
  return values;
}
function parse(args) {
  const spec = VERBS[`${args[0]} ${args[1]}`];
  const values = spec && readFlags(spec.flags, args.slice(2));
  if (!spec || !values) return void 0;
  const missing = Object.entries(spec.flags).some(([f, r]) => !r.endsWith("?") && !values.has(f));
  return missing ? void 0 : { timeout: spec.timeout, values };
}
function asAnswer(json) {
  try {
    const value = JSON.parse(json);
    return typeof value.ok === "boolean" ? value : void 0;
  } catch {
    return void 0;
  }
}
function answerReader() {
  const token2 = /\\[\s\S]|["{}]/g;
  let text3 = "";
  let at = 0;
  let start2 = 0;
  let depth = 0;
  let quoted = false;
  const closes = (brace, index) => {
    if (brace === "}") return depth > 0 && --depth === 0;
    if (depth++ === 0) start2 = index;
    return false;
  };
  return (chunk) => {
    text3 += chunk;
    const from = at;
    for (const match of text3.slice(from).matchAll(token2)) {
      const [c] = match;
      at = from + match.index + c.length;
      if (c === '"') quoted = depth > 0 && !quoted;
      else if (!quoted && c.length === 1 && closes(c, at - 1)) {
        const answer = asAnswer(text3.slice(start2, at));
        if (answer) return answer;
      }
    }
    return void 0;
  };
}
function startCli(args, run, done) {
  const parsed = parse(args);
  if (!parsed) throw new Error(`orca ${args[0]} ${args[1]}: these arguments are not allowed`);
  let child;
  let exited = false;
  const timer = setTimeout(() => !exited && endTree(child, console.error), parsed.timeout);
  timer.unref?.();
  const options = { timeout: parsed.timeout, windowsHide: true };
  child = run(orcaCli(), args, options, (...answer) => {
    exited = true;
    clearTimeout(timer);
    done(...answer);
  });
}
function endTree(child, log) {
  if (process.platform !== "win32" || !child) return;
  const { exitCode, signalCode } = child;
  if ((exitCode ?? signalCode ?? null) !== null) return;
  try {
    killTree(child);
  } catch (error) {
    log(`orca: could not end the process tree: ${error.status}`);
  }
}
var coded = (message2, code) => Object.assign(new Error(message2), { code });
function createCli(log, run = execFile2) {
  return (args, server) => {
    const verb = args.slice(0, 2).join(" ");
    const parsed = parse(args);
    const about = [
      server && `server ${server}`,
      parsed?.values.has("--terminal") && `terminal ${parsed.values.get("--terminal")}`
    ].filter(Boolean);
    const entry = `orca ${verb}${about.length > 0 ? ` (${about.join(", ")})` : ""}`;
    if (!parsed) {
      log(`${entry}: refused`);
      return Promise.reject(new Error(`orca ${verb}: these arguments are not allowed`));
    }
    const file = orcaCli();
    const clean = (text3) => text3.replaceAll(file, "<orca>").replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>").trim().slice(0, 300);
    return new Promise((resolve2, reject) => {
      log(`${entry}: started`);
      let child;
      let settled = false;
      let exited = false;
      let stderr = "";
      let bytes = 0;
      const settle = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!exited) endTree(child, log);
        child?.kill?.();
        if (error) {
          log(`${entry}: failed: ${error.code ?? "no answer"}`);
          reject(error);
        } else {
          log(`${entry}: done`);
          resolve2(result);
        }
      };
      const broken = (why, code) => {
        const detail = clean(stderr);
        settle(coded(`orca ${verb} failed (${why})${detail && `: ${detail}`}`, code));
      };
      const answered = ({ ok, result, error }) => {
        if (!ok) {
          const said = error?.message ?? "Orca CLI error";
          settle(coded(clean(error?.code ? `${error.code}: ${said}` : said), error?.code));
        } else if (result?.truncated === true) {
          settle(coded(`orca ${verb}: the list is cut off`, "truncated"));
        } else settle(void 0, result);
      };
      const timer = setTimeout(() => broken("timeout", "timeout"), parsed.timeout);
      const read = answerReader();
      const json = parsed.values.has("--json");
      try {
        child = run(
          file,
          args,
          // Above the cap, so that this module's count fails the call, not Node.
          { timeout: parsed.timeout, windowsHide: true, maxBuffer: 2 * MAX_STDOUT },
          (error) => {
            exited = true;
            const { code, signal } = error ?? {};
            if (!error && !json) settle(void 0);
            else if (signal) broken(`signal ${signal}`, signal);
            else broken(`exit ${code ?? 0}`, code);
          }
        );
        const streams = child;
        streams.stderr?.on("data", (chunk) => {
          if (stderr.length < 4096) stderr += String(chunk);
        });
        streams.stdout?.on("data", (chunk) => {
          if (settled || !json) return;
          const text3 = String(chunk);
          const answer = read(text3);
          if (answer) return answered(answer);
          bytes += Buffer.byteLength(text3);
          if (bytes > MAX_STDOUT) broken("more than 32 MiB of output", "too_large");
        });
      } catch (error) {
        const { code, message: message2 } = error;
        stderr = message2;
        broken(code ?? "did not start", code);
      }
    });
  };
}

// src/worker/session.ts
import { randomUUID } from "node:crypto";

// src/worker/store.ts
import { createHash as createHash2 } from "node:crypto";
var VALUE_LIMIT = 256 * 1024;
var CACHES_KEPT = 10;
var ListTooLarge = class extends Error {
  constructor() {
    super("Project list is larger than 256 KiB");
  }
};
function serial() {
  let previous = Promise.resolve();
  return (job) => {
    const result = previous.then(job);
    previous = result.catch(() => void 0);
    return result;
  };
}
var sameTask = (a, b) => a.project === b.project && a.target === b.target && a.configuration === b.configuration;
var isTask = (value) => {
  const task = value;
  return typeof task?.project === "string" && typeof task.target === "string" && (task.configuration === void 0 || typeof task.configuration === "string");
};
var isNames2 = (value) => Array.isArray(value) && value.every((name) => typeof name === "string");
var isMultiRequest = (value) => {
  const request = value;
  return (request?.mode === "run-many" || request?.mode === "affected") && isNames2(request.targets) && (request.projects === "all" || isNames2(request.projects)) && [request.base, request.head, request.configuration, request.parallel].every(
    (text3) => text3 === void 0 || typeof text3 === "string"
  ) && typeof request.skipCache === "boolean" && isNames2(request.exclude);
};
var recordKey = (request) => createHash2("sha256").update(JSON.stringify(canonical(request))).digest("hex");
var isGenRequest = (value) => {
  const request = value;
  const options = request?.options;
  return typeof request?.generator === "string" && typeof options === "object" && options !== null && !Array.isArray(options) && Object.values(options).every((v) => ["string", "number", "boolean"].includes(typeof v));
};
var genKey = (request) => createHash2("sha256").update(JSON.stringify(canonicalGen(request))).digest("hex");
var dryRunKey = (request, command) => createHash2("sha256").update(JSON.stringify([canonicalGen(request), command])).digest("hex");
var isGen = (value) => {
  const gen = value;
  return typeof gen?.path === "string" && Array.isArray(gen.recent) && gen.recent.every((e) => isGenRequest(e) && typeof e.at === "number") && Array.isArray(gen.favourites) && gen.favourites.every(isGenRequest);
};
var sameRequest = (a, b) => recordKey(a) === recordKey(b);
var isEntry = (value) => isMultiRequest(value) && typeof value.at === "number";
var isMany = (value) => {
  const many = value;
  return typeof many?.path === "string" && Array.isArray(many.recent) && many.recent.every(isEntry) && Array.isArray(many.favourites) && many.favourites.every(isMultiRequest) && (many.last === null || isEntry(many.last));
};
var isProject2 = (value) => {
  const project = value;
  return typeof project?.name === "string" && typeof project.root === "string" && isNames2(project.tags) && Array.isArray(project.targets) && project.targets.every((t) => typeof t?.name === "string" && isNames2(t.configurations));
};
var isCache = (value) => {
  const cache = value;
  return typeof cache?.path === "string" && typeof cache.at === "number" && isNames2(cache.projects) && isNames2(cache.order) && typeof cache.details === "object" && cache.details !== null && Object.values(cache.details).every(isProject2);
};
var isLists = (value) => {
  const lists = value;
  return typeof lists?.path === "string" && Array.isArray(lists.recent) && lists.recent.every((entry) => isTask(entry) && typeof entry.at === "number") && Array.isArray(lists.favourites) && lists.favourites.every(isTask) && (lists.last === null || isTask(lists.last));
};
var hash = (path) => createHash2("sha256").update(path).digest("hex").slice(0, 16);
var scopeOf = (workspace) => workspace.hostId?.startsWith("runtime:") ? `${workspace.hostId}:${workspace.path}` : workspace.path;
var enabledKey = (path) => `enabled.${hash(path)}`;
var size = (value) => Buffer.byteLength(JSON.stringify(value));
function createStore(host, keyOf = async (path) => path) {
  const queue = serial();
  async function readCache(path) {
    const value = await host.read(`cache.${hash(path)}`);
    if (value === null || value === void 0) return void 0;
    if (isCache(value) && value.path === path) return value;
    host.log("store: ignoring a stored project list with an unexpected shape");
    return void 0;
  }
  const live = /* @__PURE__ */ new Map();
  const writes = /* @__PURE__ */ new Map();
  const pending = /* @__PURE__ */ new Set();
  const keys = /* @__PURE__ */ new Map();
  async function projectOf(path) {
    const found = keys.get(path);
    if (found !== void 0) return found;
    try {
      const key = await keyOf(path);
      keys.set(path, key);
      return key;
    } catch (error) {
      host.log(`store: ${path} counts as its own project: ${error.message}`);
      return path;
    }
  }
  const liveKey = (path) => keys.get(path) ?? path;
  const isOn = (path) => live.get(liveKey(path)) === true;
  const sharing = (path) => [
    path,
    ...[...keys.keys()].filter((other) => other !== path && liveKey(other) === liveKey(path))
  ];
  async function readEnabled(path) {
    const key = await projectOf(path);
    const current = () => ({ on: live.get(key) === true });
    if (pending.has(key)) return current();
    const at = writes.get(key) ?? 0;
    const stale = () => (writes.get(key) ?? 0) !== at || pending.has(key);
    let answer = await readStored(key);
    if (!answer && key !== path && (await readStored(path))?.on && !stale()) {
      await setEnabled(path, true);
      return current();
    }
    answer ??= { on: false };
    if (stale()) return current();
    live.set(key, answer.on);
    return answer;
  }
  async function readStored(path) {
    const value = await host.read(enabledKey(path));
    if (value === null || value === void 0) return void 0;
    if (value.path === path && typeof value.on === "boolean") return { on: value.on };
    host.log("store: the stored on/off choice has an unexpected shape; counting it as off");
    return {
      on: false,
      problem: "The stored on/off choice is not readable; click Enable to replace it"
    };
  }
  function writeSwitch(key, on) {
    const mine = (writes.get(key) ?? 0) + 1;
    writes.set(key, mine);
    pending.add(key);
    if (!on) live.set(key, false);
    const latest2 = () => writes.get(key) === mine;
    return queue(() => host.write(enabledKey(key), { path: key, on })).then(
      () => {
        if (!latest2()) return;
        pending.delete(key);
        live.set(key, on);
        writes.set(key, mine + 1);
      },
      (error) => {
        if (latest2()) {
          pending.delete(key);
          writes.set(key, mine + 1);
          live.delete(key);
        }
        throw error;
      }
    );
  }
  const setEnabled = (path, on) => {
    const key = keys.get(path);
    if (key !== void 0) return writeSwitch(key, on);
    return projectOf(path).then((found) => writeSwitch(found, on));
  };
  const saveProjects = (path, projects, details = []) => queue(async () => {
    if (!(await readEnabled(path)).on) return false;
    const cache = { path, at: Date.now(), projects, details: {}, order: [] };
    if (size(cache) > VALUE_LIMIT) throw new ListTooLarge();
    const withNewest = (count) => {
      const kept = details.slice(details.length - count);
      return {
        ...cache,
        details: Object.fromEntries(kept.map((project) => [project.name, project])),
        order: kept.map((project) => project.name)
      };
    };
    let low = 0;
    let high = details.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (size(withNewest(middle)) <= VALUE_LIMIT) low = middle;
      else high = middle - 1;
    }
    Object.assign(cache, withNewest(low));
    const h = hash(path);
    await host.write(`cache.${h}`, cache);
    const stored = await host.read("cache-index");
    const index = [h, ...isNames2(stored) ? stored.filter((other) => other !== h) : []];
    for (const old of index.slice(CACHES_KEPT)) await host.remove(`cache.${old}`);
    await host.write("cache-index", index.slice(0, CACHES_KEPT));
    return true;
  });
  const saveDetail = (path, project) => queue(async () => {
    if (!(await readEnabled(path)).on) return false;
    const cache = await readCache(path);
    if (!cache) return false;
    const { name } = project;
    let order = [...cache.order.filter((other) => other !== name), name];
    const details = new Map(Object.entries(cache.details)).set(name, project);
    const next = () => ({ ...cache, order, details: Object.fromEntries(details) });
    if (size({ ...cache, details: { [name]: project }, order: [name] }) > VALUE_LIMIT)
      return true;
    while (size(next()) > VALUE_LIMIT) {
      const [oldest = name, ...rest] = order;
      details.delete(oldest);
      order = rest;
    }
    await host.write(`cache.${hash(path)}`, next());
    return true;
  });
  async function readLists(path) {
    const value = await host.read(`lists.${hash(path)}`);
    if (value === null || value === void 0) {
      return { path, recent: [], favourites: [], last: null };
    }
    if (isLists(value)) return value;
    throw new Error("Stored Recent and Favourites are not readable; they were left as they are");
  }
  const fits2 = (value) => {
    if (size(value) > VALUE_LIMIT) {
      throw new Error("Recent and Favourites would be larger than 256 KiB; remove a favourite");
    }
    return value;
  };
  const changeLists = (path, change) => queue(async () => {
    const lists = change(await readLists(path));
    await host.write(`lists.${hash(path)}`, fits2(lists));
    return lists;
  });
  async function readMany(path) {
    const value = await host.read(`many.${hash(path)}`);
    if (value === null || value === void 0) {
      return { path, recent: [], favourites: [], last: null };
    }
    if (isMany(value)) return value;
    throw new Error("Stored multi runs are not readable; they were left as they are");
  }
  async function readGen(path) {
    const value = await host.read(`gen.${hash(path)}`);
    if (value === null || value === void 0) return { path, recent: [], favourites: [] };
    if (isGen(value)) return value;
    throw new Error("Stored generator runs are not readable; they were left as they are");
  }
  async function writeGen(gen) {
    const recent = [...gen.recent];
    while (recent.length > 0 && size({ ...gen, recent }) > VALUE_LIMIT) recent.pop();
    await host.write(`gen.${hash(gen.path)}`, fits2({ ...gen, recent }));
  }
  async function newestOthers(path) {
    const times = await Promise.all(
      [
        readLists(path).then((lists) => lists.recent[0]?.at),
        readMany(path).then((many) => many.recent[0]?.at)
      ].map(
        (read) => read.catch((error) => {
          host.log(`store: generator run not dated after an unreadable list: ${error.message}`);
          return void 0;
        })
      )
    );
    return Math.max(0, ...times.map((time) => time ?? 0));
  }
  const addGenRun = (path, request, limit) => queue(async () => {
    const gen = await readGen(path);
    const entry = {
      ...canonicalGen(request),
      at: stamp(Math.max(await newestOthers(path), gen.recent[0]?.at ?? 0))
    };
    const others = gen.recent.filter((other) => genKey(other) !== genKey(request));
    await writeGen({ ...gen, recent: [entry, ...others].slice(0, limit) });
  });
  const setGenFavourite = (path, request, on) => queue(async () => {
    const gen = await readGen(path);
    const others = gen.favourites.filter((other) => genKey(other) !== genKey(request));
    const next = { ...gen, favourites: on ? [...others, canonicalGen(request)] : others };
    await writeGen(next);
    return next.favourites;
  });
  async function readSingleAt(path) {
    const value = await host.read(`single-at.${hash(path)}`);
    if (typeof value === "number") return value;
    if (value !== null && value !== void 0) {
      host.log("store: ignoring a stored single-run time with an unexpected shape");
    }
    return 0;
  }
  async function writeMany(path, many) {
    const recent = [...many.recent];
    while (recent.length > 0 && size({ ...many, recent }) > VALUE_LIMIT) recent.pop();
    await host.write(`many.${hash(path)}`, fits2({ ...many, recent }));
  }
  const changeMany = (path, change) => queue(async () => {
    const many = change(await readMany(path));
    await writeMany(path, many);
    return many;
  });
  let latest = 0;
  const stamp = (after = 0) => latest = Math.max(Date.now(), latest + 1, after + 1);
  const addRun = (path, task, limit) => queue(async () => {
    const many = await readMany(path).catch((error) => {
      host.log(`store: single run not dated: ${error.message}`);
      return void 0;
    });
    const at = stamp(many?.last?.at);
    const lists = await readLists(path);
    const others = lists.recent.filter((entry) => !sameTask(entry, task));
    const recent = [{ ...task, at }, ...others].slice(0, limit);
    await host.write(`lists.${hash(path)}`, fits2({ ...lists, recent, last: task }));
    if (many?.last) await host.write(`single-at.${hash(path)}`, at);
  });
  const addManyRun = (path, request, limit) => queue(async () => {
    const many = await readMany(path);
    const entry = { ...request, at: stamp(await readSingleAt(path)) };
    const others = many.recent.filter((other) => !sameRequest(other, request));
    const recent = [entry, ...others].slice(0, limit);
    await writeMany(path, { ...many, recent, last: entry });
  });
  const setManyFavourite = async (path, request, on) => {
    const many = await changeMany(path, (current) => {
      const others = current.favourites.filter((other) => !sameRequest(other, request));
      return { ...current, favourites: on ? [...others, request] : others };
    });
    return many.favourites;
  };
  async function newest(path) {
    let unreadable;
    const many = await readMany(path).catch((error) => {
      unreadable = error;
      host.log(`store: rerun takes the last single run: ${error.message}`);
      return void 0;
    });
    const last = many?.last;
    if (last && last.at > await readSingleAt(path)) return { multi: canonical(last) };
    const task = (await readLists(path)).last;
    if (!task && unreadable) throw unreadable;
    return task && { task };
  }
  const setFavourite = async (path, task, on) => {
    const lists = await changeLists(path, (current) => {
      const others = current.favourites.filter((favourite) => !sameTask(favourite, task));
      return { ...current, favourites: on ? [...others, task] : others };
    });
    return lists.favourites;
  };
  return {
    readCache,
    readEnabled,
    sharing,
    isOn,
    setEnabled,
    saveProjects,
    saveDetail,
    readLists,
    addRun,
    setFavourite,
    readMany,
    addManyRun,
    setManyFavourite,
    readGen,
    addGenRun,
    setGenFavourite,
    newest
  };
}

// src/worker/session.ts
var SILENCE_MS = 6e4;
var POSTS_PER_WINDOW = 150;
var WINDOW_MS = 1e4;
var coded2 = (code, message2) => Object.assign(new Error(message2), { code });
function createSessions(host) {
  const sessions = /* @__PURE__ */ new Map();
  let sent = [];
  const live = (session) => {
    if (Date.now() - session.lastPing <= SILENCE_MS) return true;
    sessions.delete(session.id);
    return false;
  };
  const watch = (session, signal) => signal.addEventListener("abort", () => sessions.delete(session.id), { once: true });
  function open(details, signal) {
    for (const old of sessions.values()) live(old);
    const session = { ...details, id: randomUUID(), lastPing: Date.now() };
    sessions.set(session.id, session);
    watch(session, signal);
    return session;
  }
  function get(id) {
    const session = sessions.get(id);
    if (!session || !live(session)) throw coded2("conflict", "The panel session has ended");
    return session;
  }
  const ping = (session) => {
    session.lastPing = Date.now();
  };
  function post(session, event, payload) {
    const full = { sessionId: session.id, ...payload };
    const now = Date.now();
    sent = sent.filter((at) => now - at < WINDOW_MS);
    if (Buffer.byteLength(JSON.stringify(full)) > VALUE_LIMIT) {
      host.log(`post ${event}: refused, larger than 256 KiB`);
    } else if (sent.length >= POSTS_PER_WINDOW) {
      host.log(`post ${event}: refused, over ${POSTS_PER_WINDOW} posts in 10 s`);
    } else {
      sent.push(now);
      host.post(event, full, session.panelId);
    }
  }
  function broadcast(path, event, payload) {
    for (const session of sessions.values()) {
      if (live(session) && session.workspace && scopeOf(session.workspace) === path)
        post(session, event, payload);
    }
  }
  return { open, get, watch, ping, post, broadcast };
}

// src/worker/settings.ts
var RULES = [
  { key: "runner", type: "string", enum: ["auto", "pnpm", "yarn", "bun", "npm"], default: "auto" },
  {
    key: "shell",
    type: "string",
    enum: ["auto", "powershell", "posix", "cmd"],
    default: "auto"
  },
  { key: "reuseTerminal", type: "boolean", default: true },
  { key: "recentLimit", type: "integer", default: 20, minimum: 0, maximum: 100 },
  { key: "discoveryTimeoutSec", type: "integer", default: 60, minimum: 10, maximum: 300 },
  {
    key: "accentColour",
    type: "string",
    enum: ["nx", "navy", "blue", "green", "amber", "red", "purple", "grey", "custom"],
    default: "nx"
  },
  { key: "accentHex", type: "string", maxLength: 7, default: "#0DA2E7" }
];
function usable(rule, stored) {
  if (stored === void 0 || stored === null) return { value: rule.default, bad: false };
  try {
    return { value: validate(rule.key, stored), bad: false };
  } catch {
    return { value: rule.default, bad: true };
  }
}
async function effective(host, key) {
  const rule = RULES.find((candidate) => candidate.key === key);
  if (!rule) throw coded2("invalid_params", `Unknown setting: ${key}`);
  const { value, bad } = usable(rule, await host.setting(key));
  if (bad) host.log(`settings: the stored value of ${key} is not allowed; using ${value}`);
  return value;
}
function accentOf(stored) {
  const of = (key) => String(usable(RULES.find((rule) => rule.key === key), stored[key]).value);
  const name = of("accentColour");
  return name === "nx" ? void 0 : { name, hex: of("accentHex") };
}
function repairs(stored) {
  return RULES.filter((rule) => usable(rule, stored[rule.key]).bad).map(
    (rule) => `The stored value of the setting "${rule.key}" is not allowed. The default is in use. Pick a value in the Settings tab.`
  );
}
function asBoolean(value, refuse2) {
  if (typeof value !== "boolean") throw refuse2("true or false");
  return value;
}
function asString({ enum: choices }, value, refuse2) {
  const fits2 = (text3) => choices ? choices.includes(text3) : /^#[0-9a-f]{6}$/i.test(text3);
  if (typeof value !== "string" || !fits2(value)) {
    throw refuse2(choices ? `one of ${choices.join(", ")}` : "a colour as #RRGGBB");
  }
  return value;
}
function asInteger({ minimum = 0, maximum = 0 }, value, refuse2) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw refuse2(`an integer from ${minimum} to ${maximum}`);
  }
  return value;
}
function validate(key, value) {
  const rule = RULES.find((candidate) => candidate.key === key);
  if (!rule) throw coded2("invalid_params", `Unknown setting: ${key}`);
  const refuse2 = (what) => coded2("invalid_params", `${key} must be ${what}`);
  if (rule.type === "boolean") return asBoolean(value, refuse2);
  return rule.type === "string" ? asString(rule, value, refuse2) : asInteger(rule, value, refuse2);
}

// src/worker/remote.ts
var linkKey = (workspaceId) => `remote.link.${hash(workspaceId)}`;
var hostId = (link) => `runtime:${link.environmentId}`;
var switchId = (link) => `${hostId(link)} ${link.projectId || link.path}`;
var isLink = (value, workspaceId) => {
  const link = value;
  return link?.workspaceId === workspaceId && typeof link.environmentId === "string" && !link.environmentId.startsWith("-") && typeof link.server === "string" && typeof link.path === "string" && win32.isAbsolute(link.path) && typeof link.projectId === "string";
};
async function readLink(host, workspaceId) {
  const value = await host.read(linkKey(workspaceId));
  if (value === null || value === void 0) return void 0;
  if (isLink(value, workspaceId)) return value;
  host.log("remote: ignoring a stored server link with an unexpected shape");
  return void 0;
}
function createResolver(cli, host) {
  const found = /* @__PURE__ */ new Map();
  const drops = /* @__PURE__ */ new Map();
  const dropsOf = (workspaceId) => drops.get(workspaceId) ?? 0;
  const inOrder = serial();
  async function rowOn(environmentId, server, workspaceId) {
    try {
      const args = ["worktree", "list", "--environment", environmentId, "--limit", "1000"];
      const { worktrees } = await cli([...args, "--json"], server);
      return worktrees.find((row) => row.id === workspaceId);
    } catch (error) {
      throw new Error(`Cannot list the paired server ${server}: ${error.message}`);
    }
  }
  async function lookUp(workspaceId) {
    const { environments } = await cli(["environment", "list", "--json"]);
    const matches = [];
    for (const { id, name } of environments) {
      const row = await rowOn(id, name, workspaceId);
      if (!row) continue;
      if (typeof row.path !== "string" || !win32.isAbsolute(row.path)) {
        throw new Error(`The paired server ${name} gave no absolute path for this workspace`);
      }
      const projectId = typeof row.projectId === "string" ? row.projectId : "";
      matches.push({ workspaceId, environmentId: id, server: name, path: row.path, projectId });
    }
    const [link] = matches;
    if (!link) throw new Error("This workspace is on no paired Orca server");
    if (matches.length > 1) {
      throw new Error("This workspace is on more than one paired Orca server");
    }
    return link;
  }
  const keep = (link, at) => inOrder(async () => {
    const current = () => dropsOf(link.workspaceId) === at;
    const key = linkKey(link.workspaceId);
    const earlier = await host.read(key);
    if (!current()) return false;
    await host.write(key, link);
    if (!current()) {
      if (earlier === null || earlier === void 0) await host.remove(key);
      else await host.write(key, earlier);
      return false;
    }
    found.set(link.workspaceId, link);
    return true;
  });
  return {
    /** Only after an act of the user: it starts the Orca CLI. */
    async resolve(workspaceId) {
      for (; ; ) {
        const cached = found.get(workspaceId);
        if (cached) return cached;
        const at = dropsOf(workspaceId);
        host.log("remote: lookup started");
        try {
          const link = await lookUp(workspaceId);
          if (await keep(link, at)) {
            host.log(`remote: lookup done, server ${link.server}`);
            return link;
          }
          host.log("remote: the server was forgotten during the lookup; looking again");
        } catch (error) {
          host.log(`remote: lookup failed: ${error.message}`);
          throw error;
        }
      }
    },
    /** The stored link, with no CLI call, after the writes in flight. */
    stored: (workspaceId) => inOrder(() => readLink(host, workspaceId)),
    /** Rises with each forget. */
    drops: dropsOf,
    /** After a failed call to the server, so that the next act looks again. */
    forget: (workspaceId) => {
      drops.set(workspaceId, dropsOf(workspaceId) + 1);
      found.delete(workspaceId);
    }
  };
}
var RECORDS = "remote.terminals";
var POLL_MS = 250;
var GRACE_MS = 15e3;
var ID_ROOM = 1024;
var cacheKey = (scope) => `remote.cache.${hash(scope)}`;
var serverOf = (scope) => scope.split(":", 2).join(":");
var refusedKey = (scope) => `remote.refused.${hash(serverOf(scope))}`;
var isHandle = (value) => typeof value === "string" && value !== "" && !value.startsWith("-");
var isRecord = (value) => {
  const record = value ?? {};
  const texts = [record.environmentId, record.server, record.workspaceId, record.marker];
  return texts.every((field2) => typeof field2 === "string") && ["run", "discovery"].includes(record.kind) && (record.terminalId === void 0 || isHandle(record.terminalId));
};
var isDetails = (value) => typeof value === "object" && value !== null && Object.values(value).every((project) => Array.isArray(project?.targets));
var isCache2 = (value, scope) => {
  const cache = value ?? {};
  const { projects } = cache;
  return cache.scope === scope && typeof cache.at === "number" && [cache.namesOnly, cache.failed].every((flag) => typeof flag === "boolean") && [projects, cache.order].every(Array.isArray) && projects.every((name) => NAME.test(name)) && isDetails(cache.details);
};
var RefusedHost = class extends Error {
};
var PartialGraph = class extends Error {
};
function stillListed({ projects, details }, wanted) {
  const chosen = wanted.projects ?? projects;
  if (!chosen.every((name) => projects.includes(name))) return false;
  if (!chosen.every((name) => Object.hasOwn(details, name))) return true;
  const targets = chosen.flatMap((name) => details[name]?.targets ?? []);
  const used = targets.filter((target) => wanted.targets.includes(target.name));
  const { configuration } = wanted;
  return wanted.targets.every((name) => used.some((target) => target.name === name)) && (configuration === void 0 || used.some((target) => target.configurations.includes(configuration)));
}
var Moved = class extends Error {
};
function refuse({ platform, shell, warning }) {
  if (platform === "win32") throw new RefusedHost("Windows remote hosts are not supported");
  const base = shell.split("/").pop();
  if (base !== "bash" && base !== "zsh") {
    throw new RefusedHost("This shell is not supported; use bash or zsh");
  }
  if (warning) {
    throw new PartialGraph(
      `Nx built only a partial project graph, so the list may be incomplete: ${warning}`
    );
  }
}
var off = () => coded2("off", OFF);
var message = (error) => error.message;
var sleep = (ms) => new Promise((resolve2) => setTimeout(resolve2, ms));
var isStale = (error) => `${error.code} ${message(error)}`.includes("terminal_handle_stale");
function createRemote(host, store, sessions, run) {
  const cli = createCli((line) => host.log(line), run);
  const resolver = createResolver(cli, host);
  const links = /* @__PURE__ */ new Map();
  const recordQueue = serial();
  const reading = /* @__PURE__ */ new Set();
  const queues = /* @__PURE__ */ new Map();
  const running = /* @__PURE__ */ new Map();
  const offs = /* @__PURE__ */ new Map();
  const offCount = (scope) => offs.get(scope) ?? 0;
  const published = /* @__PURE__ */ new Map();
  const refusals = /* @__PURE__ */ new Map();
  function recheck(scope, wanted) {
    const refused = refusals.get(serverOf(scope));
    if (refused) throw new Error(refused);
    const latest = published.get(scope);
    if (latest && !stillListed(latest, wanted)) throw new Error("Name not supported");
  }
  const register = (link) => {
    links.set(scopeOf({ hostId: hostId(link), path: link.path }), link);
    return link;
  };
  async function stored(workspaceId) {
    const link = await resolver.stored(workspaceId);
    return link && register(link);
  }
  const reopened = (workspaceId) => resolver.forget(workspaceId);
  async function linked(workspaceId, scope) {
    const link = register(await resolver.resolve(workspaceId));
    if (scope !== void 0 && scopeOf({ hostId: hostId(link), path: link.path }) !== scope) {
      throw new Moved("This workspace moved to another paired server; reopen the panel");
    }
    return link;
  }
  function follow(link) {
    const scope = scopeOf({ hostId: hostId(link), path: link.path });
    let seen = resolver.drops(link.workspaceId);
    const forgotten = () => resolver.drops(link.workspaceId) !== seen;
    return {
      /** Looks a forgotten server up again and refuses another one; call it before a use. */
      async confirm() {
        if (!forgotten()) return;
        await linked(link.workspaceId, scope);
        seen = resolver.drops(link.workspaceId);
      },
      /** `guard`, and no forget since: the synchronous check before a close or create. */
      held: (guard2) => () => {
        guard2();
        if (forgotten()) {
          throw new Moved(
            "The paired server of this workspace is being looked up again; try again"
          );
        }
      }
    };
  }
  const switchKey = (scope) => {
    if (!scope.startsWith("runtime:")) return void 0;
    const link = links.get(scope);
    return link ? switchId(link) : scope;
  };
  async function call(on, verb, flags) {
    try {
      return await cli([...verb, "--environment", on.environmentId, ...flags, "--json"], on.server);
    } catch (error) {
      if (!isStale(error)) resolver.forget(on.workspaceId);
      throw error;
    }
  }
  async function records() {
    const value = await host.read(RECORDS);
    if (value === null || value === void 0) return [];
    if (Array.isArray(value) && value.every(isRecord)) return value;
    throw new Error("The record of remote terminals is not readable; it was left as it is");
  }
  async function update(marker, change) {
    const all = await records();
    await host.write(
      RECORDS,
      change ? all.map((record) => record.marker === marker ? { ...record, ...change } : record) : all.filter((record) => record.marker !== marker)
    );
  }
  async function own(environmentId, terminalId) {
    const record = (await records()).find(
      (each) => each.environmentId === environmentId && each.terminalId === terminalId
    );
    if (!record) throw new Error("Nx Runner did not open this terminal");
    return record;
  }
  async function close(environmentId, terminalId, guard2) {
    const record = await own(environmentId, terminalId);
    guard2?.();
    try {
      await call(record, ["terminal", "close"], ["--terminal", terminalId]);
    } catch (error) {
      if (!isStale(error)) throw error;
      host.log(`remote: terminal ${terminalId} was gone already`);
    }
    await update(record.marker, null);
  }
  async function settleHung(record) {
    const flags = ["--worktree", `id:${record.workspaceId}`, "--limit", "1000"];
    const { terminals } = await call(record, ["terminal", "list"], flags);
    const handle = terminals.find((each) => each.title === record.marker)?.handle;
    if (!isHandle(handle)) {
      await update(record.marker, record.swept ? null : { swept: true });
      return;
    }
    await update(record.marker, { terminalId: handle, swept: true });
    await close(record.environmentId, handle);
  }
  async function settle(record) {
    if (!record.terminalId) return settleHung(record);
    if (record.kind === "discovery" || record.swept) {
      await close(record.environmentId, record.terminalId);
    }
  }
  async function sweep(environmentId) {
    for (const record of await records()) {
      if (record.environmentId !== environmentId || reading.has(record.marker)) continue;
      try {
        await settle(record);
      } catch (error) {
        host.log(`remote: sweep on ${record.server} failed: ${message(error)}`);
      }
    }
  }
  async function create(link, {
    label,
    ...wanted
  }, command, guard2) {
    const { environmentId, server, workspaceId } = link;
    const marker = `${label} [${randomBytes(8).toString("hex")}]`;
    const record = { ...wanted, environmentId, server, workspaceId, marker };
    const next = [...await records(), record];
    if (size(next) + ID_ROOM > VALUE_LIMIT) {
      throw new Error("The record of remote terminals is full; close the Nx terminals");
    }
    guard2();
    await host.write(RECORDS, next);
    try {
      guard2();
    } catch (error) {
      await update(marker, null);
      throw error;
    }
    let terminalId;
    try {
      const flags = ["--worktree", `id:${workspaceId}`, "--title", marker, "--command", command];
      const answer = await call(link, ["terminal", "create"], flags);
      const handle = answer?.terminal?.handle;
      if (!isHandle(handle)) throw new Error("The paired server gave no terminal handle");
      terminalId = handle;
    } catch (error) {
      await sweep(environmentId);
      throw error;
    }
    await update(marker, { terminalId });
    try {
      const flags = ["--terminal", terminalId, "--title", label];
      await own(environmentId, terminalId);
      await call(link, ["terminal", "rename"], flags);
    } catch (error) {
      host.log(`remote: rename of ${terminalId} failed: ${message(error)}`);
    }
    return { terminalId, marker };
  }
  async function screen(link, terminalId) {
    await own(link.environmentId, terminalId);
    const lines = [];
    let cursor;
    for (; ; ) {
      const flags = ["--terminal", terminalId, "--limit", "2000"];
      if (cursor) flags.push("--cursor", cursor);
      const { terminal } = await call(link, ["terminal", "read"], flags);
      if (!Array.isArray(terminal?.tail)) {
        throw new Error("The paired server gave no terminal output");
      }
      if (terminal.truncated === true) throw new Error("The terminal output was cut off");
      lines.push(...terminal.tail);
      const { limited, nextCursor } = terminal;
      if (limited !== true || typeof nextCursor !== "string" || nextCursor === cursor) {
        return lines.join("\n");
      }
      cursor = nextCursor;
    }
  }
  const closeOwn = (environmentId, terminalId) => recordQueue(() => close(environmentId, terminalId));
  async function probe(link, scope, started, project2, known = []) {
    const server = follow(link);
    try {
      return await ask(server, link, scope, started, project2, known);
    } catch (error) {
      if (error.code === "off" || !store.isOn(scope)) throw error;
      await server.confirm().catch((lost) => {
        host.log(`remote: cannot confirm the server after "${message(error)}": ${lost.message}`);
        if (lost instanceof Moved) throw lost;
      });
      throw error;
    }
  }
  async function ask(server, link, scope, started, project2, known = []) {
    const nonce = randomBytes(8).toString("hex");
    const command = buildDiscovery(nonce, project2, known);
    const seconds = Number(await effective(host, "discoveryTimeoutSec"));
    const check = () => {
      if (offCount(scope) !== started || !store.isOn(scope)) throw off();
    };
    const opened = await recordQueue(async () => {
      await sweep(link.environmentId);
      await server.confirm();
      const wanted = { kind: "discovery", label: "\u26A1 nx discovery" };
      const made = await create(link, wanted, command, server.held(check));
      reading.add(made.marker);
      return made;
    });
    let answer;
    try {
      const deadline = Date.now() + seconds * 1e3 + GRACE_MS;
      for (; ; ) {
        check();
        const found = decodeFrame(await screen(link, opened.terminalId), nonce);
        if (found) {
          check();
          refuse(found);
          answer = found;
          break;
        }
        if (Date.now() >= deadline) throw new Error("The remote host gave no answer in time");
        await sleep(POLL_MS);
      }
    } finally {
      await closeOwn(link.environmentId, opened.terminalId).catch((error) => host.log(`remote: close failed: ${error.message}`)).finally(() => reading.delete(opened.marker));
      check();
    }
    await server.confirm();
    check();
    return answer;
  }
  async function readCache(scope) {
    const value = await host.read(cacheKey(scope));
    if (value === null || value === void 0) return void 0;
    if (isCache2(value, scope)) return value;
    host.log("remote: ignoring a stored project list with an unexpected shape");
    return void 0;
  }
  async function runnable2(scope) {
    const refused = await host.read(refusedKey(scope));
    if (typeof refused === "string") throw new Error(refused);
    const cache = await readCache(scope);
    return { cache, typed: !cache || cache.failed };
  }
  async function writeCache(cache) {
    const order = [...cache.order];
    const details = { ...cache.details };
    while (size({ ...cache, order, details }) > VALUE_LIMIT) {
      const oldest = order.shift();
      if (oldest === void 0) throw new ListTooLarge();
      delete details[oldest];
    }
    const namesOnly = cache.namesOnly || order.length < cache.order.length;
    await host.write(cacheKey(cache.scope), { ...cache, namesOnly, order, details });
  }
  function once(scope, query, job) {
    const started = offCount(scope);
    const key = JSON.stringify([scope, started, query]);
    let result = running.get(key);
    if (!result) {
      const queue = queues.get(scope) ?? serial();
      queues.set(scope, queue);
      result = queue(() => job(started)).finally(() => running.delete(key));
      running.set(key, result);
    }
    return result;
  }
  async function failed(scope, query, error) {
    if (error.code === "off" || !store.isOn(scope)) throw off();
    host.log(`remote discovery: failed: ${message(error)}`);
    if (error instanceof PartialGraph) {
      refusals.delete(serverOf(scope));
      await host.remove(refusedKey(scope));
    }
    if (error instanceof RefusedHost) {
      refusals.set(serverOf(scope), error.message);
      published.delete(scope);
      await host.write(refusedKey(scope), error.message);
      await host.remove(cacheKey(scope));
    } else if (query === "projects" && !(error instanceof Moved)) {
      published.delete(scope);
      const cache = await readCache(scope);
      if (cache) await writeCache({ ...cache, failed: true });
    }
    sessions.broadcast(scope, "nx.status", { state: "failed", query, stderrTail: message(error) });
    throw error;
  }
  const refresh = (workspaceId, scope) => once(scope, "", async (started) => {
    sessions.broadcast(scope, "nx.status", { state: "discovering" });
    host.log("remote discovery: start");
    try {
      const link = await linked(workspaceId, scope);
      const { names, details, warning: _, ...found } = await probe(link, scope, started);
      published.set(scope, { projects: names, details });
      refusals.delete(serverOf(scope));
      await writeCache({
        ...found,
        scope,
        at: Date.now(),
        projects: names,
        details,
        order: Object.keys(details),
        failed: false
      });
      await host.remove(refusedKey(scope));
      sessions.broadcast(scope, "nx.projects", { projects: names, cached: false });
      sessions.broadcast(scope, "nx.status", { state: "ready" });
      host.log(`remote discovery: done, ${names.length} projects`);
    } catch (error) {
      await failed(scope, "projects", error);
    }
  });
  async function project(workspaceId, scope, name) {
    const held = async () => {
      const cache = await readCache(scope);
      if (!cache?.projects.includes(name)) return { cache: void 0, detail: void 0 };
      const detail = Object.hasOwn(cache.details, name) ? cache.details[name] : void 0;
      return { cache, detail };
    };
    const first = await held();
    if (first.detail || !first.cache?.namesOnly || first.cache.failed) return first.detail;
    return once(scope, name, async (started) => {
      const { cache, detail } = await held();
      if (detail || !cache?.namesOnly || cache.failed) return detail;
      try {
        const link = await linked(workspaceId, scope);
        const server = follow(link);
        const found = await probe(link, scope, started, name, cache.projects);
        const loaded = found.details[name];
        if (!loaded) throw new Error("The remote host answered no targets for this project");
        const latest = await readCache(scope) ?? cache;
        await server.confirm();
        await writeCache({
          ...latest,
          details: { ...latest.details, [name]: loaded },
          order: [...latest.order.filter((other) => other !== name), name]
        });
        return loaded;
      } catch (error) {
        return failed(scope, "project", error);
      }
    });
  }
  const sameRun = (record, link, task) => record.kind === "run" && record.environmentId === link.environmentId && record.workspaceId === link.workspaceId && sameTask(record, task);
  async function retryOrThrow(server, error, closed) {
    if (!closed || !(error instanceof Moved)) throw error;
    await server.confirm().catch((lost) => {
      throw lost instanceof Moved ? error : lost;
    });
  }
  const open = (link, task, built, reuse, guard2) => {
    const server = follow(link);
    return recordQueue(async () => {
      guard2();
      await sweep(link.environmentId);
      let closed = false;
      for (; ; ) {
        await server.confirm();
        const still = server.held(guard2);
        try {
          for (const record of await records()) {
            if (!reuse || !record.terminalId || !sameRun(record, link, task)) continue;
            await close(record.environmentId, record.terminalId, still);
            closed = true;
          }
          const { project: project2, target, configuration } = task;
          const { title: label, command } = built;
          const wanted = {
            kind: "run",
            label,
            project: project2,
            target,
            ...configuration && { configuration }
          };
          const { terminalId } = await create(link, wanted, command, still);
          const focus = { ok: false, message: `Opened in ${label} on the remote host` };
          return { terminalId, focus };
        } catch (error) {
          await retryOrThrow(server, error, closed);
        }
      }
    });
  };
  async function closeEach(markers) {
    let closed = 0;
    let failure;
    for (const { environmentId, terminalId, marker } of await records()) {
      if (!terminalId || !markers.has(marker)) continue;
      try {
        await close(environmentId, terminalId);
        closed++;
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return closed;
  }
  const closeAll = (allowed) => recordQueue(async () => {
    const mine = [];
    for (const record of await records()) {
      if (await allowed(record.workspaceId)) mine.push(record);
    }
    for (const environmentId of new Set(mine.map((record) => record.environmentId))) {
      await sweep(environmentId);
    }
    return closeEach(new Set(mine.map((record) => record.marker)));
  });
  return {
    stored,
    linked,
    reopened,
    switchKey,
    readCache,
    runnable: runnable2,
    recheck,
    refresh,
    project,
    open,
    close: closeOwn,
    closeAll,
    /** The sweep of a user act that types nothing, such as Enable. */
    sweep: (environmentId) => recordQueue(() => sweep(environmentId)),
    off: (scope) => {
      offs.set(scope, offCount(scope) + 1);
    }
  };
}

// src/worker/context.ts
var UNLISTED = "The focused workspace is not in Orca's workspace list";
async function focusedWorkspace(host) {
  const workspaceId = (await host.readContext())?.workspaceId;
  if (!workspaceId) {
    return {
      workspaceId: null,
      workspace: null,
      message: "Open a workspace to see its Nx projects"
    };
  }
  const { workspaces, truncated } = await host.listWorkspaces();
  const row = workspaces.find((candidate) => candidate.id === workspaceId);
  if (!row) {
    const link = truncated ? void 0 : await readLink(host, workspaceId).catch((error) => {
      host.log(`remote: cannot read the server link: ${error.message}`);
      return void 0;
    });
    if (link) {
      const hostId2 = `runtime:${link.environmentId}`;
      return { workspaceId, workspace: { id: workspaceId, path: link.path, hostId: hostId2 } };
    }
    const message2 = truncated ? "Orca's workspace list is cut off before the focused workspace" : UNLISTED;
    return { workspaceId, workspace: null, message: message2 };
  }
  const workspace = {
    id: row.id,
    path: row.path,
    hostId: row.hostId,
    ...row.name && { name: row.name },
    ...row.project && { project: row.project }
  };
  if (row.hostId !== null && row.hostId !== "local") {
    return { workspaceId, workspace, message: SSH_UNSUPPORTED };
  }
  return { workspaceId, workspace };
}

// src/worker/discovery.ts
import { readFileSync } from "node:fs";
import { join as join3 } from "node:path";
var PARTIAL = /Showing partial graph/i;
var PartialGraph2 = class extends Error {
  constructor(tail2) {
    super(`Nx built only a partial project graph, so the list may be incomplete: ${tail2}`);
  }
};
function refusePartial(printed, warned) {
  const warning = PARTIAL.test(printed) ? printed : warned;
  if (PARTIAL.test(warning)) throw new PartialGraph2(warning.slice(0, 400));
}
var COMMENT = /("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/.*/g;
var TRAILING_COMMA = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;
function defaultBase(path) {
  try {
    const text3 = readFileSync(join3(path, "nx.json"), "utf8").replace(/^\uFEFF/, "").replace(COMMENT, "$1").replace(TRAILING_COMMA, "$1");
    const nx = JSON.parse(text3);
    const base = [nx?.defaultBase, nx?.affected?.defaultBase].find(
      (value) => typeof value === "string" && value !== ""
    );
    return { base: base ?? "main" };
  } catch (error) {
    const { code, message: message2 } = error;
    if (code === "ENOENT") return { base: "main" };
    return { base: "main", problem: `Could not read nx.json, so the base is main: ${message2}` };
  }
}
function notice(error, query) {
  if (error instanceof ListTooLarge) return error.message;
  if (query === "projects" && error instanceof NxError && isUnknownCommand(error.tail)) {
    return "Nx Runner needs Nx 19 or later";
  }
  const message2 = error.message;
  return message2 === "Node.js was not found on PATH" ? message2 : void 0;
}
var ANSWER_BUDGET = 9e5;
function createDiscovery(host, store, sessions, deps) {
  const worker = new AbortController();
  const switches = /* @__PURE__ */ new Map();
  const generations = /* @__PURE__ */ new Map();
  const generation = (path) => generations.get(path) ?? 0;
  const queues = /* @__PURE__ */ new Map();
  const running = /* @__PURE__ */ new Map();
  const memory = /* @__PURE__ */ new Map();
  const graphs = /* @__PURE__ */ new Map();
  function once(path, query, job, queued = generation(path)) {
    const key = JSON.stringify([path, queued, query]);
    let result = running.get(key);
    if (!result) {
      const queue = queues.get(path) ?? serial();
      queues.set(path, queue);
      result = queue(() => job(queued)).finally(() => running.delete(key));
      running.set(key, result);
    }
    return result;
  }
  const refused = () => coded2("off", OFF);
  const unlessOff = (path, started) => {
    if (generation(path) !== started) throw refused();
  };
  async function nx(path, started = generation(path)) {
    if (!(await store.readEnabled(path)).on) throw refused();
    const controller = switches.get(path) ?? new AbortController();
    switches.set(path, controller);
    const nxBin = deps.locateNx(path);
    const node = await deps.findNode();
    const seconds = Number(await effective(host, "discoveryTimeoutSec"));
    const signal = AbortSignal.any([worker.signal, controller.signal]);
    let warned = "";
    function run(...given) {
      if (generation(path) !== started || !store.isOn(path)) throw refused();
      const last = given.at(-1);
      const options = typeof last === "object" ? last : {};
      return deps.runNx({
        node: node.path,
        nxBin,
        args: given.filter((arg) => typeof arg === "string"),
        cwd: path,
        timeoutMs: options.timeoutMs ?? seconds * 1e3,
        env: options.env,
        watchdog: deps.watchdog,
        signal,
        onStderr: (tail2) => {
          warned = tail2;
        }
      });
    }
    return { node, run, signal, warned: () => warned };
  }
  async function nxFiles(path, signal) {
    try {
      return await deps.untracked(path, signal) ? "Add .nx/ to .gitignore; Nx writes its cache there" : void 0;
    } catch (error) {
      if (signal.aborted) throw refused();
      const message2 = error.message;
      host.log(`git status .nx: failed: ${message2}`);
      return `Could not check .nx/ with git: ${message2}`;
    }
  }
  async function offAfter(path, error) {
    return error.code === "off" || !(await store.readEnabled(path)).on;
  }
  function off2(path) {
    switches.get(path)?.abort();
    switches.delete(path);
    generations.set(path, generation(path) + 1);
    memory.delete(path);
    graphs.delete(path);
    sessions.broadcast(path, "nx.status", { state: "off" });
  }
  function failed(path, query, error) {
    const message2 = error.message;
    host.log(`nx show ${query}: failed: ${message2}`);
    const hint = notice(error, query);
    sessions.broadcast(path, "nx.status", {
      state: "failed",
      query,
      stderrTail: error instanceof NxError && error.tail || message2,
      ...hint && { notice: hint }
    });
  }
  async function listing(run, warned) {
    try {
      const printed = await run("graph", "--file=stdout");
      const graph2 = parseGraph(printed);
      refusePartial(printed, warned());
      return graph2;
    } catch (error) {
      const unknown = error instanceof NxError && error.reason === "exit" && isUnknownGraph(error.tail);
      if (error instanceof PartialGraph2) throw error;
      if (!(error instanceof NotAGraph) && !unknown) throw error;
      host.log(`nx graph --file=stdout: ${error.message}; using nx show projects`);
      const names = parseProjects(await run("show", "projects", "--json"));
      return { names, details: {}, edges: null };
    }
  }
  function projects(path) {
    sessions.broadcast(path, "nx.status", { state: "discovering" });
    return once(path, "projects", async (started) => {
      host.log("nx graph: start");
      try {
        unlessOff(path, started);
        const { run, signal, warned } = await nx(path, started);
        const { names, details: details2, edges } = await listing(run, warned);
        unlessOff(path, started);
        if (!await store.saveProjects(path, names, Object.values(details2))) throw refused();
        unlessOff(path, started);
        memory.set(path, new Map(Object.entries(details2)));
        graphs.set(path, { names, edges });
        sessions.broadcast(path, "nx.projects", { projects: names, cached: false });
        const hint = await nxFiles(path, signal);
        unlessOff(path, started);
        sessions.broadcast(path, "nx.status", { state: "ready", ...hint && { notice: hint } });
        host.log(`nx graph: ${names.length} projects, ${Object.keys(details2).length} with details`);
        return names;
      } catch (error) {
        if (await offAfter(path, error)) throw refused();
        failed(path, "projects", error);
        throw error;
      }
    });
  }
  async function graph(path) {
    const asked = generation(path);
    if (!graphs.has(path)) await projects(path);
    unlessOff(path, asked);
    const held = graphs.get(path);
    if (!held) throw refused();
    return held;
  }
  async function affected(path, base, head) {
    const asked = generation(path);
    await graph(path);
    return once(
      path,
      `affected:${base}:${head}`,
      async (started) => {
        unlessOff(path, started);
        host.log("nx show affected: start");
        try {
          const { run, warned } = await nx(path, started);
          const printed = await run(
            "show",
            "projects",
            "--affected",
            "--json",
            "--base",
            base,
            ...head ? ["--head", head] : [],
            // Nx 19 reads the head from `NX_HEAD` when `--head` is absent.
            { env: { NX_HEAD: "" } }
          );
          refusePartial(printed, warned());
          const listed2 = new Set(parseProjects(printed));
          unlessOff(path, started);
          host.log("nx show affected: done");
          return (graphs.get(path)?.names ?? []).filter((name) => listed2.has(name));
        } catch (error) {
          if (await offAfter(path, error)) throw refused();
          host.log(`nx show affected: failed: ${error.message}`);
          throw error;
        }
      },
      asked
    );
  }
  async function known(path, name) {
    const held = memory.get(path)?.get(name);
    if (held) return held;
    const details2 = (await store.readCache(path))?.details ?? {};
    return Object.hasOwn(details2, name) ? details2[name] : void 0;
  }
  async function project(path, name) {
    const asked = generation(path);
    const stored = await known(path, name);
    if (stored) return stored;
    return once(
      path,
      `project:${name}`,
      async (started) => {
        unlessOff(path, started);
        const found = await known(path, name);
        if (found) return found;
        host.log("nx show project: start");
        try {
          const { run } = await nx(path, started);
          const detail = parseProject(await run("show", "project", name, "--json"));
          unlessOff(path, started);
          if (!await store.saveDetail(path, detail) && !(await store.readEnabled(path)).on) {
            throw refused();
          }
          memory.get(path)?.set(name, detail);
          host.log("nx show project: done");
          return detail;
        } catch (error) {
          if (await offAfter(path, error)) throw refused();
          failed(path, "project", error);
          throw error;
        }
      },
      asked
    );
  }
  async function details(path) {
    const stored = (await store.readCache(path))?.details ?? {};
    const all = new Map([...Object.entries(stored), ...memory.get(path) ?? []]);
    const fits2 = [];
    let bytes = 0;
    for (const entry of all) {
      bytes += Buffer.byteLength(JSON.stringify(entry));
      if (bytes > ANSWER_BUDGET) break;
      fits2.push(entry);
    }
    if (fits2.length < all.size) host.log(`nx.targets: ${all.size - fits2.length} projects left out`);
    return Object.fromEntries(fits2);
  }
  async function selection(path, needed) {
    let names = (await store.readCache(path))?.projects ?? await projects(path);
    const held = async () => new Map([
      ...Object.entries((await store.readCache(path))?.details ?? {}),
      ...memory.get(path) ?? []
    ]);
    const lacking = (found2) => names.filter((name) => (needed?.includes(name) ?? true) && !found2.has(name));
    let found = await held();
    if (lacking(found).length > 0) {
      names = await projects(path);
      found = await held();
      let failure;
      for (const name of lacking(found).filter((name2) => !name2.startsWith("-"))) {
        try {
          found.set(name, await project(path, name));
        } catch (error) {
          if (needed || error.code === "off") throw error;
          failure ??= error;
        }
      }
      if (failure && found.size === 0) throw failure;
    }
    return { projects: names, details: Object.fromEntries(found) };
  }
  const stop = () => worker.abort();
  return { once, nx, projects, selection, project, details, graph, affected, off: off2, stop };
}

// src/worker/title.ts
import { execFile as execFile3 } from "node:child_process";
function pinTitle(terminalId, title, log, run = execFile3) {
  const entry = `terminals: rename of ${terminalId}`;
  const failed = (message2) => log(`${entry} failed: ${message2}`);
  log(`${entry} started`);
  try {
    const args = ["terminal", "rename", "--terminal", terminalId, "--title", title];
    startCli(args, run, (error, stdout, stderr) => {
      if (error) failed(`${error.message} ${stdout}${stderr}`.trim());
      else log(`${entry} done`);
    });
  } catch (error) {
    failed(error.message);
  }
}

// src/worker/host.ts
var ALLOWED = /* @__PURE__ */ new Set([
  "workspace.readContext",
  "workspace.list",
  "terminal.create",
  "terminal.close",
  "terminal.focus",
  "terminal.list"
]);
function guard(orca) {
  const call = (method, params) => {
    if (!ALLOWED.has(method)) {
      const message2 = `Host method "${method}" is not allowed for this plugin.`;
      orca.log(`host guard: ${message2}`);
      throw new Error(message2);
    }
    return orca.host.call(
      method,
      params
    );
  };
  return Object.create(orca, { host: { value: { call } } });
}
function orcaHost(orca) {
  return {
    readContext: () => orca.host.call("workspace.readContext"),
    listWorkspaces: () => orca.host.call("workspace.list"),
    createTerminal: (params) => orca.host.call("terminal.create", params),
    renameTerminal: (terminalId, title) => pinTitle(terminalId, title, (line) => orca.log(line)),
    closeTerminal: (terminalId) => orca.host.call("terminal.close", { terminalId }),
    focusTerminal: (terminalId) => orca.host.call("terminal.focus", { terminalId }),
    listTerminals: (workspaceId) => orca.host.call("terminal.list", { workspaceId }),
    read: (key) => orca.storage.get(key),
    write: (key, value) => orca.storage.set(key, value),
    remove: (key) => orca.storage.delete(key),
    setting: (key) => orca.settings.get(key),
    readSettings: () => orca.settings.get(),
    setSetting: (key, value) => orca.settings.set(key, value),
    post: (event, payload, panelId) => orca.panels.post(event, payload, { panel: panelId }),
    log: (message2) => orca.log(message2)
  };
}

// src/worker/nx/generators.ts
import { existsSync as existsSync2 } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire as createRequire2 } from "node:module";
import { dirname as dirname2, join as join4 } from "node:path";
var MAX_EXTENDS = 10;
var RESERVED = /* @__PURE__ */ new Set([
  "dry-run",
  "dryRun",
  "interactive",
  "quiet",
  "verbose",
  "help",
  "version",
  "defaults",
  "d"
]);
var isObject2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var text = (value) => typeof value === "string" ? value : "";
async function readJson(file) {
  const parsed = JSON.parse(await readFile(file, "utf8"));
  if (!isObject2(parsed)) throw new Error(`${file} is not a JSON object`);
  return parsed;
}
var collectionKey = (json) => json.generators ?? json.schematics;
function schemaFile(dir, schema) {
  if (typeof schema !== "string" || schema === "") return "";
  const joined = join4(dir, schema);
  if (existsSync2(joined)) return joined;
  try {
    return createRequire2(join4(dir, "x.js")).resolve(schema);
  } catch {
    return joined;
  }
}
async function readCollection(file, chain = []) {
  if (chain.includes(file) || chain.length > MAX_EXTENDS) {
    throw new Error(`generators.json chain is cyclic or deeper than ${MAX_EXTENDS}: ${file}`);
  }
  const json = await readJson(file);
  const table = collectionKey(json);
  if (table !== void 0 && !isObject2(table)) throw new Error(`${file} has no generator table`);
  const dir = dirname2(file);
  const own = Object.entries(table ?? {}).flatMap(
    ([name, entry]) => isObject2(entry) ? [
      {
        name,
        description: text(entry.description),
        aliases: Array.isArray(entry.aliases) ? entry.aliases.filter((a) => typeof a === "string") : [],
        // Hidden means the boolean true only (FR-027 a).
        hidden: entry.hidden === true || entry["x-hidden"] === true,
        schemaPath: schemaFile(dir, entry.schema)
      }
    ] : []
  );
  const parents = [json.extends].flat().filter((p) => typeof p === "string");
  const inherited = [];
  for (const parent of parents) {
    const pkgFile = createRequire2(join4(dir, "x.js")).resolve(`${parent}/package.json`);
    const parentFile = collectionKey(await readJson(pkgFile));
    if (typeof parentFile !== "string") throw new Error(`${parent} has no generators`);
    inherited.push(...await readCollection(join4(dirname2(pkgFile), parentFile), [...chain, file]));
  }
  return [...own, ...inherited.filter((i) => !own.some((o) => o.name === i.name))];
}
async function tsconfigPaths(root, notes) {
  const keys = [];
  for (const name of ["tsconfig.base.json", "tsconfig.json"]) {
    if (!existsSync2(join4(root, name))) continue;
    try {
      const paths = (await readJson(join4(root, name))).compilerOptions;
      if (isObject2(paths) && isObject2(paths.paths)) keys.push(...Object.keys(paths.paths));
    } catch {
      notes.push(`Skipped ${name}: it is not plain JSON`);
    }
  }
  return keys;
}
async function readAll(files, notes) {
  const found = [];
  for (const [collection, file] of files) {
    try {
      found.push({ collection, entries: await readCollection(file) });
    } catch {
      notes.push(`Skipped ${collection}: generators.json is missing or invalid`);
    }
  }
  return found;
}
async function installedFiles(root) {
  const rootPkg = await readJson(join4(root, "package.json")).catch(() => ({}));
  const nxJson = await readJson(join4(root, "nx.json")).catch(() => ({}));
  const installed = isObject2(nxJson.installation) ? nxJson.installation.plugins : void 0;
  const names = new Set(
    [rootPkg.dependencies, rootPkg.devDependencies, installed].flatMap(
      (table) => isObject2(table) ? Object.keys(table) : []
    )
  );
  const requireRoot = createRequire2(join4(root, "package.json"));
  const files = [];
  for (const name of [...names].sort()) {
    let pkgFile;
    try {
      pkgFile = requireRoot.resolve(`${name}/package.json`);
    } catch {
      continue;
    }
    const rel = collectionKey(await readJson(pkgFile));
    if (typeof rel === "string") files.push([name, join4(dirname2(pkgFile), rel)]);
  }
  return files;
}
async function localFiles(root, projectRoots, notes) {
  if (projectRoots.length === 0) return [];
  const paths = await tsconfigPaths(root, notes);
  const files = [];
  for (const projectRoot of projectRoots) {
    const dir = join4(root, projectRoot);
    const pkg = await readJson(join4(dir, "package.json")).catch(() => void 0);
    const rel = pkg && collectionKey(pkg);
    if (!pkg || typeof rel !== "string") continue;
    const name = text(pkg.name);
    if (typeof pkg.main === "string" || paths.includes(name)) files.push([name, join4(dir, rel)]);
  }
  return files;
}
function uniqueAliases(entries) {
  const uses = /* @__PURE__ */ new Map();
  for (const e of entries) for (const a of new Set(e.aliases)) uses.set(a, (uses.get(a) ?? 0) + 1);
  for (const e of entries) e.aliases = [...new Set(e.aliases)].filter((a) => uses.get(a) === 1);
}
function finish(found, notes) {
  const entries = [];
  for (const { collection, entries: list } of found) {
    for (const g of list) {
      const id = `${collection}:${g.name}`;
      if (g.hidden || entries.some((e) => e.id === id)) continue;
      if (NAME.test(id)) {
        const { hidden: _hidden, name, ...rest } = g;
        entries.push({ ...rest, id, collection, name });
      } else {
        notes.push(`Skipped ${id}: name not supported`);
      }
    }
  }
  uniqueAliases(entries);
  entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { generators: entries, notes: notes.sort() };
}
async function listGenerators(root, projectRoots = []) {
  const notes = [];
  const files = [...await installedFiles(root), ...await localFiles(root, projectRoots, notes)];
  return finish(await readAll(files, notes), notes);
}
function directoriesOf(projectRoots) {
  const found = /* @__PURE__ */ new Set();
  for (const root of projectRoots) {
    const parts = root.split(/[\\/]+/).filter((part) => part && part !== ".");
    if (parts.includes("..")) continue;
    for (let depth = 1; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth).join("/");
      if (!refusedText(path)) found.add(path);
    }
  }
  return [".", ...[...found].sort()].slice(0, 500);
}
async function loadSchema(entry) {
  if (entry.schemaPath === "") throw new Error("This generator names no schema file");
  const schema = await readJson(entry.schemaPath).catch((cause) => {
    throw new Error(`Cannot read the schema ${entry.schemaPath}: ${cause.message}`);
  });
  const definitions = isObject2(schema.definitions) ? schema.definitions : {};
  const properties = isObject2(schema.properties) ? schema.properties : {};
  for (const [key, option] of Object.entries(properties)) {
    if (!isObject2(option) || typeof option.$ref !== "string") continue;
    const target = /^#\/definitions\/([^/]+)$/.exec(option.$ref)?.[1];
    const definition = target !== void 0 && Object.hasOwn(definitions, target) ? definitions[target] : void 0;
    if (!isObject2(definition) || "$ref" in definition) continue;
    const { $ref: _ref, ...own } = option;
    properties[key] = { ...definition, ...own };
  }
  return schema;
}
var defaultOf = (option, type) => typeof option.default === type ? { default: option.default } : {};
function stringField(name, option, base) {
  const standard = defaultOf(option, "string");
  if (name === "project" || name === "projectName" || option["x-dropdown"] === "projects") {
    return { ...base, kind: "project", ...standard };
  }
  if (!Array.isArray(option.enum)) return { ...base, kind: "text", ...standard };
  const values = option.enum.filter((v) => typeof v === "string" && NAME.test(v));
  return values.length === 0 ? void 0 : { ...base, kind: "enum", values, ...standard };
}
function shows(name, option) {
  return OPTION_NAME.test(name) && !RESERVED.has(name) && isObject2(option) && !("$ref" in option) && !(option.oneOf || option.anyOf || option.allOf);
}
function typeOf(option) {
  const { type } = option;
  if (type === "boolean") return "boolean";
  if (type === "number" || type === "integer") return "number";
  return type === "string" || type === void 0 && Array.isArray(option.enum) ? "string" : void 0;
}
function toField(name, option, required) {
  if (!shows(name, option)) return void 0;
  const deprecated = option["x-deprecated"];
  const base = {
    name,
    description: text(option.description),
    required,
    ...deprecated ? { deprecated: typeof deprecated === "string" ? deprecated : "Deprecated" } : {}
  };
  const type = typeOf(option);
  if (type === "string") return stringField(name, option, base);
  return type && { ...base, kind: type, ...defaultOf(option, type) };
}
function toForm(schema) {
  if (!isObject2(schema)) throw new Error("The schema is not a JSON object");
  const properties = isObject2(schema.properties) ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const fields = [];
  const unsupported = [];
  for (const [name, option] of Object.entries(properties)) {
    if (isObject2(option) && option.visible === false) continue;
    const field2 = toField(name, option, required.has(name));
    if (field2) fields.push(field2);
    else unsupported.push(name);
  }
  return { fields, unsupported };
}
function dryRunFailure(error, seconds) {
  if (!(error instanceof NxError) || error.reason === "spawn" || error.reason === "aborted") {
    return void 0;
  }
  const stderr = error.reason === "timeout" ? `The dry run timed out after ${seconds} seconds` : error.reason === "overflow" ? error.message : error.tail || error.message;
  return { ok: false, changes: [], more: 0, stderr };
}
var CHANGE = /^(CREATE|UPDATE|DELETE) (.+?)\s*$/;
var MAX_CHANGES = 200;
var MAX_PATH = 1e3;
var jsonBytes = (text3) => Buffer.byteLength(JSON.stringify(text3)) - 2;
function cutPath(path) {
  if (jsonBytes(path) <= MAX_PATH) return path;
  let used = 3;
  let kept = "";
  for (const char of path) {
    used += jsonBytes(char);
    if (used > MAX_PATH) break;
    kept += char;
  }
  return `${kept}...`;
}
function parseChanges(stdout) {
  const found = [];
  let more = 0;
  for (const line of stdout.split("\n")) {
    const match = CHANGE.exec(line.replace(/\r$/, ""));
    if (!match) continue;
    if (found.length >= MAX_CHANGES) {
      more++;
      continue;
    }
    found.push({
      type: match[1],
      path: cutPath(match[2] ?? "")
    });
  }
  return { changes: found, more };
}

// src/worker/pm.ts
import { existsSync as existsSync3 } from "node:fs";
import { join as join5 } from "node:path";
var RUNNERS = { pnpm: "pnpm exec nx", yarn: "yarn nx", bun: "bunx nx", npm: "npx nx" };
var LOCKFILES = [
  ["pnpm", ["pnpm-lock.yaml"]],
  ["yarn", ["yarn.lock"]],
  ["bun", ["bun.lock", "bun.lockb"]],
  ["npm", ["package-lock.json"]]
];
function detectRunner(root, setting) {
  if (setting !== void 0 && setting !== "auto") {
    const command2 = RUNNERS[setting];
    if (!command2) throw new Error(`Unknown runner setting: ${String(setting)}`);
    return { command: command2 };
  }
  const found = LOCKFILES.filter(([, files]) => files.some((f) => existsSync3(join5(root, f))));
  const command = RUNNERS[found[0]?.[0] ?? "npm"];
  return found.length > 1 ? { command, notice: `Several lockfiles found; using ${command}` } : { command };
}

// src/worker/terminals.ts
var TOO_LARGE = "The record of opened terminals would be larger than 256 KiB; close the Nx terminals";
var startedNx = (error) => error.started === true;
var ID_ROOM2 = 1024;
var isOpened = (value) => isTask(value) && typeof value.terminalId === "string" && typeof value.workspaceId === "string";
function createTerminals(host) {
  const queue = serial();
  async function records() {
    const value = await host.read("terminals");
    if (value === null || value === void 0) return [];
    if (Array.isArray(value) && value.every(isOpened)) return value;
    throw new Error("The record of opened terminals is not readable; it was left as it is");
  }
  async function close(terminalId, signal, guard2) {
    const known = (await records()).some((record) => record.terminalId === terminalId);
    signal?.throwIfAborted();
    if (!known) throw new Error("Nx Runner did not open this terminal");
    let closed = true;
    try {
      guard2?.();
      await host.closeTerminal(terminalId);
    } catch (error) {
      if (error.code !== "action_failed") throw error;
      host.log(`terminals: dropping ${terminalId}: ${error.message}`);
      closed = false;
    }
    const rest = (await records()).filter((record) => record.terminalId !== terminalId);
    await host.write("terminals", rest);
    return closed;
  }
  async function focus(terminalId) {
    let message2;
    try {
      if ((await host.focusTerminal(terminalId)).focused) return { ok: true };
      message2 = "Orca did not move focus to the new terminal";
    } catch (error) {
      message2 = error.message;
    }
    host.log(`terminals: focus of ${terminalId} failed: ${message2}`);
    return { ok: false, message: message2 };
  }
  const open = (workspaceId, task, { command, title }, reuse, signal, guard2, current) => queue(async () => {
    signal?.throwIfAborted();
    guard2?.();
    const before = await records();
    const stale = before.filter(
      (record) => reuse && record.workspaceId === workspaceId && sameTask(record, task)
    );
    const next = [
      ...before.filter((record) => !stale.includes(record)),
      { ...task, terminalId: "x".repeat(ID_ROOM2), workspaceId }
    ];
    if (size(next) > VALUE_LIMIT) throw new Error(TOO_LARGE);
    for (const record of stale) await close(record.terminalId, signal, guard2);
    signal?.throwIfAborted();
    guard2?.();
    const { terminalId } = await host.createTerminal({ workspaceId, title, command });
    host.renameTerminal(terminalId, title);
    try {
      const written = [...await records(), { ...task, terminalId, workspaceId }];
      if (size(written) > VALUE_LIMIT) {
        throw new Error(`${TOO_LARGE}. Nx already runs in the new terminal`);
      }
      await host.write("terminals", written);
      const stillCurrent = await current?.();
      if (stillCurrent && !stillCurrent()) {
        const message2 = "Focus was not moved: the workspace is off or no longer in view";
        host.log(`terminals: focus of ${terminalId} skipped: ${message2}`);
        return { terminalId, focus: { ok: false, message: message2 } };
      }
      return { terminalId, focus: await focus(terminalId) };
    } catch (error) {
      throw Object.assign(error, { started: true });
    }
  });
  const closeAll = (allowed) => queue(async () => {
    let closed = 0;
    for (const { terminalId, workspaceId } of await records()) {
      if (!await allowed(workspaceId)) continue;
      if (await close(terminalId)) closed++;
    }
    return closed;
  });
  async function drop(before, gone) {
    const dropped = before.filter(gone);
    if (dropped.length === 0) return;
    await host.write(
      "terminals",
      before.filter((record) => !gone(record))
    );
    host.log(`terminals: forgot closed ${dropped.map((record) => record.terminalId).join(", ")}`);
  }
  const forget = (workspaceId, alive) => queue(async () => {
    const before = await records();
    if (!before.some((record) => record.workspaceId === workspaceId)) return;
    const ids = await alive();
    if (!ids) return;
    await drop(
      before,
      (record) => record.workspaceId === workspaceId && !ids.has(record.terminalId)
    );
  });
  const forgetUnlisted = () => queue(async () => {
    const before = await records();
    if (before.length === 0) return;
    const { workspaces, truncated } = await host.listWorkspaces();
    if (truncated || workspaces.length === 0) return;
    const listed2 = new Set(workspaces.map(({ id }) => id));
    await drop(before, (record) => !listed2.has(record.workspaceId));
  });
  return { open, close, closeAll, forget, forgetUnlisted };
}

// src/worker/main.ts
var NX_WAIT_MS = 1e5;
var field = (input, key) => input?.[key];
function text2(input, key) {
  const value = field(input, key);
  if (typeof value !== "string") throw coded2("invalid_params", `${key} must be text`);
  return value;
}
function taskOf(input) {
  if (!isTask(input)) {
    throw coded2("invalid_params", "project, target and configuration must be text");
  }
  const { project, target, configuration } = input;
  return { project, target, ...configuration !== void 0 && { configuration } };
}
function requestOf(input) {
  const request = field(input, "request");
  if (!isMultiRequest(request)) {
    throw coded2("invalid_params", "request must be a run-many or affected request");
  }
  return canonical(request);
}
function genRequestOf(input) {
  const request = field(input, "request");
  if (!isGenRequest(request)) {
    throw coded2("invalid_params", "request must be a generator and its options");
  }
  return request;
}
function genDraftOf(draft) {
  const read = (key) => field(draft, key);
  const [generator, step, values, parent, folder, showDeprecated] = [
    "generator",
    "step",
    "values",
    "parent",
    "folder",
    "showDeprecated"
  ].map(read);
  if (typeof generator !== "string" || typeof step !== "string" || typeof folder !== "string" || typeof showDeprecated !== "boolean" || !(parent === void 0 || typeof parent === "string") || typeof values !== "object" || values === null || Array.isArray(values) || !Object.values(values).every((v) => typeof v === "string" || typeof v === "boolean") || Buffer.byteLength(JSON.stringify(draft)) > VALUE_LIMIT) {
    throw coded2("invalid_params", "draft must be the state of a generator form");
  }
  return {
    generator,
    step,
    values,
    ...parent !== void 0 && { parent },
    folder,
    showDeprecated
  };
}
function switchOf(input) {
  const on = field(input, "on");
  if (typeof on !== "boolean") throw coded2("invalid_params", "on must be true or false");
  return on;
}
var REFUSALS = /* @__PURE__ */ new Set([
  "Name not supported",
  "Name not allowed",
  "Runs at once must be a number from 1 to 64",
  "Too many items; narrow the selection",
  "Two targets give one Nx task; narrow the selection"
]);
var GRAPH_ANSWER_LIMIT = 256 * 1024;
async function within(work, ms = NX_WAIT_MS) {
  let timer;
  const late = new Promise((_, reject) => {
    const error = coded2("timeout", STILL_WORKING);
    timer = setTimeout(() => reject(error), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
var GEN_REFUSALS = /* @__PURE__ */ new Set([
  "Name not supported",
  "Character not supported",
  "Too many items; narrow the selection",
  "Option not supported",
  "Required option missing",
  "Whole numbers only"
]);
var DRY_RUN_MAX_SEC = 90;
var DRY_RUN_DEADLINE_MS = 11e4;
var listed = (projects, name) => projects.includes(name) && !name.startsWith("-");
var namesAll = (latest, projects) => projects !== "all" && !latest.typed && latest.projects.every((name) => projects.includes(name));
function start(host, deps) {
  const store = createStore(host, async (scope) => {
    return remote.switchKey(scope) ?? deps.projectKey(scope);
  });
  const terminals = createTerminals(host);
  const sessions = createSessions(host);
  const discovery = createDiscovery(host, store, sessions, deps);
  const remote = createRemote(host, store, sessions, deps.orca);
  const isRemote = (scope) => scope.startsWith("runtime:");
  async function focus() {
    const found = await focusedWorkspace(host);
    if (found.workspaceId) remote.reopened(found.workspaceId);
    if (found.message !== void 0) return { ...found, enabled: null };
    const scope = scopeOf(found.workspace);
    if (isRemote(scope)) await remote.stored(found.workspace.id);
    const { on, problem } = await store.readEnabled(scope);
    if (!on) return { ...found, enabled: false, problem };
    if (isRemote(scope)) return { ...found, enabled: true };
    try {
      deps.locateNx(found.workspace.path);
    } catch (error) {
      return { ...found, enabled: true, message: error.message };
    }
    return { ...found, enabled: true };
  }
  async function graphAnswer(name, work) {
    try {
      const answer = await within(work);
      if (Buffer.byteLength(JSON.stringify(answer)) <= GRAPH_ANSWER_LIMIT) return answer;
      throw new Error("The project graph is too large to show (over 256 KiB)");
    } catch (error) {
      const { code } = error;
      if (code === "off" || code === "timeout") throw error;
      const message2 = error instanceof NxError && error.reason === "exit" && error.tail || error.message;
      host.log(`${name}: failed: ${message2}`);
      return { error: message2 };
    }
  }
  async function requireOn(path) {
    if (!(await store.readEnabled(path)).on) throw coded2("off", OFF);
  }
  function inSession(input, context) {
    const session = sessions.get(text2(input, "sessionId"));
    sessions.watch(session, context.signal);
    return session;
  }
  function workspaceOf(input, context) {
    const session = inSession(input, context);
    if (!session.workspace) throw new Error(session.message);
    return session.workspace;
  }
  async function liveWorkspace(input, context) {
    const workspace = workspaceOf(input, context);
    const scope = scopeOf(workspace);
    await requireOn(scope);
    return { ...workspace, scope };
  }
  function localOnly(input, context) {
    const workspace = workspaceOf(input, context);
    if (isRemote(scopeOf(workspace))) throw new Error(REMOTE_ONLY_LOCAL);
    return workspace;
  }
  async function liveLocal(input, context) {
    const workspace = localOnly(input, context);
    await requireOn(workspace.path);
    return workspace;
  }
  const refresh = (workspace) => {
    const scope = scopeOf(workspace);
    const work = isRemote(scope) ? remote.refresh(workspace.id, scope) : discovery.projects(scope);
    work.catch((error) => host.log(`refresh: ${error.message}`));
  };
  const latestProjects = async (path) => (await store.readCache(path))?.projects ?? await discovery.projects(path);
  const settingWrites = serial();
  const recentLimit = async () => Number(await effective(host, "recentLimit"));
  async function run(workspace, task, signal) {
    const refused = { error: "Name not supported" };
    const path = scopeOf(workspace);
    const latest = await within(
      (async () => {
        const known2 = isRemote(path) ? await remote.runnable(path) : void 0;
        if (known2?.typed) return { projects: [], detail: void 0, typed: true, exact: true };
        const projects = known2 ? known2.cache?.projects ?? [] : await latestProjects(path);
        if (!listed(projects, task.project)) return void 0;
        const detail = isRemote(path) ? await remote.project(workspace.id, path, task.project) : await discovery.project(path, task.project);
        return { projects, detail, exact: isRemote(path) };
      })()
    );
    if (!latest) return refused;
    const { runner, shell } = await tools(path);
    let built;
    try {
      built = buildCommand(task, latest, runner, shell);
    } catch (error) {
      if (error.message !== refused.error) throw error;
      return refused;
    }
    const { project, target, configuration } = task;
    const wanted = { projects: [project], targets: [target], configuration };
    const recheck = isRemote(path) ? () => remote.recheck(path, wanted) : void 0;
    const { terminalId, focus: focus2 } = await openTerminal(workspace, task, built, signal, recheck);
    await store.addRun(path, task, await recentLimit());
    return { terminalId, command: built.command, focus: focus2 };
  }
  async function tools(path) {
    if (isRemote(path)) return remoteTools(path);
    return {
      runner: detectRunner(path, await effective(host, "runner")).command,
      shell: resolveShell(await effective(host, "shell"), process.platform)
    };
  }
  async function namedRunner() {
    const setting = await effective(host, "runner");
    return setting === "auto" ? void 0 : setting;
  }
  async function remoteTools(scope) {
    const named = await namedRunner();
    const cache = await remote.readCache(scope);
    if (!named && (!cache || cache.failed)) {
      throw new Error("Set the runner in Settings for this workspace");
    }
    const { command } = detectRunner(scope, named ?? cache?.pm ?? "npm");
    return { runner: command, shell: "posix" };
  }
  async function openTerminal(workspace, task, built, signal, guard2) {
    const path = scopeOf(workspace);
    const reuse = await effective(host, "reuseTerminal") !== false;
    const stillOn = () => {
      if (!store.isOn(path)) throw coded2("off", OFF);
      guard2?.();
    };
    if (isRemote(path)) {
      const link = await remote.linked(workspace.id, path);
      return remote.open(link, task, built, reuse, () => {
        signal?.throwIfAborted();
        stillOn();
      });
    }
    const current = async () => {
      const viewed = (await host.readContext())?.workspaceId;
      return () => viewed === workspace.id && store.isOn(path);
    };
    return terminals.open(workspace.id, task, built, reuse, signal, stillOn, current);
  }
  async function selected(path, needed) {
    if (!isRemote(path)) return within(discovery.selection(path, needed));
    const { cache, typed } = await remote.runnable(path);
    return { projects: cache?.projects ?? [], details: cache?.details ?? {}, typed, exact: true };
  }
  async function prepare(path, request) {
    const affected = request.mode === "affected";
    const { projects } = request;
    const needed = affected || projects === "all" ? void 0 : projects;
    const latest = await selected(path, needed);
    const { runner, shell } = await tools(path);
    try {
      const preview = (affected ? buildAffected : buildRunMany)(request, latest, runner, shell);
      const all = namesAll(latest, projects);
      return { preview, request: all ? { ...request, projects: "all" } : request };
    } catch (error) {
      const { message: message2 } = error;
      if (!REFUSALS.has(message2)) throw error;
      return { error: message2 };
    }
  }
  async function startMany(workspace, { preview, request }, signal) {
    const record = { project: "*", target: recordKey(request) };
    const path = scopeOf(workspace);
    const { mode, targets, configuration } = request;
    const projects = mode === "affected" || request.projects === "all" ? void 0 : request.projects;
    const wanted = { projects, targets, configuration };
    const recheck = isRemote(path) ? () => remote.recheck(path, wanted) : void 0;
    const opened = await openTerminal(workspace, record, preview, signal, recheck);
    try {
      await store.addManyRun(path, request, await recentLimit());
    } catch (error) {
      const { message: message2 } = error;
      throw new Error(`Nx started in its terminal, but the run was not saved: ${message2}`);
    }
    return { ...opened, command: preview.command };
  }
  const drafts = /* @__PURE__ */ new Map();
  async function catalogue(path, waitMs) {
    const { projects, details } = await within(discovery.selection(path), waitMs);
    const roots = Object.values(details).map((project) => project.root);
    return { ...await listGenerators(path, roots), projects, roots };
  }
  async function prepareGen(path, request, waitMs) {
    const listing = await catalogue(path, waitMs);
    const entry = listing.generators.find((generator) => generator.id === request.generator);
    if (!entry) return { error: "Name not supported" };
    const { fields } = toForm(await loadSchema(entry));
    const latest = {
      generators: listing.generators.map((generator) => generator.id),
      projects: listing.projects,
      fields
    };
    const { runner, shell } = await tools(path);
    try {
      const built = buildGenerate(request, latest, runner, shell);
      return {
        built,
        args: genArgs(request, latest, shell),
        key: dryRunKey(request, built.command)
      };
    } catch (error) {
      const { message: message2 } = error;
      if (!GEN_REFUSALS.has(message2)) throw error;
      return { error: message2 };
    }
  }
  const dryKeys = /* @__PURE__ */ new Map();
  const dryKeyOf = (path, sessionId) => `${path}\0${sessionId}`;
  const switchOffs = /* @__PURE__ */ new Map();
  const forgetDryRuns = (path) => {
    switchOffs.set(path, (switchOffs.get(path) ?? 0) + 1);
    for (const key of dryKeys.keys()) if (key.startsWith(`${path}\0`)) dryKeys.delete(key);
  };
  const dryRunning = /* @__PURE__ */ new Set();
  async function dryRun(path, args, offs, deadline, limitSec) {
    let seconds = Math.min(limitSec, DRY_RUN_MAX_SEC);
    host.log("nx g --dry-run: start");
    const late = () => {
      seconds = limitSec;
      return new NxError("timeout", "No time was left for the dry run");
    };
    let spawned = false;
    let gaveUp = false;
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => {
        gaveUp = !spawned;
        if (gaveUp) reject(late());
      }, deadline - Date.now());
    });
    try {
      const queued = discovery.once(path, `gen-dry-run:${deadline}`, async (started) => {
        const { run: run2, warned } = await discovery.nx(path, started);
        if (switchOffs.get(path) !== offs) return void 0;
        const timeoutMs = Math.min(seconds * 1e3, deadline - Date.now());
        if (gaveUp || timeoutMs <= 0) throw late();
        if (timeoutMs < seconds * 1e3) seconds = Math.ceil(timeoutMs / 1e3);
        spawned = true;
        const output = await run2(...args, "--dry-run", "--no-interactive", {
          env: { NX_DRY_RUN: "true", NX_INTERACTIVE: "false" },
          timeoutMs
        });
        return { stdout: output, notes: warned() };
      });
      const ran = await Promise.race([queued, expired]);
      if (!ran) return { error: "changed" };
      const parsed = parseChanges(ran.stdout);
      host.log(`nx g --dry-run: exit 0, ${parsed.changes.length + parsed.more} changes`);
      return { ok: true, ...parsed, stderr: ran.notes };
    } catch (error) {
      if (error.code === "off" || !(await store.readEnabled(path)).on) {
        throw coded2("off", OFF);
      }
      const failed = dryRunFailure(error, seconds);
      if (!failed) throw error;
      host.log(`nx g --dry-run: exited with an error: ${error.message}`);
      return failed;
    } finally {
      clearTimeout(timer);
    }
  }
  async function known(path) {
    const { command, notice: notice2 } = detectRunner(path, await effective(host, "runner"));
    const cache = await store.readCache(path);
    return {
      projects: cache?.projects ?? [],
      cached: cache !== void 0,
      runner: command,
      notice: notice2
    };
  }
  async function noList(scope, on) {
    const runner = on && await namedRunner() ? (await remoteTools(scope)).runner : "";
    return { projects: [], cached: false, runner, remote: { linked: true } };
  }
  async function knownRemote(scope, on) {
    const cache = on ? await remote.readCache(scope) : void 0;
    if (!cache) return noList(scope, on);
    const { projects, at, namesOnly, failed, lockfiles, defaultBase: defaultBase2 } = cache;
    const auto = !await namedRunner();
    const runner = auto && failed ? "" : (await remoteTools(scope)).runner;
    const several = runner && auto && lockfiles > 1;
    return {
      projects,
      cached: true,
      runner,
      ...several && { notice: `Several lockfiles found; using ${runner}` },
      // A failed Refresh leaves no default base: it is typed.
      ...!failed && { defaultBase: defaultBase2 },
      remote: { linked: true, at, namesOnly, failed }
    };
  }
  async function affectedRefs(path, signal) {
    const { base, problem } = defaultBase(path);
    if (problem) host.log(`nx.open: ${problem}`);
    const refs = await branches(path, signal).catch((error) => {
      host.log(`nx.open: branches: ${error.message}`);
      return [];
    });
    return { problem, answer: { defaultBase: base, ...refs.length > 0 && { refs } } };
  }
  async function openView(found, signal) {
    const empty = { projects: [], cached: false, runner: "" };
    if (found.message === UNLISTED && found.workspaceId) {
      const workspace2 = { id: found.workspaceId, path: "", hostId: "runtime:" };
      const stored = { ...empty, remote: { linked: false } };
      return { workspace: workspace2, owned: workspace2, enabled: false, stored };
    }
    const { workspace, enabled } = found;
    const owned = enabled === null ? void 0 : workspace ?? void 0;
    const base = { workspace, owned, enabled };
    if (found.message !== void 0) return { ...base, stored: empty };
    const scope = scopeOf(found.workspace);
    if (isRemote(scope)) return { ...base, stored: await knownRemote(scope, enabled === true) };
    if (!enabled) return { ...base, stored: empty };
    const { path } = found.workspace;
    const affected = await affectedRefs(path, signal);
    return { ...base, stored: await known(path), affected, local: found.workspace };
  }
  const handlers = {
    "nx.open": async (_input, context) => {
      const found = await focus();
      terminals.forgetUnlisted().catch((error) => host.log(`nx.open: prune: ${error.message}`));
      const { workspaceId, message: message2 } = found;
      const view = await openView(found, context.signal);
      const { enabled, affected, local } = view;
      const { notice: notice2, ...stored } = view.stored;
      const session = sessions.open(
        { panelId: context.panel.id, workspaceId, workspace: view.owned, message: message2 },
        context.signal
      );
      if (local) setImmediate(() => refresh(local));
      const values = await host.readSettings();
      const fixes = enabled === true ? repairs(values) : [];
      const accent = accentOf(values);
      const lines = enabled === false ? [OFF, "problem" in found ? found.problem : void 0] : [message2, notice2, affected?.problem, ...fixes];
      const notices = lines.filter(Boolean).join("\n");
      return {
        sessionId: session.id,
        workspace: view.workspace,
        ...stored,
        enabled,
        ...accent && { accent },
        ...affected?.answer,
        ...notices && { notice: notices }
      };
    },
    "nx.project": async (input, context) => {
      const { id, scope: path } = await liveWorkspace(input, context);
      const name = text2(input, "name");
      if (isRemote(path)) {
        const detail = await within(remote.project(id, path, name));
        if (!detail) throw coded2("invalid_params", "Name not supported");
        return detail;
      }
      return within(
        (async () => {
          if (!listed(await latestProjects(path), name)) {
            throw coded2("invalid_params", "Name not supported");
          }
          return discovery.project(path, name);
        })()
      );
    },
    "nx.targets": async (input, context) => {
      const { scope: path } = await liveWorkspace(input, context);
      if (isRemote(path)) return { details: (await remote.readCache(path))?.details ?? {} };
      return { details: await discovery.details(path) };
    },
    "nx.refresh": async (input, context) => {
      refresh(await liveWorkspace(input, context));
      return { ok: true };
    },
    "nx.graph": async (input, context) => {
      const { path } = await liveLocal(input, context);
      return graphAnswer(
        "nx.graph",
        discovery.graph(path).then(({ names, edges }) => ({
          names,
          edges: edges ?? [],
          noData: edges === null
        }))
      );
    },
    "nx.affected": async (input, context) => {
      const { path } = await liveLocal(input, context);
      const refs = async () => {
        const base = checkedRef(field(input, "base"));
        const head = field(input, "head") ?? "";
        return discovery.affected(path, base, head === "" ? "" : checkedRef(head));
      };
      return graphAnswer(
        "nx.affected",
        refs().then((names) => ({ names }))
      );
    },
    "nx.run": async (input, context) => {
      const task = taskOf(input);
      return run(await liveWorkspace(input, context), task, context.signal);
    },
    "nx.preview": async (input, context) => {
      const request = requestOf(input);
      const { scope } = await liveWorkspace(input, context);
      const prepared = await prepare(scope, request);
      return "error" in prepared ? prepared : prepared.preview;
    },
    "nx.runMany": async (input, context) => {
      const request = requestOf(input);
      const command = text2(input, "command");
      const workspace = await liveWorkspace(input, context);
      const prepared = await prepare(workspace.scope, request);
      if ("error" in prepared) return prepared;
      if (prepared.preview.command !== command) {
        return { error: "changed", preview: prepared.preview };
      }
      return startMany(workspace, prepared, context.signal);
    },
    "nx.favouriteMany": async (input, context) => {
      const request = requestOf(input);
      const on = switchOf(input);
      const { scope: path } = await liveWorkspace(input, context);
      return { favourites: await store.setManyFavourite(path, request, on) };
    },
    "nx.favouriteGen": async (input, context) => {
      const request = genRequestOf(input);
      const on = switchOf(input);
      const { path } = await liveLocal(input, context);
      return { favourites: await store.setGenFavourite(path, request, on) };
    },
    "nx.favourite": async (input, context) => {
      const task = taskOf(input);
      const on = switchOf(input);
      const { scope: path } = await liveWorkspace(input, context);
      return { favourites: await store.setFavourite(path, task, on) };
    },
    "nx.lists": async (input, context) => {
      const { scope: path } = await liveWorkspace(input, context);
      const { recent, favourites } = await store.readLists(path);
      const limit = await recentLimit();
      const many = await store.readMany(path).then(
        (found) => ({ recent: found.recent, favourites: found.favourites }),
        (error) => {
          host.log(`nx.lists: ${error.message}`);
          return { recent: [], favourites: [], problem: error.message };
        }
      );
      const gen = await store.readGen(path).then(
        (found) => ({ recent: found.recent, favourites: found.favourites }),
        (error) => {
          host.log(`nx.lists: ${error.message}`);
          return { recent: [], favourites: [], problem: error.message };
        }
      );
      const newest = [...recent, ...many.recent, ...gen.recent].sort((a, b) => b.at - a.at).slice(0, limit);
      const shown = new Set(newest);
      return {
        recent: recent.filter((entry) => shown.has(entry)),
        favourites,
        many: { ...many, recent: many.recent.filter((entry) => shown.has(entry)) },
        gen: { ...gen, recent: gen.recent.filter((entry) => shown.has(entry)) }
      };
    },
    "nx.generators": async (input, context) => {
      const { path } = await liveLocal(input, context);
      const { generators, notes } = await catalogue(path);
      return { generators: generators.map(({ schemaPath: _path, ...info }) => info), notes };
    },
    "nx.generatorSchema": async (input, context) => {
      const id = text2(input, "id");
      const { path } = await liveLocal(input, context);
      const { generators, roots } = await catalogue(path);
      const entry = generators.find((generator) => generator.id === id);
      if (!entry) return { error: "Name not supported" };
      const form = toForm(await loadSchema(entry));
      const asks = form.fields.some((each) => each.name === "directory" && each.kind === "text");
      return asks ? { ...form, directories: directoriesOf(roots) } : form;
    },
    "nx.genDryRun": async (input, context) => {
      const request = genRequestOf(input);
      const begun = Date.now();
      const { path } = await liveLocal(input, context);
      if (dryRunning.has(path)) return { error: "busy" };
      dryRunning.add(path);
      const slot = dryKeyOf(path, text2(input, "sessionId"));
      const offs = switchOffs.get(path);
      let limitMs = DRY_RUN_DEADLINE_MS;
      try {
        dryKeys.set(slot, { key: "" });
        const left = () => begun + limitMs - Date.now();
        const prepared = await (async () => {
          const setting = await within(effective(host, "discoveryTimeoutSec"), left());
          limitMs = Math.min(Number(setting) * 1e3, DRY_RUN_DEADLINE_MS);
          return within(prepareGen(path, request, left()), left());
        })().catch((error) => {
          if (error.message !== STILL_WORKING) throw error;
          host.log("nx g --dry-run: the preparation outlasted the deadline");
          return dryRunFailure(
            new NxError("timeout", error.message),
            limitMs / 1e3
          );
        });
        if ("ok" in prepared || "error" in prepared) return prepared;
        const result = await dryRun(path, prepared.args, offs, begun + limitMs, limitMs / 1e3);
        if ("error" in result || !result.ok) return result;
        if (switchOffs.get(path) !== offs) return { error: "changed" };
        dryKeys.set(slot, { key: prepared.key });
        return { ...result, key: prepared.key };
      } finally {
        dryRunning.delete(path);
      }
    },
    "nx.generate": async (input, context) => {
      const request = genRequestOf(input);
      text2(input, "key");
      const workspace = await liveLocal(input, context);
      const { path } = workspace;
      const prepared = await prepareGen(path, request);
      if ("error" in prepared) return prepared;
      const slot = dryKeyOf(path, text2(input, "sessionId"));
      if (dryKeys.get(slot)?.key !== prepared.key) return { error: "changed" };
      const claim = { key: "" };
      dryKeys.set(slot, claim);
      const overtaken = new Error("The dry run of this Generate was replaced");
      const claimed = () => {
        if (dryKeys.get(slot) !== claim) throw overtaken;
      };
      let opened;
      try {
        const record = { project: "*", target: genKey(request) };
        opened = await openTerminal(workspace, record, prepared.built, context.signal, claimed);
      } catch (error) {
        if (error === overtaken) return { error: "changed" };
        if (!startedNx(error) && store.isOn(path) && dryKeys.get(slot) === claim) {
          dryKeys.set(slot, { key: prepared.key });
        }
        if (startedNx(error)) throw new Error(`${STARTED_UNSAVED}: ${error.message}`);
        throw error;
      }
      try {
        await store.addGenRun(path, request, await recentLimit());
      } catch (error) {
        const { message: message2 } = error;
        throw new Error(`${STARTED_UNSAVED}: ${message2}`);
      }
      return { ...opened, command: prepared.built.command };
    },
    "nx.genDraft": async (input, context) => {
      const { path } = localOnly(input, context);
      const sent = field(input, "draft");
      if (sent === void 0) {
        const draft2 = drafts.get(path);
        return draft2 ? { draft: draft2 } : {};
      }
      const draft = genDraftOf(sent);
      if (draft.generator) drafts.set(path, draft);
      else drafts.delete(path);
      return {};
    },
    "nx.closeTerminals": async (input, context) => {
      const session = inSession(input, context);
      if (!session.workspace) throw new Error(session.message);
      await requireOn(scopeOf(session.workspace));
      const { workspaces } = await host.listWorkspaces();
      const allowed = async (workspaceId) => {
        const row = workspaces.find((candidate) => candidate.id === workspaceId);
        return row !== void 0 && (await store.readEnabled(row.path)).on;
      };
      const onServer = async (workspaceId) => {
        const link = await remote.stored(workspaceId);
        const hostId2 = `runtime:${link?.environmentId}`;
        return !!link && (await store.readEnabled(scopeOf({ hostId: hostId2, path: link.path }))).on;
      };
      const local = await terminals.closeAll(allowed);
      return { closed: local + await remote.closeAll(onServer) };
    },
    "nx.ping": async (input, context) => {
      const session = inSession(input, context);
      sessions.ping(session);
      const focused = (await host.readContext())?.workspaceId ?? null;
      return { current: focused === session.workspaceId };
    },
    "nx.enable": async (input, context) => {
      const on = switchOf(input);
      const session = inSession(input, context);
      let workspace = workspaceOf(input, context);
      if (!on && !workspace.path) return { enabled: false };
      const shown = workspace.path ? scopeOf(workspace) : void 0;
      const link = on && isRemote(scopeOf(workspace)) ? await remote.linked(workspace.id, shown) : void 0;
      if (link) {
        const hostId2 = `runtime:${link.environmentId}`;
        workspace = { ...workspace, path: link.path, hostId: hostId2 };
        session.workspace = workspace;
      }
      const path = scopeOf(workspace);
      await store.setEnabled(path, on);
      if (!on) {
        for (const shared of store.sharing(path)) {
          discovery.off(shared);
          remote.off(shared);
          forgetDryRuns(shared);
        }
      }
      if (link) await remote.sweep(link.environmentId);
      return { enabled: on };
    },
    "nx.settings": async (input, context) => {
      await liveWorkspace(input, context);
      const stored = await host.readSettings();
      const values = Object.fromEntries(
        RULES.map((rule) => [rule.key, usable(rule, stored[rule.key]).value])
      );
      return { values, rules: RULES, enabled: true };
    },
    "nx.setting": async (input, context) => {
      const { scope: path } = await liveWorkspace(input, context);
      const key = text2(input, "key");
      const value = validate(key, field(input, "value"));
      return settingWrites(async () => {
        await requireOn(path);
        await host.setSetting(key, value);
        return { key, value: await host.setting(key) };
      });
    },
    // Proves from inside the worker which Node runs the workspace's Nx.
    "nx.diag": async () => {
      const found = await focus();
      if (found.message !== void 0) throw new Error(found.message);
      if (isRemote(scopeOf(found.workspace))) throw new Error(REMOTE_ONLY_LOCAL);
      if (!found.enabled) throw coded2("off", OFF);
      const { path } = found.workspace;
      return discovery.once(path, "diag", async () => {
        const { node, run: nx } = await discovery.nx(path);
        const version = await nx("--version");
        const nxVersion = /Local: v(\S+)/.exec(version)?.[1];
        if (!nxVersion) throw new Error(`Nx printed no local version: ${version.slice(0, 200)}`);
        const projects = parseProjects(await nx("show", "projects", "--json"));
        host.log(`nx.diag: Nx listed ${projects.length} projects`);
        return {
          nodePath: node.path,
          nodeVersion: node.version,
          nxVersion,
          platform: process.platform,
          shell: resolveShell(await effective(host, "shell"), process.platform)
        };
      });
    }
  };
  const commandHandlers = {
    "nx.rerunLast": async () => {
      const found = await focus();
      if (found.message !== void 0) return found.message;
      if (!found.enabled) return OFF_COMMAND;
      const { workspace } = found;
      const scope = scopeOf(workspace);
      const last = await store.newest(scope);
      if (!last) return "No task to rerun in this workspace";
      let answer;
      let name;
      if ("task" in last) {
        const { project, target, configuration } = last.task;
        answer = await run(workspace, last.task);
        name = `nx ${[project, target, configuration].filter(Boolean).join(":")}`;
      } else {
        const prepared = await prepare(scope, last.multi);
        if ("error" in prepared) return prepared.error;
        answer = await startMany(workspace, prepared);
        name = `nx ${last.multi.mode} ${last.multi.targets.join(",")}`;
      }
      if ("error" in answer) return answer.error;
      const started = `Started ${name}`;
      if (answer.focus.ok) return started;
      const why = isRemote(scope) ? "" : "Focus failed: ";
      return `${started}. ${why}${answer.focus.message}`;
    },
    "nx.refresh": async () => {
      const found = await focus();
      if (found.message !== void 0) return found.message;
      if (!found.enabled) return OFF_COMMAND;
      refresh(found.workspace);
      return "Refreshing Nx projects";
    }
  };
  async function openTerminals(workspaceId) {
    const { workspaces } = await host.listWorkspaces();
    const row = workspaces.find((candidate) => candidate.id === workspaceId);
    if (!row || !(await store.readEnabled(row.path)).on || !store.isOn(row.path)) return void 0;
    const { terminals: found, truncated } = await host.listTerminals(workspaceId);
    if (truncated || found.length === 0 || !store.isOn(row.path)) return void 0;
    return new Set(found.map(({ id }) => id));
  }
  const eventHandlers = {
    "workspace.changed": async ({ context }) => {
      await terminals.forgetUnlisted();
      const workspaceId = context?.workspaceId;
      if (!workspaceId) return;
      await terminals.forget(workspaceId, () => openTerminals(workspaceId));
    },
    "workspace.removed": async (event) => {
      await terminals.forget(event.workspaceListId ?? event.workspaceId, async () => /* @__PURE__ */ new Set());
      await terminals.forgetUnlisted();
    }
  };
  const logged = (name, handler) => async (...args) => {
    const quiet = name === "nx.ping";
    if (!quiet) host.log(`${name}: start`);
    try {
      const answer = await handler(...args);
      if (!quiet) host.log(`${name}: done`);
      return answer;
    } catch (error) {
      host.log(`${name}: failed: ${error.message}`);
      throw error;
    }
  };
  const wrap = (kind, table) => Object.fromEntries(
    Object.entries(table).map(([name, handler]) => [name, logged(kind + name, handler)])
  );
  return {
    requests: wrap("", handlers),
    commands: wrap("command ", commandHandlers),
    events: wrap("event ", eventHandlers),
    stop: discovery.stop
  };
}
var active;
function activate(unguarded) {
  const orca = guard(unguarded);
  active = start(orcaHost(orca), {
    runNx,
    locateNx,
    findNode,
    untracked: untrackedNx,
    // scripts/build.mjs copies the preload next to the bundled worker.
    watchdog: fileURLToPath(new URL("./watchdog.cjs", import.meta.url)),
    projectKey,
    orca: execFile4
  });
  for (const [name, handler] of Object.entries(active.requests)) orca.panels.handle(name, handler);
  for (const [id, handler] of Object.entries(active.commands)) orca.commands.register(id, handler);
  orca.events.on("workspace.changed", active.events["workspace.changed"]);
  orca.events.on("workspace.removed", active.events["workspace.removed"]);
}
function deactivate() {
  active?.stop();
}
export {
  deactivate,
  activate as default,
  start
};
