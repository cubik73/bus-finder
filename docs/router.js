// Journey planner over the compact timetable. Runs in the page and in Node (tests).
(function (g) {
const PACE = { slow: 55, average: 75, fast: 95 }; // metres/min: about 2, 2.8 and 3.5 mph
const WIGGLE = 1.3, CHANGE = 2, INF = 1e9; // straight line to street, spare minutes per change
const metres = (a, b, c, d) => Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos(a * Math.PI / 180));
const walkMins = (m, pace = 'average') => Math.ceil(m * WIGGLE / PACE[pace]);
const undelta = a => { let t = 0; return a.map(x => t += x); };

function load(n) {
  const prof = n.profiles.map(p => { const dep = undelta(p[0]); return { dep, arr: p[1] ? undelta(p[1]) : dep }; });
  const S = n.stops.map((s, id) => ({ id, name: s[0], ind: s[1], area: s[2], lat: s[3], lon: s[4], dir: s[5], atco: s[6] }));
  const P = n.patterns.map((p, id) => {
    const trips = []; for (let i = 0; i < p[5].length; i += 3) trips.push({ b: p[5][i], f: prof[p[5][i + 1]], m: n.masks[p[5][i + 2]] });
    return { id, route: n.routes[p[0]][0], op: n.routes[p[0]][1], head: p[1], stops: p[2], noOn: new Set(p[3]), noOff: new Set(p[4]), trips };
  });
  const at = S.map(() => []);
  P.forEach(p => p.stops.forEach((s, i) => at[s].push([p, i])));
  const order = S.slice().sort((a, b) => a.lat - b.lat);
  const foot = S.map(() => []), R = 350, dLat = R / 111320;
  order.forEach((a, i) => { for (let j = i + 1; j < order.length && order[j].lat - a.lat <= dLat; j++) {
    const m = metres(a.lat, a.lon, order[j].lat, order[j].lon);
    if (m <= R) { foot[a.id].push([order[j].id, m]); foot[order[j].id].push([a.id, m]); } } });
  return { S, P, at, foot, first: n.first, built: n.built, days: n.masks[0].length, cache: new Map() };
}
// day index of an ISO date within the masks
const dayIndex = (N, iso) => Math.round((Date.parse(iso + 'T00:00Z') - Date.parse(N.first + 'T00:00Z')) / 864e5);

// Trips running on a day, including last night's after midnight and tomorrow's early ones
function active(N, d) {
  if (N.cache.has(d)) return N.cache.get(d);
  const out = N.P.map(p => { const r = [];
    for (const t of p.trips) for (const o of [-1, 0, 1]) if (t.m[d + o] === '1') {
      const b = t.b + o * 1440; if (b + t.f.arr[t.f.arr.length - 1] >= 0 && b < 1800) r.push({ b, dep: t.f.dep, arr: t.f.arr });
    }
    return r.sort((x, y) => x.b - y.b); });
  // The same bus is sometimes filed twice with a stop or a minute changed: keep one
  const seen = new Map();
  N.P.forEach(p => { out[p.id] = out[p.id].filter(t => {
    const k = [p.route, p.op, p.head, t.b, p.stops[0], p.stops[p.stops.length - 1]].join('|'), had = seen.get(k) || [];
    if (had.some(h => Math.abs(h.end - t.arr[t.arr.length - 1]) <= 3 && p.stops.filter(s => h.set.has(s)).length >= .8 * Math.max(h.set.size, new Set(p.stops).size))) return false;
    had.push({ end: t.arr[t.arr.length - 1], set: new Set(p.stops) }); seen.set(k, had); return true; }); });
  if (N.cache.size > 6) N.cache.clear();
  N.cache.set(d, out); return out;
}
function nearby(N, pt, max, pace) {
  const all = N.S.map(s => [s.id, walkMins(metres(pt.lat, pt.lon, s.lat, s.lon), pace)]).sort((a, b) => a[1] - b[1]);
  const r = all.filter(x => x[1] <= max);
  return { list: r.length ? r : all.slice(0, 2), far: !r.length };
}
const legOf = (p, t, i, j) => ({ p, t, i, j, dep: t.b + t.dep[i], arr: t.b + t.arr[j] });

function search(N, A, acc, egr, t0, pace) {
  const n = N.S.length, eW = new Map(egr), aW = new Map(acc), found = [];
  let ready = new Float64Array(n).fill(INF), best = new Float64Array(n).fill(INF);
  const via = [];
  let marked = new Set(); via[0] = new Map();
  acc.forEach(([s, w]) => { ready[s] = t0 + w; marked.add(s); });
  let goal = INF;
  for (let k = 1; k <= 3 && marked.size; k++) {
    const Q = new Map();
    marked.forEach(s => N.at[s].forEach(([p, i]) => { if (!Q.has(p) || Q.get(p) > i) Q.set(p, i); }));
    const bus = new Map(); let end = null;
    Q.forEach((i0, p) => { let t = null, on = -1; const T = A[p.id];
      for (let i = i0; i < p.stops.length; i++) { const s = p.stops[i];
        if (t && !p.noOff.has(i)) { const a = t.b + t.arr[i];
          if (a < best[s] && a < goal) { best[s] = a; bus.set(s, legOf(p, t, on, i)); }
          if (eW.has(s)) { const w = eW.get(s), c = a + w * 1.5; if (c < goal) { goal = c; end = { leg: legOf(p, t, on, i), w }; } } }
        if (marked.has(s) && !p.noOn.has(i)) { let b = null, bd = t ? t.b + t.dep[i] : INF;
          for (const x of T) { const d = x.b + x.dep[i]; if (d >= ready[s] && d < bd) { b = x; bd = d; } }
          if (b) { t = b; on = i; } } } });
    via[k] = new Map(); const nx = new Float64Array(n).fill(INF); marked = new Set();
    const put = (s, r, from) => { if (r < nx[s]) { nx[s] = r; via[k].set(s, from); marked.add(s); } };
    bus.forEach((leg, s) => { put(s, leg.arr + CHANGE, { leg, w: 0 }); N.foot[s].forEach(([q, m]) => { const w = walkMins(m, pace); put(q, leg.arr + w + CHANGE, { leg, w }); }); });
    if (end) { // rebuild
      const legs = [end.leg]; let ok = true;
      for (let q = k - 1; q > 0; q--) { const f = via[q].get(legs[0].p.stops[legs[0].i]); if (!f) { ok = false; break; } legs[0].walk = f.w; legs.unshift(f.leg); }
      if (ok) found.push(finish(N, aW, legs, end.w, t0));
    }
    ready = nx;
  }
  return found;
}
// Same first bus, but boarded at the nearest stop that still catches it
function finish(N, aW, legs, wOut, t0) {
  const L = legs[0]; let bi = L.i, bw = aW.get(L.p.stops[L.i]);
  for (let i = 0; i < L.j; i++) { const w = aW.get(L.p.stops[i]);
    if (w !== undefined && !L.p.noOn.has(i) && w < bw && L.t.b + L.t.dep[i] - w >= t0) { bw = w; bi = i; } }
  legs = legs.slice(); legs[0] = legOf(L.p, L.t, bi, L.j);
  return { legs, wIn: bw, wOut, leave: legs[0].dep - bw, arr: legs[legs.length - 1].arr + wOut };
}
function directs(N, A, acc, egr, from, to) {
  const aW = new Map(acc), eW = new Map(egr), out = [];
  for (const p of N.P) for (const t of A[p.id]) { let b = null;
    for (let i = 0; i < p.stops.length; i++) { const w = aW.get(p.stops[i]); if (w === undefined || p.noOn.has(i)) continue;
      for (let j = i + 1; j < p.stops.length; j++) { const e = eW.get(p.stops[j]); if (e === undefined || p.noOff.has(j)) continue;
        const cost = t.b + t.arr[j] + e * 1.5 - (t.b + t.dep[i] - w * 1.5);
        if (t.b + t.dep[i] - w >= from && t.b + t.dep[i] - w <= to && (!b || cost < b.cost)) b = { cost, i, j, w, e }; } }
    if (b) { const l = legOf(p, t, b.i, b.j); out.push({ legs: [l], wIn: b.w, wOut: b.e, leave: l.dep - b.w, arr: l.arr + b.e }); } }
  return uniq(out).sort((a, b) => a.arr - b.arr);
}
const key = o => o.legs.map(l => l.p.route + '@' + l.dep + '>' + l.arr).join('|');
const uniq = a => { const s = new Set(); return a.filter(o => !s.has(key(o)) && s.add(key(o))); };
function prune(a) {
  return a.filter(x => !a.some(y => { if (x === y) return false;
    const g = x.legs.length - y.legs.length;
    if (g > 0) return y.leave >= x.leave - 5 * g && y.arr <= x.arr + 5 * g;
    return g === 0 && y.leave >= x.leave && y.arr <= x.arr && (y.leave > x.leave || y.arr < x.arr || a.indexOf(y) < a.indexOf(x)); }));
}
// q: {from,to:{lat,lon}, date, time (mins), by:'leave'|'arrive', walk (max mins), pace:'slow'|'average'|'fast', count}
function plan(N, q) {
  const d = dayIndex(N, q.date), out = { options: [], direct: [], walk: walkMins(metres(q.from.lat, q.from.lon, q.to.lat, q.to.lon), q.pace) };
  if (d < 1 || d >= N.days - 1) return { ...out, outside: true };
  const A = active(N, d), a = nearby(N, q.from, q.walk, q.pace), e = nearby(N, q.to, q.walk, q.pace);
  out.farFrom = a.far; out.farTo = e.far; const count = q.count || 6;
  const arrive = q.by === 'arrive', start = arrive ? q.time - 180 : q.time, stop = arrive ? q.time : q.time + 1440;
  let t = start, all = [];
  for (let n = 0; n < 60 && t <= stop; n++) {
    const f = search(N, A, a.list, e.list, t, q.pace); if (!f.length) break;
    all.push(...f); t = Math.max(t, Math.min(...f.map(o => o.leave))) + 1;
    if (!arrive && all.length > count && prune(uniq(all)).length >= count + 3) break;
  }
  const D = directs(N, A, a.list, e.list, arrive ? q.time - 120 : q.time, arrive ? q.time : q.time + 120);
  out.direct = arrive ? D.filter(o => o.arr <= q.time) : D;
  all = all.filter(o => o.legs.every((l, i) => !i || l.dep - o.legs[i - 1].arr <= 120));
  all = prune(uniq(all.concat(out.direct))).sort((x, y) => x.arr - y.arr || x.leave - y.leave);
  if (arrive) all = all.filter(o => o.arr <= q.time).slice(-count).reverse(); else all = all.slice(0, count);
  out.options = all; return out;
}
function board(N, ids, date, from, count) {
  const d = dayIndex(N, date), out = []; if (d < 1 || d >= N.days - 1) return out;
  const A = active(N, d), seen = new Set();
  ids.forEach(s => N.at[s].forEach(([p, i]) => { if (i === p.stops.length - 1 || p.noOn.has(i)) return;
    A[p.id].forEach(t => { const dep = t.b + t.dep[i], k = [p.route, s, dep, p.head].join(); if (dep >= from && !seen.has(k)) { seen.add(k); out.push({ s, dep, ...{ p, t, i, j: p.stops.length - 1 } }); } }); }));
  return out.sort((a, b) => a.dep - b.dep).slice(0, count);
}
g.Router = { load, plan, board, dayIndex, metres, walkMins };
})(typeof window === 'undefined' ? module.exports : window);
