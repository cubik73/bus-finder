#!/usr/bin/env bash
# Download the latest open data and rebuild docs/data. Usage: tools/refresh.sh [WORKDIR]
# Needs curl, unzip, node, and Python 3 with pyproj. Uses about 1.5 GB of disk while it runs.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
if [ $# -gt 0 ]; then mkdir -p "$1"; work=$(cd "$1" && pwd); else work=$(mktemp -d); trap 'rm -rf "$work"' EXIT; fi
mkdir -p "$work/gtfs" "$work/cp" "$work/out"
cd "$work"
get() { curl -fsSL --retry 3 --max-time 400 "$@"; }

echo "Timetables"
get -o gtfs.zip https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/yorkshire/
unzip -qo gtfs.zip -x shapes.txt -d gtfs
LC_ALL=C grep -F ',3290' gtfs/stop_times.txt | cut -d, -f1 | LC_ALL=C sort -u > trips.txt
LC_ALL=C awk -F, 'NR==FNR{t[$1];next} $1 in t' trips.txt gtfs/stop_times.txt > yst.csv

echo "Stops and postcodes"
for a in 329 320 220 450 370; do get -o "nap$a.csv" "https://naptan.api.dft.gov.uk/v1/access-nodes?dataFormat=csv&atcoAreaCodes=$a"; done
get -o cp.zip "https://api.os.uk/downloads/v1/products/CodePointOpen/downloads?area=GB&format=CSV&redirect"
unzip -qoj cp.zip '*/yo.csv' -d cp

echo "Streets and places"
B='53.87,-1.25,54.06,-0.92'; H='[out:json][timeout:50];'
q1="${H}way[\"highway\"][\"name\"]($B);out tags center;"
q2="${H}(nwr[\"name\"][\"amenity\"]($B);nwr[\"name\"][\"shop\"]($B););out tags center;"
q3="${H}(nwr[\"name\"][\"leisure\"]($B);nwr[\"name\"][\"tourism\"]($B);nwr[\"name\"][\"healthcare\"]($B);nwr[\"name\"][\"historic\"]($B);nwr[\"name\"][\"railway\"=\"station\"]($B);nwr[\"name\"][\"landuse\"=\"retail\"]($B););out tags center;"
q4="${H}node[\"place\"][\"name\"](53.7,-1.6,54.3,-0.4);out;"
osm() { # the public servers are often busy, so try several
  local h
  for h in https://overpass-api.de https://maps.mail.ru/osm/tools/overpass https://overpass.private.coffee https://overpass-api.de; do
    if curl -fsS --max-time 60 -A 'timetable-build/1.0' --data-urlencode "data=$2" -o "o$1.json" "$h/api/interpreter" 2>/dev/null &&
       python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(not d["elements"] or "remark" in d)' "o$1.json" 2>/dev/null; then return; fi
    sleep 5
  done
  echo "Could not download place list $1" >&2; return 1
}
places=yes
for i in 1 2 3 4; do q="q$i"; osm "$i" "${!q}" || { places=no; break; }; done
if [ $places = no ]; then echo "Keeping the current place list"; rm -f o1.json o2.json o3.json o4.json; fi

echo "Build and check"
python3 -I "$root/tools/build_data.py" "$work" "$work/gtfs" "$work/out"
node "$root/tools/check.js" "$work/out"
node "$root/tools/sizes.js" "$root/docs/data" "$work/out"
cp "$work"/out/*.json "$root/docs/data/"
echo "Updated docs/data"
