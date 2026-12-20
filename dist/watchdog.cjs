// Preloaded into Nx with --require: ends this process when the plugin worker is gone or the
// deadline passes, so a worker killed without deactivate leaves no Nx run behind.
const { execFileSync } = require("node:child_process");
const { Worker, isMainThread, workerData } = require("node:worker_threads");

if (isMainThread) {
  const parent = Number(process.env.NX_RUNNER_WATCH_PID);
  const deadline = Number(process.env.NX_RUNNER_DEADLINE);
  // A thread, because Nx can block its main thread for a long time.
  if (parent && deadline) {
    new Worker(__filename, {
      workerData: { nxRunner: { parent, deadline } },
      execArgv: [],
    }).unref();
  }
} else if (workerData?.nxRunner) {
  const { parent, deadline } = workerData.nxRunner;
  const gone = () => {
    try {
      process.kill(parent, 0);
      return false;
    } catch (error) {
      return error.code === "ESRCH";
    }
  };
  // Descendants first: once this process ends, their link to it is lost.
  const killDescendants = () => {
    if (process.platform === "win32") {
      // /T takes this process too.
      execFileSync("taskkill", ["/PID", String(process.pid), "/T", "/F"], { stdio: "ignore" });
      return;
    }
    const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number));
    const tree = [process.pid];
    for (const above of tree) {
      for (const [child, ppid] of rows) if (child && ppid === above) tree.push(child);
    }
    for (const id of tree.slice(1)) {
      try {
        process.kill(id, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  };
  setInterval(() => {
    if (Date.now() < deadline && !gone()) return;
    try {
      killDescendants();
    } finally {
      // process.exit would end only this thread.
      process.kill(process.pid, "SIGKILL");
    }
  }, 250);
}
