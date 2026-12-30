// Passes live bus positions around York to the web page, keeping the Bus Open Data Service key here.
// The key is the secret BODS_API_KEY in this Worker's settings. Callers can't choose what is fetched.
const FEED = 'https://data.bus-data.dft.gov.uk/api/v1/datafeed/';
const AREA = '-1.35,53.80,-0.75,54.15'; // west, south, east, north
const SITES = ['https://cubik73.github.io', 'http://localhost:8000'];
const KEEP = 20; // seconds a copy is reused, so many visitors still make few requests

const tag = (s, name) => { // first <name>value</name>, without building an XML tree (the free plan allows 10 ms)
  const a = s.indexOf('<' + name + '>'); if (a < 0) return '';
  const b = s.indexOf('<', a + name.length + 2); return s.slice(a + name.length + 2, b).trim();
};
export function parse(xml) {
  const out = [];
  for (let a = xml.indexOf('<VehicleActivity>'); a >= 0;) {
    const b = xml.indexOf('</VehicleActivity>', a); if (b < 0) break;
    const v = xml.slice(a, b), at = Date.parse(tag(v, 'RecordedAtTime')), lat = +tag(v, 'Latitude'), lon = +tag(v, 'Longitude');
    const line = tag(v, 'PublishedLineName') || tag(v, 'LineRef'), start = Date.parse(tag(v, 'OriginAimedDepartureTime'));
    if (at && lat && lon && line) out.push({ line, start: start ? start / 1000 : null, code: tag(v, 'JourneyCode'), from: tag(v, 'OriginRef'), lat, lon, at: Math.round(at / 1000) });
    a = xml.indexOf('<VehicleActivity>', b);
  }
  return out;
}
const reply = (body, status, seconds) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': seconds ? 'public, max-age=' + seconds : 'no-store' } });

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin');
    const send = r => { r = new Response(r.body, r); r.headers.set('Vary', 'Origin'); if (SITES.includes(origin)) r.headers.set('Access-Control-Allow-Origin', origin); return r; };
    if (req.method !== 'GET') return send(reply({ error: 'Only GET is supported' }, 405));
    if (new URL(req.url).pathname !== '/') return send(reply({ error: 'Not found' }, 404));
    if (!env.BODS_API_KEY) return send(reply({ error: 'BODS_API_KEY is not set' }, 503));
    const cache = caches.default, id = new Request(new URL('/live', req.url)), hit = await cache.match(id);
    if (hit) return send(hit);
    try {
      const r = await fetch(`${FEED}?boundingBox=${AREA}&api_key=${encodeURIComponent(env.BODS_API_KEY)}`, { signal: AbortSignal.timeout(12000) });
      // Only the status is passed on: the address contains the key
      if (!r.ok) return send(reply({ error: 'Bus feed answered ' + r.status }, 502));
      const xml = await r.text();
      if (!xml.includes('<Siri')) return send(reply({ error: 'Bus feed sent something unexpected' }, 502));
      const out = reply({ at: Math.round(Date.now() / 1000), buses: parse(xml) }, 200, KEEP);
      ctx.waitUntil(cache.put(id, out.clone()));
      return send(out);
    } catch { return send(reply({ error: 'Bus feed did not answer' }, 502)); }
  },
};
