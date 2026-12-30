// ===== Parasolid text X_T reader + tube cut-length calculator =====
// Works fully offline. Units in result: millimetres.
(function (root) {
  'use strict';

  // ---------- low level reader ----------
  function Reader(s, p) { this.s = s; this.p = p; }
  Reader.prototype.ws = function () { const s = this.s; while (this.p < s.length && s.charCodeAt(this.p) === 32) this.p++; };
  Reader.prototype.int = function () {
    this.ws(); const s = this.s; let p = this.p, st = p;
    if (s[p] === '-') p++;
    const d0 = p; while (p < s.length && s.charCodeAt(p) >= 48 && s.charCodeAt(p) <= 57) p++;
    if (p === d0) throw 0;
    if (s[p] === '.' || s[p] === 'e' || s[p] === 'E') throw 0; // not an integer
    this.p = p; return parseInt(s.slice(st, p), 10);
  };
  Reader.prototype.real = function (allowNull) {
    this.ws(); const s = this.s; let p = this.p;
    if (s[p] === '?') { if (!allowNull) throw 0; this.p = p + 1; return null; }
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(s.slice(p, p + 40));
    if (!m) throw 0; this.p = p + m[0].length; return parseFloat(m[0]);
  };
  Reader.prototype.sense = function () {
    this.ws(); const c = this.s[this.p];
    if (c !== '+' && c !== '-') throw 0; this.p++; return c;
  };
  Reader.prototype.vec = function () { return [this.real(), this.real(), this.real()]; };

  // record layouts (fields after type [and optional 255] and idx)
  const CURVE_HDR = r => ({ node: r.int(), attr: r.int(), owner: r.int(), next: r.int(), prev: r.int(), gowner: r.int(), sense: r.sense() });
  const LAYOUT = {
    14: r => ({ node: r.int(), attr: r.int(), tol: r.real(true), next: r.int(), prev: r.int(), loop: r.int(), shell: r.int(), surface: r.int(), sense: r.sense() }),
    15: r => ({ node: r.int(), attr: r.int(), fin: r.int(), face: r.int(), next: r.int() }),
    16: r => ({ node: r.int(), attr: r.int(), tol: r.real(true), fin: r.int(), prev: r.int(), next: r.int(), curve: r.int() }),
    17: r => ({ attr: r.int(), loop: r.int(), forward: r.int(), backward: r.int(), vertex: r.int(), other: r.int(), edge: r.int(), curve: r.int(), nextvx: r.int(), sense: r.sense() }),
    18: r => ({ node: r.int(), attr: r.int(), fin: r.int(), prev: r.int(), next: r.int(), point: r.int() }),
    29: r => ({ node: r.int(), attr: r.int(), owner: r.int(), next: r.int(), prev: r.int(), pos: r.vec() }),
    30: r => Object.assign(CURVE_HDR(r), { kind: 'line', p: r.vec(), d: r.vec() }),
    31: r => Object.assign(CURVE_HDR(r), { kind: 'circle', c: r.vec(), n: r.vec(), x: r.vec(), r: r.real() }),
    32: r => Object.assign(CURVE_HDR(r), { kind: 'ellipse', c: r.vec(), n: r.vec(), x: r.vec(), R: r.real(), r: r.real() }),
    50: r => Object.assign(CURVE_HDR(r), { kind: 'plane', p: r.vec(), n: r.vec(), x: r.vec() }),
    51: r => Object.assign(CURVE_HDR(r), { kind: 'cylinder', p: r.vec(), a: r.vec(), r: r.real(), x: r.vec() }),
    52: r => Object.assign(CURVE_HDR(r), { kind: 'cone', p: r.vec(), a: r.vec(), r: r.real(), sin: r.real(), cos: r.real(), x: r.vec() }),
    53: r => Object.assign(CURVE_HDR(r), { kind: 'sphere', c: r.vec(), r: r.real(), a: r.vec(), x: r.vec() }),
    54: r => Object.assign(CURVE_HDR(r), { kind: 'torus', c: r.vec(), a: r.vec(), R: r.real(), r: r.real(), x: r.vec() }),
  };
  const CURVES = new Set([30, 31, 32]);
  const SURFS = new Set([50, 51, 52, 53, 54]);

  function bodyText(text) {
    const lines = text.split(/\r?\n/);
    let i = lines.findIndex(l => l.indexOf('END_OF_HEADER') >= 0);
    if (i < 0) {
      if (/^\s*\*\*/.test(text) || text.indexOf('PARASOLID') < 0) throw new Error('Не похоже на текстовый x_t (Parasolid)');
      i = -1;
    }
    return lines.slice(i + 1).join('');
  }

  // ---------- candidate scan ----------
  function scan(S) {
    const cands = []; // all parsed candidates
    const isD = c => c >= 48 && c <= 57;
    for (let i = 0; i < S.length; i++) {
      const c = S.charCodeAt(i);
      if (!isD(c)) continue;
      const pc = i ? S[i - 1] : ' ';
      if ((pc >= '0' && pc <= '9') || pc === '.') continue;
      // read type
      let j = i; while (j < S.length && isD(S.charCodeAt(j))) j++;
      if (S[j] !== ' ') continue;
      const T = +S.slice(i, j);
      const lay = LAYOUT[T]; if (!lay) continue;
      for (const skip255 of [false, true]) {
        const r = new Reader(S, j);
        try {
          if (skip255) { if (r.int() !== 255) continue; }
          const idx = r.int(); if (idx <= 0) continue;
          const f = lay(r); f.type = T; f.idx = idx; f.start = i; f.end = r.p;
          cands.push(f);
        } catch (e) { /* not a record */ }
      }
    }
    return cands;
  }

  function resolve(cands) {
    let alive = cands.slice();
    for (let iter = 0; iter < 20; iter++) {
      const by = new Map(); // idx -> list
      for (const c of alive) { if (!by.has(c.idx)) by.set(c.idx, []); by.get(c.idx).push(c); }
      const get = (i, pred) => (by.get(i) || []).filter(pred);
      const ok = c => {
        switch (c.type) {
          case 17: return get(c.loop, x => x.type === 15).length && get(c.edge, x => x.type === 16).length && get(c.other, x => x.type === 17 && x.other === c.idx && x.edge === c.edge).length && (c.vertex === 0 || get(c.vertex, x => x.type === 18).length);
          case 16: return get(c.fin, x => x.type === 17 && x.edge === c.idx).length && (c.curve === 0 || get(c.curve, x => CURVES.has(x.type) || x.type > 54 || true).length || true);
          case 15: return get(c.fin, x => x.type === 17 && x.loop === c.idx).length && get(c.face, x => x.type === 14).length;
          case 14: return get(c.loop, x => x.type === 15 && x.face === c.idx).length && get(c.surface, x => SURFS.has(x.type) || true).length >= 0;
          case 18: return get(c.point, x => x.type === 29 && x.owner === c.idx).length && get(c.fin, x => x.type === 17 && x.vertex === c.idx).length;
          case 29: return get(c.owner, x => x.type === 18 && x.point === c.idx).length > 0;
          default: // curves & surfaces: must be owned by an edge/face referencing them
            if (CURVES.has(c.type)) return get(c.owner, x => x.type === 16 && x.curve === c.idx).length > 0;
            if (SURFS.has(c.type)) return get(c.owner, x => x.type === 14 && x.surface === c.idx).length > 0;
            return false;
        }
      };
      const next = alive.filter(ok);
      if (next.length === alive.length) break;
      alive = next;
    }
    const map = new Map();
    for (const c of alive) {
      if (map.has(c.idx)) { // ambiguity: keep the longer (more complete) parse
        const o = map.get(c.idx); if (c.end - c.start > o.end - o.start) map.set(c.idx, c);
      } else map.set(c.idx, c);
    }
    return map;
  }

  // ---------- vector helpers ----------
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => { const l = len(a) || 1; return mul(a, 1 / l); };

  // ---------- build model ----------
  function buildModel(text) {
    const S = bodyText(text);
    const M = resolve(scan(S));
    const faces = [], edges = [];
    for (const n of M.values()) { if (n.type === 14) faces.push(n); if (n.type === 16) edges.push(n); }
    if (!faces.length || !edges.length) throw new Error('Не удалось прочитать геометрию из файла');
    const point = vi => { if (!vi) return null; const v = M.get(vi); const p = v && M.get(v.point); return p ? mul(p.pos, 1000) : null; };
    const faceOfFin = fi => { const f = M.get(fi); const l = f && M.get(f.loop); return l ? l.face : 0; };
    // edge objects
    const E = edges.map(e => {
      const f1 = M.get(e.fin), f2 = M.get(f1.other);
      const crv = M.get(e.curve) || null;
      return { idx: e.idx, curve: crv, fin: f1, va: f1.vertex, vb: f2 ? f2.vertex : 0, A: point(f1.vertex), B: point(f2 ? f2.vertex : 0), faces: [faceOfFin(f1.idx), faceOfFin(f2 ? f2.idx : 0)] };
    });
    const F = new Map();
    for (const f of faces) F.set(f.idx, { idx: f.idx, surf: M.get(f.surface) || null, edges: [] });
    for (const e of E) for (const fi of e.faces) if (F.has(fi)) F.get(fi).edges.push(e);
    return { M, E, F };
  }

  // ---------- edge geometry ----------
  // Returns sample points (mm) along edge and exact length.
  function edgeGeom(e, arcMode) {
    const c = e.curve;
    if (!c) return { len: e.A && e.B ? len(sub(e.A, e.B)) : 0, pts: [e.A, e.B].filter(Boolean), approx: true };
    if (c.kind === 'line') {
      if (!e.A || !e.B) return { len: 0, pts: [], approx: true };
      return { len: len(sub(e.A, e.B)), pts: [e.A, e.B] };
    }
    if (c.kind === 'circle' || c.kind === 'ellipse') {
      const C = mul(c.c, 1000), N = norm(c.n), X = norm(c.x), Y = cross(N, X);
      const R1 = (c.kind === 'circle' ? c.r : c.R) * 1000, R2 = c.r * 1000;
      const ang = P => { const d = sub(P, C); return Math.atan2(dot(d, Y) / R2, dot(d, X) / R1); };
      let t0 = 0, t1 = 2 * Math.PI;
      if (e.A && e.B && len(sub(e.A, e.B)) > 1e-6) {
        // direction: edge runs along fin; fin '+' => same as curve; curve sense '-' flips
        let a = ang(e.A), b = ang(e.B);
        let dir = -(e.fin.sense === '+' ? 1 : -1) * (c.sense === '+' ? 1 : -1);
        let d = b - a; if (dir > 0) { while (d <= 0) d += 2 * Math.PI; } else { while (d >= 0) d -= 2 * Math.PI; }
        t0 = a; t1 = a + d;
      }
      const n = Math.max(8, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 36)));
      const pts = []; let L = 0, prev = null;
      for (let i = 0; i <= n; i++) {
        const t = t0 + (t1 - t0) * i / n;
        const P = add(C, add(mul(X, R1 * Math.cos(t)), mul(Y, R2 * Math.sin(t))));
        if (prev) L += len(sub(P, prev)); pts.push(P); prev = P;
      }
      if (c.kind === 'circle') L = R1 * Math.abs(t1 - t0);
      else { // refine ellipse length
        let LL = 0, pp = null; const m = 2000;
        for (let i = 0; i <= m; i++) { const t = t0 + (t1 - t0) * i / m; const P = add(C, add(mul(X, R1 * Math.cos(t)), mul(Y, R2 * Math.sin(t)))); if (pp) LL += len(sub(P, pp)); pp = P; }
        L = LL;
      }
      return { len: L, pts };
    }
    return { len: e.A && e.B ? len(sub(e.A, e.B)) : 0, pts: [e.A, e.B].filter(Boolean), approx: true };
  }

  // наименьший собственный вектор симметричной 3×3 (Якоби)
  function smallestEig(M) {
    const a = M.map(r => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let it = 0; it < 50; it++) {
      let p = 0, q = 1; if (Math.abs(a[0][2]) > Math.abs(a[p][q])) { p = 0; q = 2; } if (Math.abs(a[1][2]) > Math.abs(a[p][q])) { p = 1; q = 2; }
      if (Math.abs(a[p][q]) < 1e-12) break;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)); const c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - sn * y; a[k][q] = sn * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - sn * y; a[q][k] = sn * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - sn * y; V[k][q] = sn * x + c * y; }
    }
    let m = 0; for (let i = 1; i < 3; i++) if (a[i][i] < a[m][m]) m = i;
    return norm([V[0][m], V[1][m], V[2][m]]);
  }

  // ---------- 2D helpers ----------
  function hull2(P) {
    // точки округляются до 1e-6 и повторы убираются: шум в 15-м знаке (NURBS из IGES) иначе выбивает из оболочки настоящий угол
    const seen = new Set(), p = [];
    for (const q of P) { const x = Math.round(q[0] * 1e6) / 1e6, y = Math.round(q[1] * 1e6) / 1e6, k = x + ':' + y; if (!seen.has(k)) { seen.add(k); p.push([x, y]); } }
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-9) up.pop(); up.push(q); }
    up.pop(); lo.pop(); return lo.concat(up);
  }
  // центр тяжести многоугольника (не среднее вершин: на скруглениях вершин много, и среднее уезжает к ним)
  function centroid2(H) {
    let a = 0, x = 0, y = 0;
    for (let i = 0; i < H.length; i++) { const p = H[i], q = H[(i + 1) % H.length], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; }
    if (Math.abs(a) < 1e-12) return [H.reduce((s, p) => s + p[0], 0) / H.length, H.reduce((s, p) => s + p[1], 0) / H.length];
    return [x / (3 * a), y / (3 * a)];
  }
  function distToPoly(q, H) {
    let best = Infinity;
    for (let i = 0; i < H.length; i++) {
      const a = H[i], b = H[(i + 1) % H.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-12;
      let t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2; t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy));
    }
    return best;
  }
  function shoelace(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; }

  // ---------- x_t -> общая модель (мм) ----------
  // модель: { edges:[{id, va, vb, faces:[f1,f2], g:{len,pts,approx}, kind:'line'|'circle'|..., dir, r, ring}],
  //           faces: Map(id -> {idx, surf:{kind:'plane',n,p,x}|{kind:'cylinder',a,p,x,r}|{kind:'other'}, loops:[[pts]], edges:[]}) }
  function fromXT(text) {
    const { M, E, F } = buildModel(text);
    const EG = new Map();
    for (const e of E) { e.g = edgeGeom(e); EG.set(e.idx, e); }
    function loopPolys(faceIdx) {
      const f = M.get(faceIdx); const out = [];
      for (let li = f.loop, guard = 0; li && guard < 1000; guard++) {
        const L = M.get(li); if (!L) break;
        const pts = []; let fi = L.fin, g2 = 0;
        do {
          const fin = M.get(fi); if (!fin) break;
          const e = EG.get(fin.edge);
          if (e) {
            let seg = e.g.pts.slice();
            if (pts.length && seg.length) {
              const last = pts[pts.length - 1];
              if (len(sub(seg[seg.length - 1], last)) < len(sub(seg[0], last))) seg.reverse();
            }
            for (const p of seg) pts.push(p);
          }
          fi = fin.forward;
        } while (fi && fi !== L.fin && ++g2 < 2000);
        out.push(pts); li = L.next;
      }
      return out;
    }
    const surfMM = s => {
      if (!s) return { kind: 'other' };
      if (s.kind === 'plane') return { kind: 'plane', n: s.n, x: s.x, p: mul(s.p, 1000) };
      if (s.kind === 'cylinder' || s.kind === 'cone') return { kind: s.kind, a: s.a, x: s.x, p: mul(s.p, 1000), r: s.r * 1000 };
      return { kind: s.kind || 'other' };
    };
    const edges = E.map(e => ({ id: e.idx, va: e.va, vb: e.vb, faces: e.faces, g: e.g,
      kind: e.curve ? e.curve.kind : 'other', dir: e.curve && e.curve.kind === 'line' ? e.curve.d : null,
      r: e.curve && e.curve.kind === 'circle' ? e.curve.r * 1000 : null, ring: !!(e.curve && e.curve.kind === 'circle' && !e.A) }));
    const faces = new Map();
    for (const fc of F.values()) faces.set(fc.idx, { idx: fc.idx, surf: surfMM(fc.surf), loops: loopPolys(fc.idx), edges: [] });
    for (const e of edges) for (const fi of e.faces) if (faces.has(fi)) faces.get(fi).edges.push(e);
    return { edges, faces };
  }

  // ---------- main analysis ----------
  const VER = 7; // номер расчёта: сохранённые детали со старым номером пересчитываются по исходному файлу
  // У монтажного шипа может быть небольшой зазор с обеих сторон стенки.
  // Проецируем его на наружную стенку, сохраняя исходную модель для экспорта.
  function endTabs(faces, axis, tol) {
    const paths = new Map(), tabFaces = new Set(), capAreas = new Map();
    const parallel = (a, b) => Math.abs(dot(norm(a), norm(b))) > 0.999999;
    const adjacent = (edge, face) => faces.get(edge.faces.find(id => id !== face.idx));
    for (const cap of faces.values()) {
      if (cap.surf?.kind !== 'plane' || !parallel(cap.surf.n, axis) || cap.loops?.length < 3) continue;
      for (const edge of cap.edges) {
        const wall = adjacent(edge, cap);
        if (edge.kind !== 'line' || !wall?.outer || wall.surf.kind !== 'plane') continue;
        const start = edge.g.pts[0], dir = norm(sub(edge.g.pts.at(-1), start));
        const normal = norm(wall.surf.n);
        const tabs = [];
        for (const base of cap.edges) {
          const face = adjacent(base, cap);
          if (base.kind !== 'line' || face?.surf?.kind !== 'plane' || face.outer ||
              !parallel(face.surf.n, normal) || face.edges.length !== 4 ||
              !face.edges.every(e => e.kind === 'line')) continue;
          const inset = dot(sub(base.g.pts[0], start), normal);
          if (Math.abs(inset) > 0.25) continue;
          const positions = base.g.pts.map(p => dot(sub(p, start), dir));
          const lo = Math.min(...positions), hi = Math.max(...positions);
          if (lo < -tol || hi > edge.g.len + tol || hi - lo < tol) continue;
          const tip = face.edges.find(e => e !== base && parallel(sub(e.g.pts.at(-1), e.g.pts[0]), dir));
          if (!tip || Math.abs(tip.g.len - base.g.len) > tol) continue;
          const height = dot(sub(tip.g.pts[0], start), axis);
          if (Math.abs(height) < tol || wall.pts.some(p => dot(sub(p, start), axis) * Math.sign(height) > tol)) continue;
          const end = adjacent(tip, face);
          if (end?.surf?.kind !== 'plane' || !parallel(end.surf.n, axis)) continue;
          const depths = end.pts.map(p => dot(sub(p, start), normal));
          const depth = Math.max(...depths) - Math.min(...depths);
          if (depth <= 0.2) continue;
          tabs.push({ lo, hi, height, end, area: depth * (hi - lo) });
        }
        if (!tabs.length) continue;
        tabs.sort((a, b) => a.lo - b.lo);
        if (tabs.some((tab, i) => i && tab.lo < tabs[i - 1].hi)) continue;
        const pts = [start];
        let length = edge.g.len;
        for (const tab of tabs) {
          const a = add(start, mul(dir, tab.lo)), b = add(start, mul(dir, tab.hi));
          const offset = mul(axis, tab.height);
          pts.push(a, add(a, offset), add(b, offset), b);
          length += 2 * Math.abs(tab.height);
          capAreas.set(cap, (capAreas.get(cap) || 0) + tab.area);
          for (const e of tab.end.edges) tabFaces.add(adjacent(e, tab.end));
        }
        pts.push(edge.g.pts.at(-1));
        paths.set(edge, { ...edge, g: { pts, len: length } });
      }
    }
    return { paths, tabFaces, capAreas };
  }
  // Продольный вырез размыкает сечение, но ось и диаметр исходной трубы
  // по-прежнему задаются двумя концентрическими цилиндрами.
  function splitTubeSection(faces, axis, t, tol) {
    const ref = faces.find(f => f.outer && f.surf.kind === 'cylinder')?.surf;
    if (ref?.kind !== 'cylinder' || !(ref.r > t)) return null;
    const matches = (s, r) => s?.kind === 'cylinder' &&
      Math.abs(dot(norm(s.a), axis)) > 1 - 1e-6 &&
      Math.abs(s.r - r) < tol && len(cross(sub(s.p, ref.p), axis)) < tol;
    if (faces.some(f => f.outer && f.surf.kind !== 'plane' && !matches(f.surf, ref.r))) return null;
    if (!faces.some(f => !f.outer && matches(f.surf, ref.r - t))) return null;
    // У сектора до 180° боковые срезы лежат на выпуклой оболочке.
    // Проверяем, что они соединяют обе цилиндрические стенки.
    const sides = faces.filter(f => f.surf?.kind === 'plane' &&
      Math.abs(dot(norm(f.surf.n), axis)) < 1e-4 && f.pts.length);
    if (sides.length < 2) return null;
    for (const side of sides) {
      const radii = side.pts.map(p => len(cross(sub(p, ref.p), axis)));
      if (Math.abs(Math.min(...radii) - (ref.r - t)) > tol ||
          Math.abs(Math.max(...radii) - ref.r) > tol) return null;
    }
    return ref;
  }
  const pathCoversLength = (lo, ro, L) => lo.length > 0 && lo.length === ro.length &&
    lo.every((x, k) => Number.isFinite(x) && Number.isFinite(ro[k]) && x <= ro[k]) &&
    Math.abs(Math.min(...lo)) <= 0.05 && Math.abs(Math.max(...ro) - L) <= 0.05;
  function nestingShape(r) {
    const g = r.shape;
    if (g && (g.sym !== 'path' || pathCoversLength(g.lo, g.ro, r.length))) return g;
    return { L: r.length, A: g?.A ?? 1, B: g?.B ?? 1, sym: 'none',
      lo: [0, 0, 0, 0], ro: Array(4).fill(r.length), angL: 90, angR: 90, envelope: true };
  }
  // У проката со снятым слоем металла габарит детали меньше исходного.
  // Восстанавливаем номинал по четырём углам и внутренним стенкам.
  // Одна дуга или плоскость может состоять из нескольких граней.
  function stockSection(faces, axis, normal, widths, samples, wall, tol) {
    const cylinders = faces.filter(f => f.surf?.kind === 'cylinder' &&
      Math.abs(dot(norm(f.surf.a),axis)) > 1-1e-6);
    const sameCenter = (a,b) => len(cross(sub(a.p,b.p),axis)) < tol;
    const corners = [];
    for (const {outer,surf} of cylinders) {
      if (!outer) continue;
      if (corners.length && Math.abs(surf.r-corners[0].r) > tol) return;
      if (!corners.some(c => sameCenter(c,surf))) corners.push(surf);
      if (corners.length > 4) return;
    }
    if (corners.length !== 4) return;
    const radius = corners[0].r;
    const thicknesses = [];
    let complete = true;
    for (const c of corners) {
      const inner = cylinders.filter(f => !f.outer && f.surf.r < radius && sameCenter(c,f.surf));
      if (!inner.length) complete = false;
      for (const f of inner) thicknesses.push(c.r-f.surf.r);
    }
    // Только четыре подтверждённые пары дуг могут заменить оценку по стенкам.
    if (complete) {
      if (thicknesses.some(v => Math.abs(v-thicknesses[0]) >= tol)) return;
      wall = thicknesses[0];
    }
    if (!(wall > 0.2 && wall <= radius + tol)) return;
    const dirs = [normal, norm(cross(axis,normal))];
    const spans = [];
    let intact = 0;
    const positions = corners.map(() => 0);
    for (const [i,dir] of dirs.entries()) {
      const centers = corners.map(c => dot(c.p,dir));
      const lo = Math.min(...centers), hi = Math.max(...centers);
      if (hi-lo < 2*tol) return;
      for (const [k,x] of centers.entries()) {
        if (hi-x < tol) positions[k] |= 1 << i;
        else if (x-lo >= tol) return;
      }
      const span = hi-lo+2*radius;
      const pair = samples.filter(s => Math.abs(dot(dir,s.n)) > 0.9999);
      if (pair.length < 2) return;
      const offsets = pair.map(s => dot(dir,s.p0));
      const left = Math.min(...offsets), right = Math.max(...offsets);
      if (Math.abs(right-left-widths[i]) >= tol) return;
      for (const [pos,depth] of [[left,left-lo+radius],[right,hi+radius-right]]) {
        if (depth < -tol || depth > Math.min(0.5,wall/8)+1e-6) return;
        // Внутренняя плоскость должна касаться соответствующего внутреннего радиуса.
        if (!pair.some((s,j) => Math.abs(offsets[j]-pos)<tol && Math.abs(s.wall+depth-wall)<tol)) return;
        if (Math.abs(depth)<tol) intact++;
      }
      spans.push(span-widths[i]>tol ? span : widths[i]);
    }
    if (new Set(positions).size!==4 || (!complete && intact<3)) return;
    return { w:spans[0], h:spans[1], wall };
  }
  function analyze(text) { return analyzeModel(fromXT(text)); }
  function analyzeModel(model) {
    const E = model.edges, F = model.faces;
    const warnings = new Set();
    for (const e of E) if (e.g.approx) warnings.add('Есть кривые сложной формы — их длина посчитана приближённо');
    const allPts = []; for (const e of E) for (const p of e.g.pts) allPts.push(p);
    if (!allPts.length) throw new Error('Не удалось прочитать геометрию из файла');

    // face metrics
    for (const fc of F.values()) {
      const s = fc.surf; fc.pts = []; for (const e of fc.edges) for (const p of e.g.pts) fc.pts.push(p);
      fc.area = 0;
      if (s && s.kind === 'plane') {
        const N = norm(s.n), X = norm(s.x), Y = cross(N, X);
        const areas = (fc.loops || []).map(P => Math.abs(shoelace(P.map(p => [dot(p, X), dot(p, Y)]))));
        areas.sort((a, b) => b - a); fc.area = areas.length ? areas[0] - areas.slice(1).reduce((a, b) => a + b, 0) : 0;
      } else if (s && (s.kind === 'cylinder' || s.kind === 'cone')) {
        const A = norm(s.a), P0 = s.p, X = norm(s.x), Y = cross(A, X);
        let hs = fc.pts.map(p => dot(sub(p, P0), A)); const span = hs.length ? Math.max(...hs) - Math.min(...hs) : 0;
        const ang = fc.pts.map(p => { const d = sub(p, P0); return Math.atan2(dot(d, Y), dot(d, X)); }).sort((a, b) => a - b);
        let gap = 0; for (let i = 0; i < ang.length; i++) { const g = i ? ang[i] - ang[i - 1] : ang[0] + 2 * Math.PI - ang[ang.length - 1]; gap = Math.max(gap, g); }
        const cov = ang.length ? Math.max(0, 2 * Math.PI - gap) : 0;
        fc.area = s.r * (cov > 6.0 ? 2 * Math.PI : cov) * span;
      }
    }

    // tube axis: direction maximising area of faces "parallel" to it
    const dirs = [];
    const addDir = d => { d = norm(d); if (!dirs.some(x => Math.abs(dot(x, d)) > 0.9999)) dirs.push(d); };
    for (const fc of F.values()) if (fc.surf && fc.surf.kind === 'cylinder') addDir(fc.surf.a);
    for (const e of E) if (e.kind === 'line' && e.dir) addDir(e.dir);
    if (!dirs.length) throw new Error('Не удалось определить ось трубы');
    const compat = (fc, d) => {
      const s = fc.surf; if (!s) return false;
      if (s.kind === 'plane') return Math.abs(dot(norm(s.n), d)) < 1e-4;
      if (s.kind === 'cylinder') return Math.abs(dot(norm(s.a), d)) > 1 - 1e-6;
      return false;
    };
    let axis = dirs[0], best = -1;
    for (const d of dirs) { let sc = 0; for (const fc of F.values()) if (compat(fc, d)) sc += fc.area; if (sc > best) { best = sc; axis = d; } }

    // 2D projection on plane perpendicular to axis
    let U = norm(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), V = cross(axis, U);
    const to2 = p => [dot(p, U), dot(p, V)];
    const H = hull2(allPts.map(to2));
    const tol = 0.05;
    for (const fc of F.values()) {
      fc.outer = compat(fc, axis) && fc.pts.length > 0 && fc.pts.every(p => distToPoly(to2(p), H) < tol);
    }
    if (![...F.values()].some(f => f.outer)) throw new Error('Не найдена наружная поверхность трубы (профиль не выпуклый?)');
    const { paths, tabFaces, capAreas } = endTabs(F, axis, tol);
    const r1 = x => Math.round(x * 10) / 10;
    // толщина стенки
    let t = Infinity;
    const faces = [...F.values()];
    const wallSamples = [];
    for (const o of faces) {
      if (!o.outer || !o.surf) continue;
      if (o.surf.kind === 'plane') {
        const n = norm(o.surf.n), p0 = o.surf.p;
        let wall = Infinity;
        for (const f of faces) if (!f.outer && f.surf && f.surf.kind === 'plane' && compat(f, axis) && Math.abs(dot(norm(f.surf.n), n)) > 0.9999) {
          if (tabFaces.has(f)) continue;
          const d = Math.abs(dot(sub(f.surf.p, p0), n));
          if (d <= 0.2) continue;
          t = Math.min(t, d);
          // Маленькая грань паза или шипа не представляет всю стенку.
          if (o.area > 0 && f.area >= o.area / 4) wall = Math.min(wall, d);
        }
        if (isFinite(wall)) wallSamples.push({ n, p0, wall, face: o });
      } else if (o.surf.kind === 'cylinder') {
        const a = norm(o.surf.a), c0 = o.surf.p;
        for (const f of faces) if (!f.outer && f.surf && f.surf.kind === 'cylinder' && Math.abs(dot(norm(f.surf.a), a)) > 0.9999) {
          const dv = sub(f.surf.p, c0); const off = len(sub(dv, mul(a, dot(dv, a))));
          const d = o.surf.r - f.surf.r; if (off < 0.05 && d > 0.2 && d < t) t = d;
        }
      }
    }

    // ---- открытый профиль (уголок, швеллер): часть выпуклой оболочки сечения не покрыта наружными гранями
    const segs = []; let PER = 0;
    for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); segs.push({ a, b, s0: PER, L }); PER += L; }
    const sOf = q => { let best = Infinity, sv = 0; for (const g of segs) { const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1]; let tt = g.L ? ((q[0] - g.a[0]) * dx + (q[1] - g.a[1]) * dy) / (g.L * g.L) : 0; tt = Math.max(0, Math.min(1, tt)); const d = Math.hypot(q[0] - g.a[0] - tt * dx, q[1] - g.a[1] - tt * dy); if (d < best) { best = d; sv = g.s0 + tt * g.L; } } return sv; };
    const intervalOf = P2 => { // дуга периметра [s0, s1] (с переходом через 0), которую занимают точки
      const ss = P2.map(sOf).sort((x, y) => x - y); if (!ss.length) return null;
      let gi = -1, gmax = PER - ss[ss.length - 1] + ss[0];
      for (let i = 1; i < ss.length; i++) if (ss[i] - ss[i - 1] > gmax) { gmax = ss[i] - ss[i - 1]; gi = i; }
      return gi < 0 ? [ss[0], ss[ss.length - 1]] : [ss[gi], ss[gi - 1] + PER];
    };
    const splitTube = splitTubeSection(faces, axis, t, tol);
    if (splitTube) {
      for (const face of faces) if (face.surf?.kind === 'plane') face.outer = false;
    }
    const outerF = faces.filter(f => f.outer);
    for (const f of outerF) f.iv = intervalOf(f.pts.map(to2));
    // покрытие периметра
    const cov = []; for (const f of outerF) if (f.iv) { const [a, b] = f.iv; if (b <= PER) cov.push([a, b]); else { cov.push([a, PER]); cov.push([0, b - PER]); } }
    cov.sort((x, y) => x[0] - y[0]);
    let openGap = null; {
      const M = []; for (const c of cov) { const m = M[M.length - 1]; if (m && c[0] <= m[1] + 1e-3) m[1] = Math.max(m[1], c[1]); else M.push(c.slice()); }
      if (M.length) { let best = PER - M[M.length - 1][1] + M[0][0], g = [M[M.length - 1][1], M[0][0] + PER];
        for (let i = 1; i < M.length; i++) { const d = M[i][0] - M[i - 1][1]; if (d > best) { best = d; g = [M[i - 1][1], M[i][0]]; } }
        if (best > 0.12 * PER && best > 2 * (isFinite(t) ? t : 1)) openGap = { s0: g[0], s1: g[1], len: best }; }
    }
    let kind = 'closed', chanWeb = null;
    if (openGap && !splitTube && isFinite(t)) {
      // Две широкие перпендикулярные полки подтверждают толщину независимо от мелких пазов.
      const largest = outerF.reduce((a, f) => Math.max(a, f.area || 0), 0);
      const main = wallSamples.filter(s => s.face.area >= largest * 0.25);
      const pair = main.find(a => main.some(b => Math.abs(dot(a.n,b.n)) < 0.001 && Math.abs(a.wall-b.wall) < tol));
      if (pair && pair.wall > t && pair.wall * 2 < openGap.len) t = pair.wall;
      // торцы полок (кромки шириной ~t у края разрыва) — не режутся отдельно и не входят в путь реза
      const w = 2.6 * t, cyc = x => ((x % PER) + PER) % PER;
      const inRange = (iv, a, b) => { const x0 = cyc(iv[0]), L = iv[1] - iv[0]; const A = cyc(a); const off = cyc(x0 - A); return off + L <= cyc(b - a) + 1e-6; };
      for (const f of outerF) if (f.iv && (inRange(f.iv, openGap.s0 - w, openGap.s0) || inRange(f.iv, openGap.s1, openGap.s1 + w))) f.tip = true;
      const legs = outerF.filter(f => !f.tip && f.surf.kind === 'plane');
      // нормаль полки — наружу от центра сечения (в IGES/STEP направление нормали у плоскости бывает любым)
      const hc = centroid2(H);
      const outN = f => { let n = norm(f.surf.n); const P2 = f.pts.map(to2); if (!P2.length) return n;
        const fc = [P2.reduce((s2, p) => s2 + p[0], 0) / P2.length, P2.reduce((s2, p) => s2 + p[1], 0) / P2.length];
        if ((fc[0] - hc[0]) * dot(n, U) + (fc[1] - hc[1]) * dot(n, V) < 0) n = mul(n, -1); return n; };
      const ns = []; for (const f of legs) { const n = outN(f); if (!ns.some(m => Math.abs(dot(m, n)) > 0.999 && dot(m, n) > 0)) ns.push(n); }
      kind = ns.length >= 3 ? 'channel' : 'angle';
      // стенка швеллера — та сторона, у которой нет противоположной (полки смотрят в разные стороны)
      // (у С-образного профиля напротив стенки есть отгибы — берём сторону, которая шире своей противоположной)
      if (kind === 'channel') { const wOf = n => legs.reduce((a, f) => { const d = dot(outN(f), n), wd = f.iv ? f.iv[1] - f.iv[0] : 0; return a + (d > 0.999 ? wd : d < -0.999 ? -wd : 0); }, 0);
        chanWeb = ns.slice().sort((x, y) => wOf(y) - wOf(x))[0]; }
    }
    const pathLen = PER - (openGap ? openGap.len : 0) - outerF.filter(f => f.tip && f.iv).reduce((s2, f) => s2 + (f.iv[1] - f.iv[0]), 0);

    // cut edges
    const profileEdges = E.map(e => paths.get(e) || e);
    const cut = profileEdges.filter(e => { const a = F.get(e.faces[0]), b = F.get(e.faces[1]);
      if ((a && a.tip) || (b && b.tip)) return false; // кромки полок открытого профиля
      return (!!(a && a.outer)) !== (!!(b && b.outer)); });

    // group into contours by shared vertices
    const parent = new Map(); const fnd = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const uni = (a, b) => parent.set(fnd(a), fnd(b));
    for (const e of cut) { parent.set('e' + e.id, 'e' + e.id); }
    const vOwner = new Map();
    for (const e of cut) for (const v of [e.va, e.vb]) if (v) { if (vOwner.has(v)) uni('e' + e.id, vOwner.get(v)); else vOwner.set(v, 'e' + e.id); }
    const groups = new Map();
    for (const e of cut) { const r = fnd('e' + e.id); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(e); }

    const hs = allPts.map(p => dot(p, axis));
    const zmin = Math.min(...hs), zmax = Math.max(...hs);
    const [cx, cy] = centroid2(H);
    const contours = [], endPts = [];
    let gid = -1;
    for (const es of groups.values()) {
      gid++;
      const L = es.reduce((s, e) => s + e.g.len, 0);
      const pts = []; for (const e of es) { const q = e.g.pts; for (let i = 0; i < q.length; i++) { pts.push(q[i]); if (i + 1 < q.length) for (let k = 1; k < 24; k++) pts.push(add(q[i], mul(sub(q[i + 1], q[i]), k / 24))); } }
      const ang = pts.map(p => { const q = to2(p); return Math.atan2(q[1] - cy, q[0] - cx); }).sort((a, b) => a - b);
      let gap = 0; for (let i = 0; i < ang.length; i++) { const g = i ? ang[i] - ang[i - 1] : ang[0] + 2 * Math.PI - ang[ang.length - 1]; gap = Math.max(gap, g); }
      let isEnd = gap < Math.PI / 4; // wraps around the whole profile
      if (kind !== 'closed') { const iv = intervalOf(pts.map(to2)); isEnd = !!iv && (iv[1] - iv[0]) >= 0.85 * pathLen; }
      const zs = pts.map(p => dot(p, axis));
      // Общий контур с продольными резами нельзя удалить отключением торцовки.
      if (splitTube && Math.min(...zs) <= zmin + tol && Math.max(...zs) >= zmax - tol) isEnd = false;
      let label = isEnd ? 'Торец' : 'Вырез';
      let key = label;
      if (!isEnd && es.length === 1 && es[0].ring && es[0].r) {
        const d = Math.round(es[0].r * 2 * 100) / 100; label = 'Отверстие Ø' + d; key = label;
      } else if (!isEnd && es.length > 1 && es.every(e => e.kind === 'circle' && e.r && Math.abs(e.r - es[0].r) < 0.01) && Math.abs(L - 2 * Math.PI * es[0].r) < 0.005 * L) {
        const d = Math.round(es[0].r * 2 * 100) / 100; label = 'Отверстие Ø' + d; key = label; // окружность из нескольких дуг
      }
      contours.push({ isEnd, label, key, len: L, gid, z: (Math.min(...zs) + Math.max(...zs)) / 2 - zmin });
      if (isEnd) endPts.push({ z: zs.reduce((a, b) => a + b, 0) / zs.length, pts });
    }
    contours.sort((a, b) => a.z - b.z);

    // profile description
    const us = H.map(p => p[0]), vs = H.map(p => p[1]);
    let w = Math.max(...us) - Math.min(...us), h = Math.max(...vs) - Math.min(...vs);
    // align to outer planar faces if present
    const op = [...F.values()].find(f => f.outer && f.surf.kind === 'plane');
    if (op) {
      const n = norm(op.surf.n); const a2 = [dot(n, U), dot(n, V)]; const b2 = [-a2[1], a2[0]];
      const pa = H.map(p => p[0] * a2[0] + p[1] * a2[1]), pb = H.map(p => p[0] * b2[0] + p[1] * b2[1]);
      w = Math.max(...pa) - Math.min(...pa); h = Math.max(...pb) - Math.min(...pb);
    }
    const round = kind === 'closed' && ![...F.values()].some(f => f.outer && f.surf.kind === 'plane');
    // Разбитые на несколько граней наружные плоскости учитываем по одному разу.
    if (kind === 'closed' && wallSamples.length >= 3) {
      const sides = [];
      for (const sample of wallSamples) {
        const same = sides.some(s => Math.abs(dot(s.n, sample.n)) > 0.9999 &&
          Math.abs(dot(sub(s.p0, sample.p0), s.n)) < tol);
        if (!same) sides.push(sample);
      }
      for (const { wall } of sides) {
        const matching = sides.filter(s => Math.abs(s.wall - wall) < tol);
        if (matching.length >= 3 && matching.length > sides.length / 2) {
          t = wall;
          break;
        }
      }
    }
    // Меняем только профиль заготовки. Контуры реза, площадь и торцы остаются фактическими.
    if (kind === 'closed' && op && !splitTube && wallSamples.length >= 4) {
      const stock = stockSection(faces,axis,norm(op.surf.n),[w,h],wallSamples,t,tol);
      if (stock) { w = stock.w; h = stock.h; t = stock.wall; }
    }
    const thick = isFinite(t) ? r1(t) : null;
    let pa_ = r1(Math.max(w, h)), pb_ = r1(Math.min(w, h));
    if (kind === 'channel' && chanWeb) { // высота — поперёк полок (вдоль стенки), полка — по нормали к стенке
      const g2 = [dot(chanWeb, U), dot(chanWeb, V)];
      const along = H.map(p => p[0] * g2[0] + p[1] * g2[1]), across = H.map(p => -p[0] * g2[1] + p[1] * g2[0]);
      pb_ = r1(Math.max(...along) - Math.min(...along)); pa_ = r1(Math.max(...across) - Math.min(...across));
    }
    if (splitTube) w = h = 2 * splitTube.r;
    const profile = round ? 'Ø' + r1(Math.max(w, h)) : pa_ + '×' + pb_;
    const prof = { type: round ? 'round' : kind === 'angle' ? 'angle' : kind === 'channel' ? 'channel' : 'rect', a: round ? r1(Math.max(w, h)) : pa_, b: round ? '' : pb_, t: thick };

    // end shape for nesting: axial position of each end at the 4 corners of the profile box
    let shape = null, fr = null;
    {
      let dA = [1, 0];
      if (op) { const n = norm(op.surf.n); dA = [dot(n, U), dot(n, V)]; }
      const dB = [-dA[1], dA[0]];
      const pa = H.map(p => p[0] * dA[0] + p[1] * dA[1]), pb = H.map(p => p[0] * dB[0] + p[1] * dB[1]);
      // Центрировать на хлысте по оси трубы, даже если вырез сместил габарит.
      const center = splitTube && to2(splitTube.p);
      const aMin = splitTube ? center[0] - splitTube.r : Math.min(...pa);
      const aMax = splitTube ? center[0] + splitTube.r : Math.max(...pa);
      const bMin = splitTube ? center[1] - splitTube.r : Math.min(...pb);
      const bMax = splitTube ? center[1] + splitTube.r : Math.max(...pb);
      const A = aMax - aMin, B = bMax - bMin;
      const corner = k => { const ca = (k >> 1) ? aMax : aMin, cb = (k & 1) ? bMax : bMin; return [ca * dA[0] + cb * dB[0], ca * dA[1] + cb * dB[1]]; };
      const sorted = endPts.slice().sort((x, y) => x.z - y.z);
      const atCorners = e => [0, 1, 2, 3].map(k => { const c = corner(k); let best = Infinity, z = 0; for (const p of e.pts) { const q = to2(p); const d = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2; if (d < best) { best = d; z = dot(p, axis); } } return z - zmin; });
      // у скруглённых углов ближайшая к углу точка торца — не самая выступающая: сдвигаем торец так, чтобы ни одна точка не вылезала за раскладку
      const bil = (v, q) => { const u = A ? ((q[0] * dA[0] + q[1] * dA[1]) - aMin) / A : 0, w = B ? ((q[0] * dB[0] + q[1] * dB[1]) - bMin) / B : 0; return v[0] * (1 - u) * (1 - w) + v[1] * (1 - u) * w + v[2] * u * (1 - w) + v[3] * u * w; };
      const over = (e, v, left) => { let m = 0; for (const p of e.pts) { const d = left ? bil(v, to2(p)) - (dot(p, axis) - zmin) : (dot(p, axis) - zmin) - bil(v, to2(p)); if (d > m) m = d; } return m; };
      const L = zmax - zmin;
      // плоский торец (прямой или косой рез): положение на углах габарита — точно по плоскости реза, тогда зазор в раскладке выходит ровно заданным
      const planeAt = e => {
        const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], T = [0, 0, 0];
        const ab = p => { const q = to2(p); return [1, (q[0] * dA[0] + q[1] * dA[1]) - aMin - A / 2, (q[0] * dB[0] + q[1] * dB[1]) - bMin - B / 2]; };
        for (const p of e.pts) { const r = ab(p), z = dot(p, axis) - zmin; for (let i = 0; i < 3; i++) { T[i] += r[i] * z; for (let j = 0; j < 3; j++) S[i][j] += r[i] * r[j]; } }
        const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        const D = det(S); if (!(Math.abs(D) > 1e-9)) return null;
        const c = [0, 1, 2].map(i => det(S.map((row, r) => row.map((v, j) => j === i ? T[r] : v))) / D);
        for (const p of e.pts) { const r = ab(p); if (Math.abs(c[0] + c[1] * r[1] + c[2] * r[2] - (dot(p, axis) - zmin)) > 0.02) return null; }
        return [0, 1, 2, 3].map(k => c[0] + c[1] * ((k >> 1) ? A / 2 : -A / 2) + c[2] * ((k & 1) ? B / 2 : -B / 2));
      };
      const leftEnd = sorted.length >= 1 && sorted[0].z - zmin < L / 2 ? sorted[0] : null;
      const right = sorted.length && sorted[sorted.length - 1].z - zmin >= L / 2 ? sorted[sorted.length - 1] : null;
      const endAt = (e, left) => { const pl = planeAt(e); if (pl) return pl; const v = atCorners(e), d = over(e, v, left); return v.map(x => left ? x - d : x + d); };
      const lo = leftEnd ? endAt(leftEnd, true) : [0, 0, 0, 0];
      const ro = right ? endAt(right, false) : [L, L, L, L];
      const mn = Math.min(...lo); for (let k = 0; k < 4; k++) { lo[k] -= mn; ro[k] -= mn; }
      const angOf = (v, sgn) => { const sa = Math.abs(v[2] - v[0]), sb = Math.abs(v[1] - v[0]); const sp = Math.max(sa, sb); if (sp < 0.05) return 90; return Math.atan2(sa >= sb ? A : B, sp) * 180 / Math.PI; };
      // система координат детали для выкладки на хлыст: x — вдоль оси от нуля формы, a/b — по сторонам габарита сечения
      const e1 = add(mul(U, dA[0]), mul(V, dA[1])), e2 = add(mul(U, dB[0]), mul(V, dB[1]));
      fr = { ax: axis, e1, e2, x0: zmin + mn, a0: aMin, b0: bMin, box: [0, A, 0, B], kind: 'box' };
      shape = { L: Math.max(L, ...ro), A: r1(A), B: r1(B), sym: kind === 'angle' ? (Math.abs(A - B) < 0.05 ? 'angleEq' : 'angle') : kind === 'channel' ? 'channel' : round || Math.abs(A - B) < 0.05 ? 'square' : 'rect', lo: lo.map(v => Math.round(v * 100) / 100), ro: ro.map(v => Math.round(v * 100) / 100), angL: angOf(lo), angR: angOf(ro) };
      // открытый профиль: форма торцов — по точкам вдоль наружных полок (от кромки одной полки до кромки другой)
      if (kind !== 'closed' && openGap) {
        const NS = 17, pathS0 = openGap.s1, pathS1 = openGap.s0 + (openGap.s0 < openGap.s1 ? PER : 0);
        const tipW = 0.5;
        const at = sv => { sv = ((sv % PER) + PER) % PER; for (const g of segs) if (sv >= g.s0 - 1e-9 && sv <= g.s0 + g.L + 1e-9) { const tt = g.L ? (sv - g.s0) / g.L : 0; return [g.a[0] + (g.b[0] - g.a[0]) * tt, g.a[1] + (g.b[1] - g.a[1]) * tt]; } return H[0]; };
        const samp = []; for (let k = 0; k < NS; k++) samp.push(at(pathS0 + tipW + (pathS1 - pathS0 - 2 * tipW) * k / (NS - 1)));
        // положение торца в точке: ближайшая точка контура торца; для левого торца — дальняя по оси (там начинается металл)
        const zAt = (e, q, left) => { let bd = Infinity; for (const p of e.pts) { const d = Math.hypot(to2(p)[0] - q[0], to2(p)[1] - q[1]); if (d < bd) bd = d; }
          let z = left ? -Infinity : Infinity; for (const p of e.pts) { const q2 = to2(p); if (Math.hypot(q2[0] - q[0], q2[1] - q[1]) <= bd + 0.3) { const zz = dot(p, axis); z = left ? Math.max(z, zz) : Math.min(z, zz); } } return z - zmin; };
        const Lp = zmax - zmin;
        const leftE = leftEnd, rightE = right;
        const plo = samp.map(q => leftE ? zAt(leftE, q, true) : 0), pro = samp.map(q => rightE ? zAt(rightE, q, false) : Lp);
        // Узкий шип может попасть между отсчётами. Для неплоского торца с
        // продольной ступенью резервируем весь выступ, сохраняя другой торец.
        const stepped = e => e && !planeAt(e) && e.pts.some((p,i) => {
          if (!i) return false;
          const d = sub(p,e.pts[i-1]);
          return len(cross(d,axis)) < 1e-5 && Math.abs(dot(d,axis)) > 1e-4;
        });
        const guardL = stepped(leftE), guardR = stepped(rightE);
        if (guardL) plo.fill(0);
        if (guardR) pro.fill(Lp);
        // Один связный контур может идти по обеим полкам от начала до конца детали.
        // Стыковка допустима только по двум торцам, покрывающим реальный габарит.
        const shift = Math.min(...plo);
        const rounded = values => values.map(x => Math.round((x - shift) * 100) / 100);
        const pathLo = rounded(plo), pathRo = rounded(pro);
        const canJoin = leftE && rightE && pathCoversLength(plo, pro, Lp) && pathCoversLength(pathLo, pathRo, Lp);
        const mn = canJoin ? shift : 0;
        const symm = kind === 'channel' || Math.abs(pa_ - pb_) < 0.05;
        if (canJoin) {
          Object.assign(shape, { L: Math.max(Lp, ...pathRo), sym: 'path', guardedL: !!guardL, guardedR: !!guardR, symmetric: symm, lo: pathLo, ro: pathRo });
        } else {
          const { A, B } = shape;
          shape = { ...nestingShape({length: Lp}), A, B };
          warnings.add('Стыковка по форме торцов недоступна — раскладка по полной длине детали');
        }
        // открытый профиль: ось a — по хорде от кромки первой полки к кромке последней (одинаково для всех деталей профиля)
        const c0 = samp[0], c1 = samp[NS - 1]; const cl = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) || 1; const u2 = [(c1[0] - c0[0]) / cl, (c1[1] - c0[1]) / cl], v2 = [-u2[1], u2[0]];
        const pe1 = add(mul(U, u2[0]), mul(V, u2[1])), pe2 = add(mul(U, v2[0]), mul(V, v2[1]));
        const pa = H.map(q => (q[0] - c0[0]) * u2[0] + (q[1] - c0[1]) * u2[1]), pb = H.map(q => (q[0] - c0[0]) * v2[0] + (q[1] - c0[1]) * v2[1]);
        fr = { ax: axis, e1: pe1, e2: pe2, x0: zmin + mn, a0: c0[0] * u2[0] + c0[1] * u2[1], b0: c0[0] * v2[0] + c0[1] * v2[1], box: [Math.min(...pa), Math.max(...pa), Math.min(...pb), Math.max(...pb)], C: cl, kind: 'path' };
      }
    }
    // углы торцов к оси — по плоскости, в которой лежит контур торца
    const endAng = endPts.slice().sort((x, y) => x.z - y.z).map(ep => {
      const P = ep.pts; const c = mul(P.reduce((a, q) => add(a, q), [0, 0, 0]), 1 / P.length);
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const q of P) { const d = sub(q, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += d[i] * d[j]; }
      const n = smallestEig(A); let flat = 0; for (const q of P) flat = Math.max(flat, Math.abs(dot(sub(q, c), n)));
      if (flat > 0.5) return null; // не плоский торец (седло и т.п.)
      return Math.asin(Math.min(1, Math.abs(dot(n, axis)))) * 180 / Math.PI;
    });
    if (shape && !shape.envelope && endAng.length === 2) { if (endAng[0] !== null) shape.angL = endAng[0]; if (endAng[1] !== null) shape.angR = endAng[1]; }
    // для 3D-просмотра: рёбра (0,1 мм), номер контура реза у режущих
    const cutOf = new Map(); let ci = 0; for (const es of groups.values()) { for (const e of es) cutOf.set(e, ci); ci++; }
    const q1 = v => Math.round(v * 10) / 10;
    const dp3 = (P, tol) => { // упрощение ломаной (Дуглас — Пекер)
      if (P.length < 3) return P;
      const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]];
      while (st.length) { const [a, b] = st.pop(); const A = P[a], B = P[b], ab = sub(B, A), L = len(ab); let bi = -1, bd = tol;
        for (let i = a + 1; i < b; i++) { const d = L > 1e-9 ? len(cross(sub(P[i], A), ab)) / L : len(sub(P[i], A)); if (d > bd) { bd = d; bi = i; } }
        if (bi >= 0) { keep[bi] = 1; st.push([a, bi], [bi, b]); } }
      return P.filter((_, i) => keep[i]);
    };
    const view = profileEdges.map(e => ({ p: dp3(e.g.pts, 0.05).map(p => [q1(p[0]), q1(p[1]), q1(p[2])]), c: cutOf.has(e) ? cutOf.get(e) : -1 }));
    // площадь под покрытие: наружная (грани наружной оболочки) и полная (все грани: снаружи, внутри, торцы)
    const allF = [...F.values()];
    const unknown = allF.some(f => !(f.area > 0) && f.pts.length > 2);
    let areaOuter = outerF.reduce((s2, f) => s2 + (f.area || 0), 0), areaFull = allF.reduce((s2, f) => s2 + (f.area || 0), 0), areaApprox = false;
    if (unknown || !(areaOuter > 0)) { // грани сложной формы — по периметру сечения
      areaOuter = Math.max(areaOuter, (PER - (openGap ? openGap.len : 0)) * (zmax - zmin));
      if (!(areaFull > 1.5 * areaOuter)) areaFull = 2 * areaOuter;
      areaApprox = true;
    }
    // площадь сечения, мм² — по плоскому торцу, который закрывает всё сечение (для точного веса: у горячекатаного швеллера полки толще стенки)
    { const hullA = Math.abs(shoelace(H)); let sa = 0;
      for (const fc of F.values()) { const sf = fc.surf; if (!sf || sf.kind !== 'plane' || !(fc.area > 0) || fc.pts.length < 3) continue;
        const c = Math.abs(dot(norm(sf.n), axis)); if (c < 0.15) continue;
        if (Math.abs(shoelace(hull2(fc.pts.map(to2)))) < 0.98 * hullA) continue;
        sa = Math.max(sa, (fc.area + (capAreas.get(fc) || 0)) * c); }
      if (sa > 0 && sa <= hullA * 1.001) prof.area = Math.round(sa * 100) / 100; }
    if (splitTube) {
      // Для прямого сектора площадь детали задают дуги, закупается целая труба.
      prof.stockArea = Math.PI * t * (2 * splitTube.r - t);
      const arcAt = z => cut.filter(e => e.kind === 'circle' &&
        e.g.pts.every(p => Math.abs(dot(p, axis) - z) < tol))
        .reduce((sum, e) => sum + e.g.len, 0);
      const arc = arcAt(zmin);
      if (arc > 0 && Math.abs(arc - arcAt(zmax)) < tol) {
        prof.area = arc * t * (1 - t / (2 * splitTube.r));
      }
    }
    return { length: zmax - zmin, profile: profile + (thick ? '×' + String(thick).replace('.', ',') : ''), prof, shape, contours, warnings: [...warnings], ver: VER, nEdges: E.length, nFaces: F.size, view: { edges: view, axis }, fr, endAng, areaOuter, areaFull, areaApprox };
  }

  // summary for a torcovka mode: 'both' | 'one' | 'none'
  function summarize(res, mode) {
    const ends = res.contours.filter(c => c.isEnd).sort((a, b) => b.len - a.len);
    const keepN = mode === 'none' ? 0 : mode === 'one' ? Math.min(1, ends.length) : ends.length;
    const keptEnds = ends.slice(0, keepN);
    const others = res.contours.filter(c => !c.isEnd);
    const endsLen = keptEnds.reduce((s, c) => s + c.len, 0);
    const otherLen = others.reduce((s, c) => s + c.len, 0);
    const groups = new Map();
    for (const c of others) { const g = groups.get(c.key) || { label: c.label, n: 0, len: 0 }; g.n++; g.len += c.len; groups.set(c.key, g); }
    return { total: endsLen + otherLen, endsLen, nEndsKept: keepN, nEndsFound: ends.length, endLens: ends.map(c => c.len), otherLen, pierces: keepN + others.length, groups: [...groups.values()] };
  }

  root.XTCut = { VER, buildModel, edgeGeom, analyze, analyzeModel, nestingShape, fromXT, summarize, scan, resolve, bodyText, vec: { sub, add, mul, dot, cross, len, norm } };
  if (typeof module !== 'undefined') module.exports = root.XTCut;
})(typeof window !== 'undefined' ? window : globalThis);
