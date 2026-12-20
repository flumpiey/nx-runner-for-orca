# Nx Runner

Nx Runner lists the projects and targets that your workspace's own Nx reports, in a panel in the Orca sidebar. Click Run, or type `project:target` and press Enter, and the target starts in a new Orca terminal titled with the task.

The panel keeps your favourites and the last 20 runs for each workspace. It follows the workspace you focus, so you never pick a repo twice.

Nx Runner stays off in a project until you click "Enable Nx Runner here". An off project starts no Nx process.

Not made by or affiliated with Nx or Nrwl.

It needs Nx 19 or later and a local workspace or a workspace of a paired Orca server (see
Remote workspaces). It does not support SSH workspaces; there the Graph tab only says that the
graph is for local workspaces.
Tested on Nx 24.1.0; Nx 19 to 24.0 are supported in principle but not yet verified.

## Tabs

The panel has five tabs.

- Tasks: the projects and their targets, with Run, favourites, recent runs and the `project:target` filter.
- Run: `nx run-many` and `nx affected` over several projects.
- Generate: an Nx generator, with a dry run first. Local workspaces only.
- Graph: the project dependency graph. Local workspaces only.
- Settings: the settings, each with a reset, and the switch that turns Nx Runner on for the project.

While Nx Runner is off for a project, every tab shows the off state and the switch. Nothing runs
until you turn it on.

## Install from the public mirror

The mirror holds the built plugin, so it needs no build step.

```sh
git clone https://github.com/flumpiey/nx-runner-for-orca.git
orca plugin dev load nx-runner-for-orca
```

`orca plugin dev load` asks for approval. Read the approval note under "Install and develop" first.

## Install and develop

```sh
pnpm install
pnpm run build
orca plugin dev load .
```

`orca plugin dev load .` asks for approval. Approve only when the list is exactly the five
capabilities `settings:own`, `storage:own`, `workspace:read`, `workspace:write` and
`terminal:send`, plus the trusted worker. Orca describes `workspace:write` more broadly than the
plugin uses it. The plugin uses it only to call `terminal.focus` (see Capabilities).

## What is new

- Discovery loads all project targets with one Nx call. It no longer starts one Nx process for each project.
- Nx Runner is off in each project until you click "Enable Nx Runner here". The switch covers every
  workspace (git worktree) of the project. An off project
  starts no Nx process and the commands answer that Nx Runner is off. The choice is stored for each
  workspace. A workspace that you used before this version is off until you enable it.
- A Settings tab next to the Tasks tab shows the settings, each with a reset, and the enable switch. Each edit is
  checked, and a refused value keeps the old value and shows the real message.
- The title of each terminal that a run opens starts with a lightning symbol and a space. The rest
  of the title is `nx <project>:<target>`, as before. Rename the terminal by hand if you want. A
  rerun with `reuseTerminal` on still closes it. The title of a generator terminal starts with a
  sparkles symbol instead. Orca drops the title that a plugin gives a new terminal, so the plugin
  sets it with `orca terminal rename`. If that fails, the run goes on and the shell names the tab.
- The terminal that a run opens gets focus after a click, the Enter key in the filter box or a
  palette command that runs a task. A failed focus never fails the run.

Run the checks with `pnpm run verify:ci`. It runs lint, types, tests, the build and
`orca plugin validate`.

## Run tab

The Run tab runs targets over more than one project, as `nx run-many` or `nx affected`.

1. Select one or more targets.
2. For run-many, select the projects or "All projects". For affected, check the base and add a
   head if you need one. The base is prefilled from `defaultBase` in `nx.json`, then
   `affected.defaultBase`, then `main`.
3. Optional: set the configuration, parallel, skip cache and exclude.
4. Read the command preview, then click Run. The command opens in a new Orca terminal.

Multi runs show in Recent and can be starred into Favourites.

A base or head must start with a letter or a digit, use only letters, digits and `.`, `_`, `/`,
`~` and `-`, and have at most 200 characters. `^` is refused, because some Windows runners drop
it; for the first parent, use `main~1` in place of `main^`. With an empty head, Nx uses the
`NX_HEAD` environment variable of the terminal when it is set, and says so in the terminal.

## Generate tab

The Generate tab runs an Nx generator. It lists the generators of the plugins that the workspace
installs and of its local plugins, builds a form from the schema of the one you choose, and shows a
dry run before it runs anything.

1. Choose a generator and fill in the form. Required options are marked.
2. Click Dry run. The worker runs `nx g <generator> --dry-run` and lists the files that it would
   create, update or delete.
3. Click Generate. The real run opens in a new Orca terminal. Generate stays disabled until a dry
   run of the same options has shown. Any edit clears the dry run.

A dry run runs the generator code, which can write outside the Nx tree. The panel says so beside
the button. A free-text value that holds `"`, `%`, `^`, `!`, a trailing `\` or a control character
is refused with "Character not supported". Options of type array or object do not show.

Only one dry run runs at a time in a workspace. A dry run lists at most 200 changes and says "and N
more" for the rest. If the worker restarts after a dry run, Generate is refused with "The options
changed; run the dry run again". Run the dry run once more.

A generator run shows in Recent and can be starred into Favourites. Click one to fill the form and
run its dry run. This never opens a terminal. "Nx Runner: Rerun last task" skips generator entries
and never starts a generator. When the workspace is off, the Generate tab shows the off state.

## Graph tab

The Graph tab draws the project dependencies of the workspace, from the same Nx read as the project
list. It lists each drawn project with what it depends on and what uses it.

- Focus a project to see its dependents, its dependencies or both, to a depth of 1 to 10 or with no
  limit.
- Pick two projects to see a shortest dependency path and its direction, or "No dependency path".
- Click a node, or select a list row, to see its targets with the same Run buttons as on the Tasks
  tab. Selecting never starts a task.
- Click Highlight affected to mark the projects that `nx show projects --affected` gives for a base
  and an optional head. With an empty head, the comparison is with the working tree. The highlight
  clears when the base, the head or the project list changes.
- Zoom runs from 25% to 200%, and the drawing box scrolls.

With more than 500 projects nothing is drawn until you choose a focus that reaches 500 or fewer.
If Nx gave no dependency data, the tab says so and offers Refresh. An answer over 256 KiB shows an
error and no partial graph.

## Remote workspaces

A workspace of a paired Orca server works through terminals on that server. The plugin starts the
Orca CLI that ships with Orca, and only after you act. Opening the panel starts no CLI call.

1. Open the Nx panel on the remote workspace and click "Enable Nx Runner here".
2. Click Refresh. A discovery terminal opens on the server, reads `nx graph` and closes. It never
   takes focus.
3. Run a target, a run-many or an affected command. It opens in a new terminal on the server. The
   panel says "Opened in `<title>` on the remote host" and does not focus it.

The list is as old as the last Refresh, and the panel shows its age.

Limits:

- The server needs `node` on `PATH`, Linux or macOS, and bash or zsh. Windows remote hosts are not
  supported.
- The switch covers each workspace of the project on that server. The plugin finds the server from
  the workspace id and refuses an id that no paired server, or more than one, holds.
- Generate and Graph work for local workspaces only. A workspace of a paired server hides their tabs.
- A large workspace answers with project names only. A click on a project or a target then opens a
  second discovery terminal for that project.
- Before the first Refresh, and after a failed one, you can type names. On Tasks, fill in "Run by
  name". On Run, use "Other projects" and "Other targets", separated by spaces or commas. You can also
  pick from the cached list. Each name must pass the name rule. A successful Refresh ends typed entry.
- Typed names need a named runner: with `runner` on `auto`, set the runner in Settings.
- A host that a Refresh refused (Windows, or a shell other than bash or zsh) takes no run and no typed name, in any
  workspace of that server. The fields still show, and a run says why the host is refused.
- Affected needs a base: the one in `nx.json`, or one that you type. In the fallback, type it.
- Commands are always quoted for posix; the `shell` setting does not apply.
- A project goes to the server as `-p 'name:[d]emo'`, which matches `demo` only. A bare `demo` that the
  server lacks would run `demo-app`.
- Discovery ends after `discoveryTimeoutSec` plus 15 seconds.
- "Close Nx Runner terminals" also closes the recorded remote terminals of each project whose switch is on.

## Commands

| Command                     | Action                                                     |
| --------------------------- | ---------------------------------------------------------- |
| Nx Runner: Rerun last task  | Runs the newest single or multi run of the workspace again |
| Nx Runner: Refresh projects | Runs project discovery again                               |

The panel also has a "Close Nx Runner terminals" action. It closes every terminal that this
plugin opened.

## Settings

| Setting               | Values                               | Default | Use                                                                     |
| --------------------- | ------------------------------------ | ------- | ----------------------------------------------------------------------- |
| `runner`              | `auto`, `pnpm`, `yarn`, `bun`, `npm` | `auto`  | Package runner for the `nx` command. `auto` reads the lockfile.         |
| `shell`               | `auto`, `powershell`, `posix`, `cmd` | `auto`  | Quoting rules for names that contain `@`.                               |
| `reuseTerminal`       | true, false                          | true    | Close the terminal of the previous run of the same task before a rerun. |
| `recentLimit`         | 0 to 100                             | 20      | Number of recent runs kept per workspace.                               |
| `discoveryTimeoutSec` | 10 to 300                            | 60      | Time limit for one Nx discovery call.                                   |
| `accentColour`        | `nx`, seven colour names, `custom`   | `nx`    | Accent colour of the panel.                                             |
| `accentHex`           | `#RRGGBB`                            | #0DA2E7 | Used when `accentColour` is `custom`.                                   |

With `auto`, the runner follows the lockfile in the workspace root: `pnpm-lock.yaml` gives
`pnpm exec nx`, `yarn.lock` gives `yarn nx`, `bun.lock` or `bun.lockb` gives `bunx nx`, and
`package-lock.json` or no lockfile gives `npx nx`.

With `auto`, the shell is `powershell` for a local workspace on Windows and `posix` elsewhere.
Set `shell` yourself when your terminal is not that shell. Set `cmd` for Command Prompt. Set
`posix` for Git Bash or WSL.

## Capabilities

| Capability        | Use                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings:own`    | Read the settings above.                                                                                                                                               |
| `storage:own`     | Keep the project cache, recent runs, favourites and terminal ids.                                                                                                      |
| `workspace:read`  | Read the path of the focused workspace. List terminal ids and get notified when terminals close, to drop its own records.                                              |
| `workspace:write` | Focus the terminal that a run opens. The plugin only calls `terminal.focus`. It opens, renames and hides no workspace and runs no built-in Orca command.               |
| `terminal:send`   | Open and close terminals. The plugin only calls `terminal.create` and `terminal.close`. It never sends text to a terminal and never closes a terminal it did not open. |

Remote workspaces add no capability. The trusted worker runs the Orca CLI for them, with a fixed
list of commands: list environments and worktrees, and create, list, read, rename and close
terminals. A create carries the command of the discovery or of your run.

## Nx workspaces

Nx writes its cache and workspace data under `.nx/`. A default Nx workspace already ignores
`.nx/cache` and `.nx/workspace-data`.

After each discovery, the plugin runs `git status --porcelain --untracked-files=all -- .nx`. It
shows the notice "Add .nx/ to .gitignore; Nx writes its cache there" only when git lists
untracked files under `.nx/`. If you see the notice, ignore the paths that git lists. Discovery
still runs and the projects still show.

## Known limits

- A command is at most 7000 characters. Select fewer items if the panel refuses it.
- Parallel is empty or a number from 1 to 64.
- Each stored value is at most 256 KiB. The oldest multi runs in Recent drop first.
- The plugin does not prevent writes by the workspace's own Nx plugins. A workspace plugin that
  writes outside `.nx/` or outside git-ignored paths can change tracked or untracked files during
  discovery.
- On Nx 19.8.15, `@nx/js:library` refuses `--dry-run` ("This generator does not support
  --dry-run"). The dry run then fails with that message, and Generate stays disabled for that
  generator. Nx 24.1.0 runs this dry run. Other generators on 19.8.15 were not
  tested.
- A run opens a terminal and then records its id. If Orca stops the worker between those two
  steps, the terminal stays open and unrecorded. The plugin does not close it. Close it by hand.
- On Windows, when the plugin's worker is killed, a long-running process that a workspace Nx plugin
  started through a shell can survive. The timeout and the watchdog leave nothing behind.
