# Whole-room 3D (test version, not used by the studio)

Works out a room's light once in Blender Cycles, saves it onto the surfaces, and packs the room into
one web page that can be spun, walked through and viewed from four corners. Written 22 Dec 2026 for
one test room; recovered on 27 Dec 2026 from the session record.

| File | What it does |
|---|---|
| `scene.py` | The test room: size, furniture positions, paints and lights |
| `bake.py` | Works out the light per surface (`SP` = samples, 120 used), exports the room |
| `stills.py` | The four corner photos, camera outside the room |
| `view/main.js`, `view/shell.html` | The viewer |
| `view/pack.py` | Cleans the light images and builds the single page |
| `view/shot.py`, `view/live.py` | Browser checks |

Paths are fixed to `/home/claude/bake` (`full/` for output). It also needs: `bpy` 5.3.1 in a venv;
`render_live.py`, a copy of `services/photo-render/render.py`; `room.glb`, the kept test room from the
private photo-render bucket; `floor.png`, made from `flooring/woodparquet/woodparquet_basecolor.webp`;
`three@0.170.0` and `esbuild` in `view/`.

Limits: one fixed rectangular room, furniture named by hand. It cannot yet take any customer's room.
