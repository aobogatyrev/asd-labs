const st = {};
async function xccHandle(data, post, st) {
  const { base, cells, id } = data;
  try {
    if (!st.M) {
      const repl = await import(base + "xcc/js/repl.mjs");
      const headers = (await import(base + "xcc/build/headers.mjs")).default;
      const runtimeMap = (await import(base + "xcc/build/runtime-map.mjs")).default;
      const comp = async (u) => { const r = await fetch(base + u); if (!r.ok) throw new Error(u + ": HTTP " + r.status); return WebAssembly.compile(await r.arrayBuffer()); };
      const [cc, rt] = await Promise.all([comp("xcc/build/cc.wasm"), comp("xcc/build/runtime.wasm")]);
      st.M = { CRepl: repl.CRepl, headers, runtimeMap, cc, rt };
    }
    const M = st.M;
    if (!cells) { post({ id, type: "ready" }); return; }
    const repl = await M.CRepl.create({ ccModule: M.cc, runtimeModule: M.rt, runtimeMap: M.runtimeMap, headers: M.headers,
      stdout: (t) => post({ id, type: "out", t }), stderr: (t) => post({ id, type: "err", t }), stdin: () => null });
    for (let i = 0; i < cells.length; i++) {
      const r = await repl.run(cells[i]);
      if (r.status !== "ok") { post({ id, type: "done", status: r.status, cell: i }); return; }
    }
    post({ id, type: "done", status: "ok" });
  } catch (err) { post({ id, type: "done", status: "fatal", msg: String(err && err.message || err) }); }
}
self.onmessage = (e) => xccHandle(e.data, (m) => postMessage(m), st);
