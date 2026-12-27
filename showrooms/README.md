# Showrooms

Each folder is one styled room for the studio catalogue: `base.jpg` is the room rendered in Cycles with neutral grey walls (albedo 0.6), and `walls.png` is a black-and-white map of where the walls are. The browser multiplies the wall pixels by the chosen paint colour (`apps/editor/lib/showroom-recolour.ts`), so the lighting, shadows and texture stay as rendered.

Rebuild with `services/showroom/showroom.py` (see its docstring). These files sit outside `apps/editor` on purpose: the studio is close to Amplify's 250 MB size limit, so the pictures are loaded from `NEXT_PUBLIC_SHOWROOM_BASE` (default: this folder on the `propertyos/customer-mode` branch). The brief's longer-term home for showroom pictures and surface masks is Cocoon.

`room-3d/index.html` is different: a finished 3D sample room, opened by the studio's 3D walkthrough button (`apps/editor/components/walkthrough.tsx`). Its code is in `services/room-3d` on branch `claude/room-3d`.
