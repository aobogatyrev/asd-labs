// py/worker.mjs — Python у браузері для лабораторного середовища АСД (семестр 2).
// Pyodide (CPython 3.14 у WebAssembly, MPL-2.0) завантажується один раз; кожен запуск — новий каталог /lab
// з файлами комплекту і файлами студента, `python3 <script> <argv>` через runpy. Протокол повідомлень — той самий,
// що й у xcc/worker.mjs: {id, type: "out"|"err", t} під час роботи і {id, type: "done", status, msg} наприкінці.
let py = null, loading = null, dataCache = null;
async function boot(base) {
  if (py) return py;
  if (!loading) loading = (async () => {
    const { loadPyodide } = await import(base + "py/pyodide/pyodide.mjs");
    const p = await loadPyodide({ indexURL: base + "py/pyodide/", stdout: () => {}, stderr: () => {} });
    await p.runPythonAsync("import sys, os, runpy, shutil, traceback");
    return p;
  })();
  py = await loading; return py;
}
const RUN = `
import sys, os, runpy, shutil, traceback
def __asd_run(script, argv, cwd):
    for k in [k for k, m in list(sys.modules.items()) if getattr(m, "__file__", None) and str(m.__file__).startswith("/lab/")]:
        del sys.modules[k]
    os.chdir(cwd)
    sys.path[:] = [cwd, "/lab"] + [p for p in sys.path if not p.startswith("/lab")]
    sys.argv = [script] + list(argv)
    sys.setrecursionlimit(3000)
    try:
        runpy.run_path(script, run_name="__main__")
        return 0
    except SystemExit as e:
        return e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
`;
self.onmessage = async (e) => {
  const { base, id, py: job } = e.data;
  const post = (m) => postMessage(Object.assign({ id }, m));
  let p;
  try { p = await boot(base); } catch (x) { post({ type: "done", status: "fatal", msg: "Python не завантажився: " + (x && x.message || x) }); return; }
  if (!job) { post({ type: "ready" }); return; }
  p.setStdout({ batched: (s) => post({ type: "out", t: s + "\n" }) });
  p.setStderr({ batched: (s) => post({ type: "err", t: s + "\n" }) });
  try {
    try { p.FS.lookupPath("/lab"); p.runPython("shutil.rmtree('/lab')"); } catch (x) {}
    if (job.data) {   // дані комплекту (data/*.csv, лабіринти, звіти): один файл py/data.json, кешується браузером
      if (!dataCache) dataCache = await (await fetch(base + "py/data.json")).json();
      for (const [path, text] of Object.entries(dataCache)) { const full = "/lab/" + path; p.FS.mkdirTree(full.slice(0, full.lastIndexOf("/"))); p.FS.writeFile(full, text); }
    }
    for (const [path, text] of Object.entries(job.files)) {
      const full = "/lab/" + path, dir = full.slice(0, full.lastIndexOf("/"));
      p.FS.mkdirTree(dir); p.FS.writeFile(full, text);
    }
    p.runPython(RUN);
    const code = p.globals.get("__asd_run")(job.run, p.toPy(job.argv || []), "/lab/" + job.cwd);
    post({ type: "done", status: "ok", code, msg: code ? "exit code " + code : "" });
  } catch (x) {
    const msg = String(x && x.message || x);
    post({ type: "err", t: msg + "\n" });
    post({ type: "done", status: "exception", msg });
  }
};
