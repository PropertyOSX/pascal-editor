# Photo Curtain render service

Draws a customer's room with Blender Cycles and returns a PNG. The studio side and the HTTP contract
are in `apps/editor/PHOTO_RENDER.md`. Nothing here is deployed, and nothing here costs money until
it is run somewhere.

| File | What it does |
|---|---|
| `render.py` | One render: imports the room GLB, places the camera from the studio's pose, sky and sun light, Cycles with OpenImageDenoise, AgX colours. Uses a GPU (OptiX, then CUDA) if one is present, otherwise the CPU. |
| `server.py` | The service: job requests, signed browser upload, one render at a time with a time limit, limits, 24-hour deletion. Python standard library only. |
| `aws/` | The Fargate version: `controller.py` (Lambda: job requests, limits, starts one Fargate task per picture), `worker.py` (the render job), `Dockerfile`, tests. |
| `Dockerfile`, `requirements.txt` | Container (single-server version) with Blender as the `bpy` package (pinned to 5.3.1, the version tested). |
| `test_server.py`, `test_render.py` | `python -m unittest test_server test_render` (the camera tests skip without `bpy`). |

## Settings (environment variables)

Required: `PHOTO_RENDER_KEY` (32+ characters, the same value as the studio's `PHOTO_RENDER_KEY`),
`PHOTO_RENDER_PUBLIC_URL` (the https address the browser reaches the service on),
`PHOTO_RENDER_ORIGIN` (the studio's origin, `https://studio.decoratus.co.uk`).

Optional, with defaults: `PHOTO_RENDER_SAMPLES` 96, `PHOTO_RENDER_JOB_SECONDS` 600,
`PHOTO_RENDER_MAX_UPLOAD` 60 MB, `PHOTO_RENDER_KEEP_SECONDS` 86400, `PHOTO_RENDER_DAILY_PER_SCENE` 20,
`PHOTO_RENDER_DAILY_TOTAL` 200, `PHOTO_RENDER_MONTHLY_TOTAL` 3000, `PHOTO_RENDER_DATA` `/var/photo-render`.

The service speaks plain http on `PORT` (8080). Put https in front of it (a load balancer or proxy)
before the studio uses it; the studio only accepts an https address.

## Checked and not checked

Checked: the 8 server tests (auth, request checks, signed upload, limits, timeout, deletion, CORS);
the camera maths, and a real Cycles render of a generated room (left wall left, right wall right,
object on the floor) at 640 x 360, 24 samples, about 9 s on two CPU cores.

Not checked: a real Pascal room export (materials and scale unverified); the Dockerfile (no Docker
in the workspace it was written in); GPU rendering; real speed at 1920 x 1080 and 96 samples;
https, a deployment, or the studio calling it end to end.

Known gaps: the studio sends no customer id, so the daily limit is per room (`sceneId`) plus an
overall daily and monthly cap; a per-customer limit needs the studio's route to forward one. The
queue is in memory (a restart loses queued jobs, which then fail on the studio's next poll).
One machine runs one render at a time.

## 3D walkthrough

`walkthrough.py` turns any room file into one self-contained 3D page: Cycles bakes the light onto every surface,
`viewer/` shows it. `python walkthrough.py --glb room.glb --out walkthrough.html --samples 64`. After changing
`viewer/main.js`, rebuild the bundle in a folder with `three@0.170.0` and `esbuild` installed:
`npx esbuild main.js --bundle --minify --format=iife --target=es2020 --outfile=viewer.js`.
