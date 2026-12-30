// Matches live bus positions to timetabled trips and estimates how late each is. Runs in the page and in Node (tests).
(function (g) {
const R = g.Router || require('./router.js').Router;
const LOST = 300, NEAR = 500; // ignore positions older than 5 min, or further than 500 m from the trip's stops line
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Minutes since the timetable's first day, on York's clock
function clock(N, secs) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(secs * 1000)).map(x => [x.type, x.value]));
  return R.dayIndex(N, `${p.year}-${p.month}-${p.day}`) * 1440 + +p.hour * 60 + +p.minute + (secs % 60) / 60;
}
const name = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
function index(N, buses, nowSecs) {
  const m = new Map(), put = (k, b) => { if (!m.has(k)) m.set(k, []); m.get(k).push(b); };
  for (const b of buses) {
    if (nowSecs - b.at > LOST || b.at - nowSecs > 60) continue;
    const at = clock(N, b.at), v = { ...b, at };
    if (b.start) put(name(b.line) + '|' + Math.floor(clock(N, b.start) + 1e-6), v);
    else if (/^([01]\d|2[0-3])[0-5]\d$/.test(b.code)) { // some ticket machines send the start time as the journey code
      const mins = +b.code.slice(0, 2) * 60 + +b.code.slice(2), day = Math.floor(at / 1440);
      for (const d of [day - 1, day, day + 1]) if (Math.abs(d * 1440 + mins - at) < 720) put(name(b.line) + '|' + (d * 1440 + mins), v);
    }
  }
  return m;
}
// How far along a trip a bus is, and how late. A street used twice gives two answers: take the one nearest the timetable.
function place(N, p, t, day, v, stop) {
  const k = Math.cos(v.lat * Math.PI / 180) * 111320, xy = p.stops.map(s => [(N.S[s].lon - v.lon) * k, (N.S[s].lat - v.lat) * 111320]), c = [];
  for (let i = 0; i < xy.length - 1; i++) {
    const [ax, ay] = xy[i], dx = xy[i + 1][0] - ax, dy = xy[i + 1][1] - ay, len = dx * dx + dy * dy;
    const f = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0, off = Math.hypot(ax + f * dx, ay + f * dy);
    const dep = t.b + t.dep[i], arr = t.b + t.arr[i + 1];
    c.push({ off, pos: i + f, late: v.at - day * 1440 - (dep + f * (arr - dep)) });
  }
  const best = Math.min(...c.map(x => x.off)); if (best > NEAR) return null;
  const maybe = c.filter(x => x.off <= best + 60).sort((a, b) => Math.abs(a.late) - Math.abs(b.late)), r = maybe[0];
  // It may be running late on the way out rather than already on the way back
  r.unsure = r.pos > stop + .3 && maybe.some(x => x.pos <= stop + .3 && x.late > -3 && x.late < 45);
  if (r.pos < .15) r.late = Math.max(0, r.late); // waiting at its first stop
  return r.late < -10 || r.late > 90 ? null : r;
}
/* What is known about one timetabled departure. day = dayIndex of the search date, i = stop index in the trip.
   {state:'live', late}   tracked, minutes late (negative: early)
   {state:'gone'}         already past this stop
   {state:'unseen'}       should be running but isn't in the feed, though others on the route are */
function status(N, idx, day, p, t, i, now) {
  let b = null;
  for (const v of idx.get(name(p.route) + '|' + (day * 1440 + t.b)) || []) {
    const r = place(N, p, t, day, v, i), own = v.from === N.S[p.stops[0]].atco;
    if (r && (!b || own > b.own || (own === b.own && r.off < b.off))) b = { ...r, own };
  }
  if (b) return b.unsure ? null : b.pos > i + .3 ? { state: 'gone' } : { state: 'live', late: Math.round(b.late) };
  const rel = now - day * 1440;
  if (rel <= t.b + 5 || rel >= t.b + t.dep[i] + 5) return null;
  // Only worth saying if the route does send positions and this bus should be inside the area the feed covers
  const at = N.S[p.stops[Math.max(0, t.dep.findIndex(d => t.b + d >= rel))]], near = at.lat > 53.82 && at.lat < 54.13 && at.lon > -1.32 && at.lon < -.78;
  return near && [...idx.keys()].some(k => k.startsWith(name(p.route) + '|')) ? { state: 'unseen' } : null;
}
g.Live = { clock, index, status };
})(typeof window === 'undefined' ? module.exports : window);
