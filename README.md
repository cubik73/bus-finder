# bus-finder

A journey planner for York buses: which buses go there, when to leave, where to board, and "arrive by" as well as "leave now". It covers every local operator serving York and shows scheduled times, not live ones.

## Run it

`docs/` is the whole app, as static files with no build step:

    cd docs && python3 -m http.server 8000

Then open http://localhost:8000.

## Publish it

The app is live at https://cubik73.github.io/bus-finder/ and updates on every push to `main`. GitHub Pages publishes the top folder, and `index.html` there forwards to `docs/`. Choosing `/docs` in the Pages settings also works, without the forward.

## Update the timetables

`.github/workflows/update-timetables.yml` does this every Wednesday morning, commits the new data to `main` and republishes the site. It also runs when `tools/` changes, or by hand from the Actions tab. If a download or check fails, the live data stays as it was.

To do it yourself:

    pip install pyproj
    tools/refresh.sh

This downloads the latest data, rebuilds `docs/data/`, and leaves the existing data alone if a download or the planner check fails.

## What's here

- `docs/index.html`: the page
- `docs/router.js`: the journey planner
- `docs/data/`: timetable and place data, covering 120 days from the build
- `docs/live.js`, `docs/config.js`: live times and where they come from
- `worker/`: the Cloudflare Worker
- `tools/check-live.js`: tests live times with simulated buses
- `tools/build_data.py`: turns the downloads into `docs/data/`
- `tools/check.js`: tests the planner against an independent search on random trips
- `tools/sizes.js`: refuses new data that has lost a lot of buses or places
- `tools/compare.js DIR`: compares departures with bustimes.org stop pages saved as `<stop code>_<date>_<hour>.html`

## Live times

`worker/` is a small Cloudflare Worker that holds the Bus Open Data Service key and passes York's bus positions to the page. `docs/live.js` matches them to the timetable and estimates how late each bus is. While `docs/config.js` has no address, the app shows scheduled times only.

To set it up:

1. Register at https://data.bus-data.dft.gov.uk/ and copy your API key from the account settings.
2. In the Cloudflare dashboard, open Workers & Pages, choose Create application, then GitHub, and pick this repository. Name it `york-bus-live` and set the root directory to `worker`. Save and deploy.
3. In the Worker's Settings, under Variables and Secrets, add a Secret called `BODS_API_KEY` with the key as its value, and deploy.
4. Open the Worker's `workers.dev` address. It should show a list of buses.
5. Put that address in `docs/config.js` and push.

Never put the key in this repository: it's public.

## Known quirks

- First York sometimes publishes a future timetable open-ended beside the current one, or files it as already running. `build_data.py` separates the versions; without that, the app shows buses that don't exist. Compare with bustimes.org after a timetable change.
- Trips must be on a bus that calls at a York stop. Long-distance coaches are left out.
- Journeys use at most three buses.

## Data sources

Bus Open Data Service, NaPTAN and OS Code-Point Open: © Crown copyright and database right, Royal Mail data © Royal Mail copyright, under the Open Government Licence. Streets and places: © OpenStreetMap contributors, under the Open Database Licence.
