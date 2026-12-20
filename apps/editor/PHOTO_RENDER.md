# Photo Curtain: the render service

The studio's **Photo Curtain** button sends the room to a render service that draws it with Blender
Cycles and sends back a picture, shown in the same slider as the Curtain. The studio side is built
(`components/curtain.tsx`, `components/photo-bridge.tsx`, `lib/photo-render.ts`,
`app/api/photo-render/route.ts`). **The service is not built or deployed**; until it is, the button
says "Photo Curtain is not connected yet."

## Switching it on

Set two studio environment variables (Amplify, as secrets): `PHOTO_RENDER_URL` (https, no trailing
slash) and `PHOTO_RENDER_KEY` (a shared secret). Nothing else in the studio changes.

## What the studio does

1. In the browser, exports the room as a GLB (embedded textures, visible parts only) and reads the
   camera (position, rotation as a quaternion, vertical field of view), and the picture size
   (at most 1920 x 1080, same shape as the view).
2. `POST /api/photo-render` (customer sign-in required) validates and forwards to the service.
3. The browser uploads the GLB straight to the service's `uploadUrl` (the studio host has a 6 MB
   request limit, so the file never goes through it).
4. The browser polls `GET /api/photo-render?job=<id>`, then fetches `...&image=1`.

## What the service must provide (all calls carry `Authorization: Bearer <PHOTO_RENDER_KEY>`)

- `POST /jobs` with `{ sceneId, pose: { position:[x,y,z], quaternion:[x,y,z,w], fov }, width, height, bytes }`
  returns `{ jobId, uploadUrl }`. `jobId` matches `[A-Za-z0-9_-]{8,64}`; `uploadUrl` is https and
  accepts a `PUT` of `model/gltf-binary` from a browser (allow CORS for the studio's origin).
- `GET /jobs/<jobId>` returns `{ state: 'queued' | 'rendering' | 'done' | 'failed', error? }`.
- `GET /jobs/<jobId>/image` returns the PNG once `done`.

## Rules the service should enforce (the studio only checks the request shape)

- A sample cap (start at 96 with the OpenImageDenoise denoiser) and a time limit per job.
- A daily limit per customer and a monthly spend cap. The studio does not count renders.
- Delete uploaded files and pictures after a short time (say 24 hours); they contain customer rooms.
- Run on a GPU that exists only while a job runs (scale to zero). A 1280 x 720 test render with 48
  samples took about 2 minutes on two plain CPU cores; a GPU should take seconds.

## Blender side (to be written)

Import the GLB, put a camera at `pose` (glTF is Y-up, Blender is Z-up; the importer handles it),
light with the studio HDRI plus a sun, render with Cycles and the AgX view transform, return a PNG.
A test scene built this way (`room.py` in the session notes) produced the sample picture; it still
needs checking against a real Pascal export, whose materials and units are unverified.
