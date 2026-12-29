# What LiDAR would add

Safari gives web pages the camera image, but neither the depth sensor nor ARKit. Printed markers
fill that gap today. A small native iOS app could replace them.

| | Web app (now) | Native ARKit app |
| --- | --- | --- |
| Setup | Print four markers per rack | Tap the rack's corners once |
| Tracking | Needs two markers in view | Continues when the corners leave the view |
| Measuring slots | Ruler | From the depth map |
| Room | Simple floor and wall | Scanned room behind the racks |
| Install | None | Xcode, and re-signing every 7 days without a paid account |

## Plan

1. Sign in and read `GET /api/cellar`: it already holds each rack's rows, columns and slot size.
2. Start `ARWorldTrackingConfiguration` with scene reconstruction. Raycast the user's taps on the
   four corners of the slots and fit a plane through them.
3. Attach one anchor per rack and save the `ARWorldMap`, so the next visit finds the racks again.
4. Draw rings and tags with the same geometry as `frontend/src/lib/rack.ts`.

Scans are already used for the 3D view: see "Starting from a full cellar" in the README. The scan stays a backdrop on purpose. A mesh does not know what a bottle is, and it is out of date
as soon as one is moved; the inventory is what keeps the 3D view right.
