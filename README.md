# CellarLens

An interactive wine cellar for your phone. Photograph a label to add a bottle, see the whole
cellar in 3D from anywhere, ask what to open with dinner, then point the camera at the rack:
the right bottles light up.

| Cellar in 3D | Choose | Pull a bottle out | Find it |
| --- | --- | --- | --- |
| ![3D cellar](docs/images/cellar.png) | ![Suggestions](docs/images/choose.png) | ![Bottle](docs/images/bottle.png) | ![Camera](docs/images/camera.png) |

*Demo data. The camera picture is a simulated video of a rack, used to test the tracking.*

## What it does

- **Inventory.** A vision model reads the label, you check it, then tap the slot. Each bottle
  keeps a photo of its label and of its spot.
- **Real labels in 3D.** The label is cut out of its photo, straightened, and stuck on the bottle.
  You can move the four corners by hand.
- **Drink in time.** Every wine gets a drinking window, from 196 built-in appellations, the AI's
  estimate, or your own years. Bottles reaching the end of theirs stand out.
- **Choose.** Give a dish (English or French), a colour, a budget and an occasion. On an ordinary
  evening, bottles above `KEEP_ABOVE` are held back, and you are told if one of them cannot wait.
- **Find.** Rings and name tags drawn live over the real rack. Tap any bottle to identify it.
- **Know what it is worth.** Claude looks up today's shop price of a wine, with its sources, and
  the app adds up the cellar and lists the finest and oldest bottles.
- **No duplicates.** Look-alike entries are shown side by side, compared from their photos, and
  merged with one tap. Labels can be read again to check every entry.
- **Walk to the right bottle.** Ask "What are you eating?" over the 3D cellar: the best bottles light up,
  each tied to its name by a line, and the arrows fly the camera from one to the next.
- **Wines on a map.** France and Italy by wine area, then by appellation. Pick a grape to see its appellations, an
  appellation to see its grapes, or a producer, a colour, a vintage: each choice narrows the others down.
  Estates stand in their own town, read on the label or found with the price.
  From a bottle, see what else shares its area, its appellation, its grapes or its producer.
- **Statistics on anything.** Sort by any of fourteen criteria, cross it with another, count bottles, wines or money, and
  filter as much as you like.
- **The sommelier's word.** Look, nose and palate of each wine when young, mature and old, what time does to it, and
  how to serve it.
- **What to eat with it.** Each bottle lists dishes that suit it, and the wines closest to it.
- **The cellar in numbers.** When to drink, grapes, prices, vintages, producers and a few oddities.
- **Keep the empties.** A bottle kept as a souvenir stays in its place in 3D without being counted.
- **Anywhere.** Shared between phones, installable, and readable offline inside the cellar.

It cannot detect corked wine: that comes from a molecule (TCA) in the cork, not from age.

## Quick start

With Docker:

```sh
cp .env.example .env        # set CELLAR_PASSWORD, and an AI model if you want one
docker compose up -d --build
```

Open <http://localhost:8000>. To look around with 50 invented bottles first:

```sh
docker compose exec app python -m cellarlens.seed
```

Without Docker (Python 3.12+ and Node 22):

```sh
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
(cd frontend && npm ci && npm run build)
PYTHONPATH=backend uvicorn cellarlens.main:create_app --factory --port 8000
```

## Label reading

| | Set in `.env` | Notes |
| --- | --- | --- |
| Claude | `ANTHROPIC_API_KEY` | Pay per use. Photos are sent to Anthropic. |
| Ollama | `OLLAMA_URL` | Free and local. Run `ollama pull qwen3-vl:4b` first. From Docker, the URL is `http://host.docker.internal:11434`. |
| None | nothing | Fill in the form by hand. Everything else works. |

The interface is in English or French: it follows the browser, and the Bottles tab has a switch.

Price lookups need Claude, since they search the web: a few cents per wine. A new wine is looked up
on its own, which also fills in its grapes and region. For older entries there is one button.
They are rough retail estimates, not an appraisal.

The AI only reads labels, looks up prices and describes dishes missing from the built-in list. It never picks the
wine: ranking is plain, tested arithmetic in `backend/cellarlens/sommelier/recommend.py`.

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

## Setting up a real cellar

1. Measure a slot from the middle of one bottle to the middle of the next, across and down.
2. Add the rack: rows, columns, slot size.
3. Tap the rack's name, then "Print the camera markers". Print at 100% and check with a ruler.
4. Stick the four squares beside the rack, touching its sides, level with the top and bottom slots.
5. Add bottles.

Two visible markers are enough. Without markers, freeze the picture and drag its four corners.

### Starting from a full cellar

Nobody wants to type in 300 bottles before seeing anything. Draw the racks as text, one character
per place, and import them: the bottles appear in 3D right away, marked "to identify". Then
photograph one label for a whole group: the app finds the neighbouring bottles with the same capsule, you add
or remove some by tapping or dragging a square, and it moves on to the next group. When the shape is odd, use "Register mode" in
the 3D view: bottles without a label are ringed, the camera stays still, and you tap or circle them.

```json
{
  "room": { "width": 1.3, "depth": 2.4, "height": 2.1, "surfaces": { "floor": "floor.jpg" } },
  "legend": { "K": { "capsule": "#24252b" }, "z": { "glass": "#10160f", "flipped": true } },
  "racks": [
    { "name": "Left wall", "material": "terracotta", "x": -0.6, "z": 1.2, "rotation": 90,
      "map": ["KK..K",
              "K  .z"] }
  ]
}
```

A space is a niche, a dot an empty slot, a letter a bottle that looks like its entry in `legend`.
Add `"empty": true` to an entry for bottles that are only there for show.
`room` is optional; its pictures (`floor`, `ceiling`, `terracotta`) dress the 3D view.

```sh
docker compose cp my-cellar app:/tmp/my-cellar
docker compose exec app python -m cellarlens.importer /tmp/my-cellar/cellar.json
```

Give racks a `"place"` to put them in another cellar, such as a wine fridge (material `cabinet`):
the app shows one cellar at a time, and searches all of them. A legend entry can also name its
wine, `"wine": { "name": "Pauillac", "colour": "red", "vintage": 2009 }`, if you already know it.

Racks can also be a `shelf`, for standing bottles, or a `pile`. To add racks later without touching
the bottles already there, import another file with `--add`: only racks with a new name are created.

```sh
docker compose exec -T app python -m cellarlens.importer --add - < more-racks.json
```

A phone scan makes the view photorealistic. Record the room as a Gaussian splat (Scaniverse, for
example), export it as SPZ, and add `"scan": "scan.spz"` to `room`. The scan has to be in room
coordinates: metres, y up, floor at 0, x and z starting at the middle of the back wall. The slots
are then tappable on the scan itself, and bottles added later are drawn over it.

Keep that folder out of a public repository: it shows what you own and where.

When racks touch each other there is no room for markers beside them. Choose "In four empty slots"
in the rack settings, and the markers are printed as cards that cover four free holes.

## How the camera view works

The front of a rack is a plane, so a 3x3 homography maps millimetres on the rack to pixels. Each
printed ArUco marker gives four known points; the app solves for the matrix by least squares on
every frame, smooths it, and projects the slots. All of it runs on the phone, no video is uploaded.

Web pages cannot reach the iPhone's LiDAR. See [docs/lidar.md](docs/lidar.md) for what a native
app would add.

## Layout

```
backend/cellarlens/
  sommelier/   drinking windows, dish recognition, ranking (no I/O)
  ai/          Claude and Ollama behind one interface
  routers/     HTTP API, documented at /api/docs
frontend/src/
  lib/         homography, rack geometry, tracking, tag placement (no DOM)
  scene/       Three.js cellar
  components/  screens
```

Development: `pip install -r requirements-dev.txt`, then `pytest` and `ruff check backend`; in
`frontend/`, `npm run dev` (proxies the API on port 8000) and `npm test`.

Backup: everything is in the `cellar` volume, or `data/` without Docker. The Bottles screen exports
a CSV.

## When the cellar cannot be reached

The app shows the last known inventory and keeps trying. The usual cause is a server that fell
asleep: on a Mac, run `caffeinate -s` while it is plugged in, or use a computer that never sleeps,
such as a Raspberry Pi 5.

## Known limits

- Drinking windows and pairings are general guidelines written by hand, not data from producers.
- Tracking has been tested on synthetic images only, not yet in a real cellar. Low light and
  glossy paper are the likely problems.
- Slots hold one bottle each: no double-depth racks yet.
- Suggestions need the server; browsing works offline.

## License

MIT
