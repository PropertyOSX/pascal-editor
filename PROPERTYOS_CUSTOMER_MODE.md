# PropertyOS customer mode

## Mandatory development policy
Reuse full upstream Pascal Editor, native scene schemas, tools, persistence and camera controls. Configuration before customization. Preserve upstream main and Decoratus production. Cloud only; no paid infrastructure without approval.

Production here means the main Decoratus website and `main`. The customer studio (`propertyos-studio`) is deployed from `propertyos/customer-mode`, once a change has passed its checks and the owner has agreed to it.

## Where things stand
Read "START HERE" at the top of DEVELOPMENT_LOG.md: what is live, where the code is, how to deploy, what is unproven and what is waiting on the owner. As of 29 December 2026 the customer studio is a live MVP and building is paused.

## How customer mode works
- `/customer` is the property page. A property is a project; each of its rooms is a separate Pascal scene. Limits are in `lib/property-admin.ts`.
- `/customer/[id]` is the complete Pascal editor with a customer configuration. The room's size and shape are kept on the site node (`metadata.propertyRoom`); customers change them only through Room shape and size, which keeps their finishes, openings and furniture in place.
- Each customer has their own storage, opened from their sign-in, and may reach only the routes in `customerPathAllowed`.
- `/` and `/project/[id]` are the independent professional editor. Keep them unrestricted and unchanged by customer work.
- Rooms saved by earlier versions must still open.

## Development workflow

In a private cloud workspace with the pinned Bun and a current Node.js 24 runtime, run from the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts
bash scripts/propertyos-dev.sh
```

Keep the forwarded port private. The script uses port 3003 by default. It emits workspace dependencies one after another with TypeScript's --noCheck, creates the geometry sandbox and viewer theme, and starts only the native editor app. Restart it after changing a compiled package. Run type checks separately from the memory-intensive dev server.

Run focused checks after emitting dependencies:

```sh
(cd apps/editor && bun test lib)
git diff --check
```
