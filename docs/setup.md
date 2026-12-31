# Setting up a real cellar

1. Measure a slot from the middle of one bottle to the middle of the next, across and down.
2. Add the rack: rows, columns, slot size.
3. Tap the rack's name, then "Print the camera markers". Print at 100% and check with a ruler.
4. Stick the four squares beside the rack, touching its sides, level with the top and bottom slots.
5. Add bottles.

Two visible markers are enough. Without markers, freeze the picture and drag its four corners.

## Starting from a full cellar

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

## Labels read in a chat

Without an API key, a Claude subscription can read the labels, since it accepts files:

1. In the 3D cellar, pick the bottles of one wine, photograph the label and save the photo. Go on
   with the next wine: there is nothing to fill in.
2. In Bottles, open the Claude page, prepare the file and send it to a chat. It is a zip with the
   photos, the slot of each bottle, the wines you already have, and
   [the instructions](../backend/cellarlens/handoff.md) for whoever reads it.
3. Import the `cellarlens-reply.json` you get back.

Labels that could not be read stay in the app. Only blanks are filled in, a wrong or incomplete
file changes nothing, and importing the same file twice does no harm. An export stops at 24 MB, so
a large cellar goes in several rounds.
