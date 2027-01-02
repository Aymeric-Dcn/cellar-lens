# CellarLens

[![CI](https://github.com/Aymeric-Dcn/cellar-lens/actions/workflows/ci.yml/badge.svg)](https://github.com/Aymeric-Dcn/cellar-lens/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-75193d.svg)](LICENSE)

**A wine cellar in your pocket.** Photograph a label to add a bottle, walk around the cellar in 3D,
say what you are eating, and the right bottles light up. Built for a real family cellar, and
self-hosted on an old laptop.

![The 3D cellar, bottles suggested for lamb, a map of Burgundy, and a tasting note](docs/images/hero.png)

*Demo data: the wines and estates are invented, and so is the tasting note.*

## What it does

### Find the right bottle

![Suggestions tied to their bottles, one bottle pulled out, the cellar plan, and a wine fridge](docs/images/cellar-3d.png)

- **Ask for a dish.** Answers mix the pairing, how urgent the bottle is, and its price. The arrows
  fly from one suggestion to the next.
- **Go straight to a wall.** The plan shows the cellar from above. Fridge shelves slide out.
- **Drink in time.** Each wine has a drinking window, from 196 built-in appellations, the AI's
  estimate or your own years. On an ordinary evening, precious bottles are held back.
- **Point the camera.** Rings and names are drawn live over the real rack.

<img src="docs/images/camera.png" width="240" alt="Names and rings drawn over a rack seen by the camera">

*A simulated video of a rack, used to test the tracking.*

### Keep the inventory without typing

- **Photograph the label.** A vision model reads it, you check it, then tap the slot. The label is
  cut out of its photo and stuck on the bottle in 3D.
- **Start from a full cellar.** One photo identifies a whole group of look-alike bottles.
- **No API key? No typing either.** Photograph labels, export one file, drop it in a chat with
  Claude, and import the answer: wines, prices and tasting notes.
- **No duplicates.** Look-alike entries are shown side by side and merged with one tap.
- **Keep the empties.** A souvenir stays in its place without being counted.

### Get to know your wines

![Wines by region, estates and appellations of Burgundy, and statistics by region and grape](docs/images/map-and-statistics.png)

- **A map of France and Italy.** Pick a grape to see its appellations, an appellation to see its
  grapes: each choice narrows the others down. Estates stand in their own town.
- **Statistics on anything.** Fourteen criteria to sort by, cross and filter, counted in bottles,
  wines or money.
- **The sommelier's word.** Look, nose and palate when young, mature and old, what time does to the
  wine, and how to serve it.
- **What to eat, what to buy next.** Dishes for each bottle, and new wines in the same spirit, each
  with the web page it was found on.
- **Never run out unnoticed.** A warning when a wine is down to its last bottles, and a shopping
  list that fills itself with what was drunk.
- **What it is worth.** Today's shop price, with its sources.

It works in English and French, on several phones at once, and keeps working without a signal.

## Quick start

```sh
cp .env.example .env        # add an AI key if you want one
docker compose up -d --build
docker compose exec app python -m cellarlens.seed   # optional: 127 invented bottles
```

Open <http://localhost:8000>.

<details>
<summary>Without Docker (Python 3.12+ and Node 22)</summary>

```sh
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
(cd frontend && npm ci && npm run build)
PYTHONPATH=backend uvicorn cellarlens.main:create_app --factory --port 8000
```

</details>

Then see [how to set up a real cellar](docs/setup.md): measuring the racks, printing the camera
markers, and importing hundreds of bottles at once.

## The AI is optional

| | Set in `.env` | Notes |
| --- | --- | --- |
| Claude | `ANTHROPIC_API_KEY` | Pay per use. Photos are sent to Anthropic. |
| Ollama | `OLLAMA_URL` | Free and local. Run `ollama pull qwen3-vl:4b` first. From Docker, the URL is `http://host.docker.internal:11434`. |
| None | nothing | Fill in the form by hand, or [hand the labels over](docs/setup.md#labels-read-in-a-chat). Everything else works. |

Prices and new wines need Claude, since they search the web: a few cents each. Tasting notes are
written once per wine and kept. Everything the AI says is an estimate, not an appraisal.

The AI never picks the bottle. Ranking is plain, tested arithmetic in
[`recommend.py`](backend/cellarlens/sommelier/recommend.py).

## On your phone

Browsers only allow the live camera over HTTPS. Two ways to get it:

- **Tailscale, easiest, works away from home.** Install it on the server and the phone, then run
  `tailscale serve --bg 8000` on the server and open the `https://…ts.net` address it prints.
- **Local network only.** Set `CELLAR_HOST` in `.env` to the server's name or IP address, then run
  `docker compose --profile https up -d`. Phones must trust Caddy's certificate:
  `docker compose cp https:/data/caddy/pki/authorities/local/root.crt .`, send the file to the
  phone, install it, and on iPhone also enable it in Settings, General, About, Certificate Trust
  Settings.

To identify bottles without setting up HTTPS, set `APP_BIND=0.0.0.0` and a password in `.env`, then
open `http://<server address>:8000` over Wi-Fi or your own VPN. Label photos work there, because they
go through the phone's camera app. Only the live camera view and offline mode need HTTPS.

Then use "Add to Home Screen". Do not expose port 8000 to the internet.

### When the cellar cannot be reached

Cellars rarely have a signal, so the phone keeps the app, the 3D model and the pictures. Photographing
a label, opening, moving or adding bottles all work there. The changes wait in the phone and are sent
when the app is open and the server answers again; each carries a key, so none is ever made twice.
Anything the server refuses, such as a slot filled by someone else meanwhile, stays listed until
someone decides. Open the app once over HTTPS first, and wait for "Ready for the cellar" at the
bottom of Bottles. Reading labels, prices and new wines typed by hand still need the network.

The app shows the last known inventory and keeps trying. The usual cause is a server that fell
asleep: on a Mac, run `caffeinate -s` while it is plugged in, or use a computer that never sleeps,
such as a Raspberry Pi 5.

## How it works

```mermaid
flowchart LR
  phone["Phone or browser<br>React, Three.js"] -->|HTTPS| api["FastAPI"]
  api --> rules["Sommelier rules<br>windows, pairings, ranking"]
  api --> db[("SQLite<br>and photos")]
  api -.->|optional| ai["Claude or Ollama"]
```

**The camera view.** The front of a rack is a plane, so a 3x3 homography maps millimetres on the rack to pixels. Each
printed ArUco marker gives four known points; the app solves for the matrix by least squares on
every frame, smooths it, and projects the slots. All of it runs on the phone, no video is uploaded.

Web pages cannot reach the iPhone's LiDAR: [docs/lidar.md](docs/lidar.md) explains what a native app
would add.

```
backend/cellarlens/
  sommelier/   drinking windows, dishes, ranking, towns
  ai/          Claude and Ollama behind one interface
  routers/     HTTP API, documented at /api/docs
frontend/src/
  lib/         homography, rack geometry, facets, map (no DOM)
  scene/       Three.js cellar
  components/  screens
tools/         build the map and the list of towns from open data
```

## Development

```sh
pip install -r requirements-dev.txt
pytest && ruff check backend tools
cd frontend && npm test && npm run dev    # proxies the API on port 8000
```

Backup: everything is in the `cellar` volume, or `data/` without Docker. The Bottles screen exports
a CSV.

## Known limits

- Drinking windows and pairings are general guidelines written by hand, not data from producers.
- Tracking has been tested on synthetic images only. Low light and glossy paper are the likely
  problems.
- Slots hold one bottle each: no double-depth racks yet.
- It cannot detect corked wine: that comes from a molecule (TCA) in the cork, not from age.

## Credits

Map outlines and towns: IGN Admin Express (Licence Ouverte), through
[france-geojson](https://github.com/gregoiredavid/france-geojson), and ISTAT (CC BY 4.0), through
[geojson-italy](https://github.com/openpolis/geojson-italy).

## License

[MIT](LICENSE)
