"""Build docs/data/*.json from downloaded open data.
usage: python3 -I tools/build_data.py WORKDIR GTFSDIR OUTDIR
WORKDIR holds yst.csv (stop_times filtered to trips calling at a York stop), nap*.csv, o1.json to o4.json (OpenStreetMap), cp/yo.csv"""
import csv, json, sys, glob, re, collections, datetime as D
from pyproj import Transformer
W, G, O = sys.argv[1:4]
DAYS = 120
rd = lambda p: csv.DictReader(open(p, encoding='utf-8-sig'))
agency = {a['agency_id']: a['agency_name'] for a in rd(G+'/agency.txt')}
routes = {r['route_id']: r for r in rd(G+'/routes.txt')}
hdr = next(csv.reader(open(G+'/stop_times.txt')))
sts = collections.defaultdict(list)
def mins(t): h, m, s = t.split(':'); return int(h)*60+int(m)
for row in csv.DictReader(open(W+'/yst.csv'), fieldnames=hdr):
    sts[row['trip_id']].append((int(row['stop_sequence']), row['stop_id'], mins(row['arrival_time']), mins(row['departure_time']),
                                row['pickup_type'] == '1', row['drop_off_type'] == '1'))
trips = [t for t in rd(G+'/trips.txt') if t['trip_id'] in sts and routes[t['route_id']]['route_type'] == '3']
# services -> day masks
sv = {t['service_id'] for t in trips}
start = D.datetime.strptime(next(rd(G+'/feed_info.txt'))['feed_start_date'], '%Y%m%d').date()
dates = [start+D.timedelta(i) for i in range(-1, DAYS)]
ds = [d.strftime('%Y%m%d') for d in dates]; di = {d: i for i, d in enumerate(ds)}
mask = {s: [0]*len(ds) for s in sv}
wd = 'monday tuesday wednesday thursday friday saturday sunday'.split()
for c in rd(G+'/calendar.txt'):
    if c['service_id'] in sv:
        for i, d in enumerate(dates):
            if c['start_date'] <= ds[i] <= c['end_date'] and c[wd[d.weekday()]] == '1': mask[c['service_id']][i] = 1
for c in rd(G+'/calendar_dates.txt'):
    if c['service_id'] in sv and c['date'] in di: mask[c['service_id']][di[c['date']]] = int(c['exception_type'] == '1')
# Operators sometimes publish next month's timetable open-ended next to the current one, and also file
# the new trips as if they already ran. Find those routes, take the new trips out of the old services,
# and stop the old services on the day the new ones start.
cal = {c['service_id']: c for c in rd(G+'/calendar.txt') if c['service_id'] in sv}
far = (start+D.timedelta(180)).strftime('%Y%m%d'); day0 = start.strftime('%Y%m%d')
rs = collections.defaultdict(lambda: collections.defaultdict(list))
for t in trips: rs[t['route_id']][t['service_id']].append(t)
sig = lambda t: (min(sts[t['trip_id']])[3], t['trip_headsign'])
gone, ends = set(), {}
for rid, sx in rs.items():
    open_ = [x for x in sx if x in cal and cal[x]['end_date'] >= far]
    old = [x for x in open_ if cal[x]['start_date'] == day0]; new = [x for x in open_ if cal[x]['start_date'] > day0]
    C = {x: collections.Counter(map(sig, sx[x])) for x in open_}
    share = lambda a, b: any(cal[a][w] == cal[b][w] == '1' for w in wd)
    hits = [(a, b) for a in old for b in new if share(a, b) and sum((C[a] & C[b]).values()) >= .9*sum(C[b].values())]
    if not hits: continue
    S0 = min(cal[b]['start_date'] for _, b in hits)
    for a in old:
        ends[rid, a] = S0
        take = collections.Counter()
        for x, b in hits:
            if x == a: take |= C[b]
        for t in sx[a]:
            if take[sig(t)] > 0: take[sig(t)] -= 1; gone.add(t['trip_id'])
    print('superseded', routes[rid]['route_short_name'], 'from', S0)
trips = [t for t in trips if t['trip_id'] not in gone]
# First York park & ride: a service listed day by day replaces the weekly one left behind in the calendar
replaced = {}
for rid, sx in rs.items():
    if agency[routes[rid]['agency_id']] != 'First York': continue
    dated = [x for x in sx if x not in cal]
    for a in (x for x in sx if x in cal):
        big = {i for i in range(len(ds)) if sum(len(sx[x]) for x in dated if mask[x][i]) >= max(10, .8*len(sx[a]))}
        hit = sum(1 for i in big if mask[a][i])
        if hit: replaced[rid, a] = big; print('replaced', routes[rid]['route_short_name'], a, hit, 'days')
def daymask(t):
    m = mask[t['service_id']]; e = ends.get((t['route_id'], t['service_id'])); q = replaced.get((t['route_id'], t['service_id']), ())
    return ''.join(str(x) if i not in q and (not e or ds[i] < e) else '0' for i, x in enumerate(m))
masks = sorted({m for m in map(daymask, trips) if '1' in m}); mi = {m: i for i, m in enumerate(masks)}
# stop names
nap = {}
for f in glob.glob(W+'/nap*.csv'):
    for n in rd(f): nap[n['ATCOCode']] = n
gs = {s['stop_id']: s for s in rd(G+'/stops.txt')}
stops, si = [], {}
def stop(id):
    if id not in si:
        s, n = gs[id], nap.get(id, {})
        ind = n.get('Indicator', '') or ''
        si[id] = len(stops)
        stops.append([s['stop_name'], ind, n.get('LocalityName', ''), round(float(s['stop_lat']), 5), round(float(s['stop_lon']), 5), n.get('Bearing', ''), id])
    return si[id]
R, ri, pats, prof, pi = [], {}, {}, [], {}
seen = set(); dup = 0
for t in sorted(trips, key=lambda t: t['trip_id']):
    m = daymask(t)
    if '1' not in m: continue
    s = sorted(sts[t['trip_id']]); r = routes[t['route_id']]
    rk = (r['route_short_name'].replace('_', ' '), agency[r['agency_id']])
    if rk not in ri: ri[rk] = len(R); R.append(list(rk))
    ids = tuple(stop(x[1]) for x in s)
    pk = (ri[rk], t['trip_headsign'], ids, tuple(i for i, x in enumerate(s) if x[4]), tuple(i for i, x in enumerate(s) if x[5]))
    b = s[0][3]
    dep = tuple(x[3]-b for x in s); arr = tuple(x[2]-b for x in s)
    f = (dep, arr if arr != dep else ())
    if f not in pi: pi[f] = len(prof); prof.append(f)
    k = (pk, b, pi[f], m)
    if k in seen: dup += 1; continue
    seen.add(k); pats.setdefault(pk, []).append((b, pi[f], mi[m]))
# profiles stored as deltas to keep the file small
dl = lambda a: [a[0]]+[y-x for x, y in zip(a, a[1:])] if a else 0
out = dict(built=start.isoformat(), first=dates[0].isoformat(), routes=R, stops=stops, masks=masks,
           profiles=[[dl(d), dl(a)] if a else [dl(d)] for d, a in prof],
           patterns=[[k[0], k[1], k[2], k[3], k[4], [x for t in sorted(v) for x in t]] for k, v in pats.items()])
def dump(p, o):
    with open(p, 'w') as f:
        f.write('{\n'+',\n'.join(json.dumps(k)+':'+(json.dumps(v, separators=(',', ':'), ensure_ascii=False) if not isinstance(v, list) else
                '[\n'+',\n'.join(json.dumps(x, separators=(',', ':'), ensure_ascii=False) for x in v)+'\n]') for k, v in o.items())+'\n}\n')
dump(O+'/network.json', out)
if not glob.glob(W+'/o4.json'): sys.exit(0)  # no place download this time
# places: [name, detail, kind, lat, lon]
P = []; ll = lambda e: (e.get('lat') or e['center']['lat'], e.get('lon') or e['center']['lon'])
els = lambda i: json.load(open(f'{W}/o{i}.json'))['elements']
locs = [(e['tags']['name'], *ll(e)) for e in els(4) if e['tags']['place'] in ('village','suburb','town','hamlet','city','quarter','neighbourhood')]
def near(la, lo): return min(locs, key=lambda l: (l[1]-la)**2+((l[2]-lo)*.59)**2)[0]
for e in els(4):
    if e['tags']['place'] in ('village','suburb','town','city','hamlet','neighbourhood','quarter'):
        la, lo = ll(e); P.append([e['tags']['name'], e['tags']['place'].capitalize(), 'area', la, lo])
got = {}
def pretty(s): return s.replace('_', ' ').capitalize()
bad = {'bench','parking','bicycle_parking','post_box','waste_basket','recycling','grave_yard','information','artwork','pitch','track','vending_machine','atm','parking_space','parking_entrance','yes','no','memorial','taxi','bus_station','picnic_site','boundary_stone','milestone','telephone','public_bookcase','charging_station','toilets','vacant','plaque','blue_plaque','motorcycle_parking','bicycle_rental','car_sharing','shelter','drinking_water','slipway','playground','wayside_cross'}
for e in els(2)+els(3):
    t = e['tags']; k = next((t[x] for x in ('railway','amenity','shop','tourism','healthcare','leisure','historic','landuse') if x in t), '')
    if k in bad: continue
    la, lo = ll(e); key = (t['name'].lower(), round(la, 3), round(lo, 3))
    if key in got: continue
    got[key] = 1; P.append([t['name'], pretty(k)+', '+(t.get('addr:street') or near(la, lo)), 'place', la, lo])
st = collections.defaultdict(list)
for e in els(1):
    if e['tags']['highway'] in ('motorway','proposed','construction'): continue
    la, lo = ll(e); st[e['tags']['name'], near(la, lo)].append((la, lo))
for (n, a), pts in st.items():
    c = [sum(x)/len(pts) for x in zip(*pts)]
    P.append([n, a, 'street', *min(pts, key=lambda p: (p[0]-c[0])**2+(p[1]-c[1])**2)])
tr = Transformer.from_crs(27700, 4326)
for r in csv.reader(open(W+'/cp/yo.csv')):
    x, y = int(r[2]), int(r[3])
    if not x: continue
    la, lo = tr.transform(x, y)
    if 53.85 < la < 54.08 and -1.27 < lo < -.9: P.append([r[0], near(la, lo), 'postcode', la, lo])
# A town's map centre can be far from its buses: pin areas to their busiest close stop
calls = collections.Counter()
for k, v in pats.items():
    for i in k[2]: calls[i] += len(v)
def snap(p):
    if p[2] != 'area' or p[1] == 'City': return p
    best = max(((calls[i]/(1+(m/500)**2), s) for i, s in enumerate(stops)
                for m in [(((s[3]-p[3])*111320)**2+((s[4]-p[4])*65500)**2)**.5] if m < 1100), default=None, key=lambda x: x[0])
    return [*p[:3], best[1][3], best[1][4]] if best else None
P = [q for q in map(snap, P) if q]
for p in P:
    if p[0] == 'York District Hospital': p[0] = 'York Hospital'
    if p[0] == 'York' and p[1].startswith('Station'): p[0], p[1] = 'York Railway Station', 'Station Road'
    if p[0] == 'York' and p[1] == 'City': p[0], p[1] = 'York city centre', 'City centre'
P = [[a, b, c, round(d, 5), round(e, 5)] for a, b, c, d, e in P]
with open(O+'/places.json', 'w') as f: f.write('[\n'+',\n'.join(json.dumps(p, separators=(',', ':'), ensure_ascii=False) for p in P)+'\n]\n')
print('routes', len(R), 'stops', len(stops), 'patterns', len(pats), 'profiles', len(prof), 'trips', len(seen), 'dups', dup, 'masks', len(masks), 'places', collections.Counter(p[2] for p in P))
print('no-naptan stops', sum(1 for s in si if s not in nap))
