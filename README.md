<p align="center"><img src="assets/banner.png" alt="Nx-Runner: Run Nx targets, generators and the graph in the Orca sidebar" width="100%"></p>

# Nx Runner

[Orca catalog](https://orca.dev/plugins/flumpiey/nx-runner-for-orca) · [Issues](https://github.com/flumpiey/nx-runner-for-orca/issues)

Run Nx targets from the Orca sidebar, each in its own terminal. The "Nx" panel lists the projects
and targets that your workspace's own Nx reports, runs run-many and affected, runs generators with a
dry run first and draws the project graph. It follows the workspace you focus. Not made by or
affiliated with Nx or Nrwl.

## Requirements

- Orca 1.4.259 or newer, with plugins turned on (Settings, Plugins).
- Nx 19 or later in the workspace. Tested on Nx 24.1.0; 19 to 24.0 are supported in principle but not verified.
- A local workspace, or a workspace of a paired Orca server. SSH workspaces are not supported.

## Install

Install Nx Runner from the Orca plugin catalog (Settings, Plugins), or run:

```sh
orca plugin install flumpiey.nx-runner
```

Orca lists what the plugin asks for. Read it before you approve. Then open the panel:

```sh
orca plugin open flumpiey.nx-runner --panel nx
```

## Use

Nx Runner is off in each project until you click "Enable Nx Runner here". The switch covers every
workspace (git worktree) of the project. An off project starts no Nx process.

The palette has "Nx Runner: Rerun last task" and "Nx Runner: Refresh projects". The panel action
"Close Nx Runner terminals" closes every terminal that the plugin opened.

### Tasks

<img src="assets/shot-tasks.png" alt="The Tasks tab, with a recent run, two projects open and a Run button on each target" width="100%">

Click Run beside a target, or type `project:target` and press Enter. The target starts in a new Orca
terminal titled with the task. The tab keeps favourites and recent runs for each workspace.

### Run

<img src="assets/shot-run.png" alt="The Run tab, with Affected selected, four unchecked targets, main as the base and an empty command preview" width="100%">

Run targets over several projects with `nx run-many` or `nx affected`. Select the targets, then the
projects or the base, read the command preview and click Run.

- A base or head starts with a letter or digit and uses only letters, digits and `.`, `_`, `/`, `~`, `-` (200 characters at most). Use `main~1`, not `main^`.
- A command is at most 7000 characters.

### Generate

<img src="assets/shot-generate.png" alt="The Generate tab, with the options and file list of a dry run and a Continue to Generate button" width="100%">

Choose a generator, fill in the form and click Dry run to see the files it would create, update or
delete. Generate stays disabled until a dry run of the same options has shown. The real run opens in
a new terminal.

- A dry run runs the generator code, which can write outside the Nx tree.
- On Nx 19.8.15, `@nx/js:library` refuses `--dry-run`, so Generate stays disabled for it.
- A free-text value with `"`, `%`, `^`, `!`, a trailing `\` or a control character is refused. Options of type array or object do not show.
- Local workspaces only. The tab is hidden on a paired server.

### Graph

<img src="assets/shot-graph.png" alt="The project graph focused on one project, with an arrow to its dependency and controls for direction, depth and zoom" width="100%">

See the project dependencies, focus one project, find a shortest path between two, highlight the
affected projects and run a target from a node.

- With more than 500 projects, nothing is drawn until you choose a focus that reaches 500 or fewer.
- Graph data over 256 KiB shows an error and no partial graph.
- Local workspaces only. The tab is hidden on a paired server.

### Settings

<img src="assets/shot-settings.png" alt="The Settings tab, with the runner, terminal shell, recent limit, discovery timeout and the switch for this project" width="100%">

Change each setting, reset it, or turn Nx Runner off for the project.

## Settings

Change them in the panel under Settings, or in Orca settings.

| Setting               | Default   | Range                                                                     | Meaning                                            |
| --------------------- | --------- | ------------------------------------------------------------------------- | -------------------------------------------------- |
| `runner`              | `auto`    | `auto`, `pnpm`, `yarn`, `bun`, `npm`                                      | Package runner for `nx`. `auto` reads the lockfile |
| `shell`               | `auto`    | `auto`, `powershell`, `posix`, `cmd`                                      | Quoting rules of your local terminal               |
| `reuseTerminal`       | on        | on, off                                                                   | A rerun closes the old terminal of the same task   |
| `recentLimit`         | 20        | 0 to 100                                                                  | Recent runs kept per workspace                     |
| `discoveryTimeoutSec` | 60        | 10 to 300                                                                 | Time limit in seconds for one Nx discovery         |
| `accentColour`        | `nx`      | `nx`, `navy`, `blue`, `green`, `amber`, `red`, `purple`, `grey`, `custom` | Accent colour of the panel                         |
| `accentHex`           | `#0DA2E7` | `#RRGGBB`                                                                 | The colour when `accentColour` is `custom`         |

With `shell` on `auto`, a local Windows workspace uses PowerShell and others use posix. Set `posix`
for Git Bash or WSL, and `cmd` for Command Prompt.

## Access and remote workspaces

The plugin runs a trusted worker and asks for five capabilities.

| Capability        | Use                                                                  |
| ----------------- | -------------------------------------------------------------------- |
| `settings:own`    | Read its settings                                                    |
| `storage:own`     | Keep the project cache, recent runs, favourites and terminal ids     |
| `workspace:read`  | Read the focused workspace path and terminal ids                     |
| `workspace:write` | Only to focus the terminal that a run opens                          |
| `terminal:send`   | Only to open and close its own terminals. It never sends text to one |

Discovery runs your workspace's own Nx and its Nx plugins, which can write files. Nx writes its
cache under `.nx/`.

On a workspace of a paired Orca server, the worker runs the Orca CLI, only after you act. Enable Nx
Runner there, click Refresh, then run targets in terminals on the server.

- The server needs Linux or macOS, bash or zsh, and `node` on `PATH`. Windows remote hosts are not supported.
- The project list is as old as the last Refresh.
- With `runner` on `auto`, typed project and target names are not accepted before a successful Refresh. Set the runner in Settings.

## Licence

[MIT](LICENSE)
