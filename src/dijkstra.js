// Plain binary-heap Dijkstra over a CSR graph. ~100k nodes / ~1M arcs runs
// in well under 200 ms, which keeps click-anywhere recomputes instant.

export function dijkstra(g, sources, maxMin) {
  const N = g.N;
  const dist = new Float32Array(N).fill(Infinity);
  const par = new Int32Array(N).fill(-1);
  const plab = new Int32Array(N).fill(-1);

  let cap = 1 << 16;
  let hk = new Float32Array(cap);
  let hv = new Int32Array(cap);
  let hn = 0;

  const push = (k, v) => {
    if (hn === cap) {
      cap <<= 1;
      const nk = new Float32Array(cap); nk.set(hk); hk = nk;
      const nv = new Int32Array(cap); nv.set(hv); hv = nv;
    }
    let i = hn++;
    hk[i] = k; hv[i] = v;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hk[p] <= hk[i]) break;
      const tk = hk[p]; hk[p] = hk[i]; hk[i] = tk;
      const tv = hv[p]; hv[p] = hv[i]; hv[i] = tv;
      i = p;
    }
  };

  const pop = () => {
    const k = hk[0], v = hv[0];
    hn--;
    if (hn > 0) {
      hk[0] = hk[hn]; hv[0] = hv[hn];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let s = i;
        if (l < hn && hk[l] < hk[s]) s = l;
        if (r < hn && hk[r] < hk[s]) s = r;
        if (s === i) break;
        const tk = hk[s]; hk[s] = hk[i]; hk[i] = tk;
        const tv = hv[s]; hv[s] = hv[i]; hv[i] = tv;
        i = s;
      }
    }
    return [k, v];
  };

  for (const [n, d0] of sources) {
    if (d0 < dist[n]) {
      dist[n] = d0;
      push(d0, n);
    }
  }

  const { off, to, w, lab } = g;
  while (hn > 0) {
    const [k, n] = pop();
    if (k > dist[n] + 1e-9) continue;
    if (k > maxMin) break;
    const end = off[n + 1];
    for (let e = off[n]; e < end; e++) {
      const m = to[e];
      const nd = k + w[e];
      if (nd < dist[m]) {
        dist[m] = nd;
        par[m] = n;
        plab[m] = lab[e];
        push(nd, m);
      }
    }
  }
  return { dist, par, plab };
}
