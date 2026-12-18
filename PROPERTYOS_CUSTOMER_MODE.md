# PropertyOS customer mode

## Mandatory development policy
Reuse full upstream Pascal Editor, native scene schemas, tools, persistence and camera controls. Configuration before customization. Preserve upstream main and Decoratus production. Cloud only; no paid infrastructure without approval.

## Customer setup
Ask number of rooms and shared ceiling height in metres. Generate a table of Room 1, Room 2, etc. with width and length inputs. Validate positive finite dimensions. Create independent rectangular blank room scenes grouped under one property project. No mandatory room labels, furniture, styles, doors or windows at setup. Dashboard lists rooms; customers may rename later without changing scene identity. Open selected room at eye level with neutral walls, floor and ceiling. Retain native opening placement and finish tools. Save independently and return to dashboard. No exterior orbit or behind-wall views. Professional mode remains unrestricted. Enforce permissions and project isolation before public release.

## Implementation order
1. Private official runtime baseline: confirmed running in Codespaces on port 3002, version 1.1.6. Full monorepo dev failed with exit 137; reduced concurrency rejected by Turbo.
2. Implement setup wizard and native scene creation using existing project/scene APIs. Verify graph schema and persistence first.
3. Configure customer editor host, camera and allowed tools; verify desktop/mobile.
4. Supplier materials and renderer integration after baseline passes.

## Status
Requirements updated. Official precompiled runtime is not the customized fork. Source changes and tests still pending.

## Development workflow on propertyos/customer-mode

Read AGENTS.md and DEVELOPMENT_LOG.md before changing code. The initial status above describes the starting point. Use the latest log entry for verified progress.

In a private cloud workspace with the pinned Bun and a current Node.js 24 runtime, run from the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts
bash scripts/propertyos-dev.sh
```

Keep the forwarded port private. The script uses port 3003 by default. The separate packaged CLI on 3002 does not pick up source changes. The script emits workspace dependencies sequentially with TypeScript's --noCheck, creates the geometry sandbox and viewer theme, and starts only the native editor app. No Turbo watcher pool runs. Restart the script after changing a compiled package. Perform type checks separately from the memory-intensive dev server.

- Start at /customer. Enter 1–100 rooms and a common clear height, then fill in the numbered width and length table in metres.
- Bookmark /customer?property=… after creation. The native scene ID survives a dashboard rename. Each room is a separate Pascal scene sharing the property ID.
- /customer/[id] uses the complete Pascal editor with a customer navigation configuration. Drag to look and use right-drag or two fingers to move. Return with All rooms. Pascal handles autosave.
- / and /project/[id] retain professional editing. A private development environment is essential. The routes and camera constraints do not enforce tenant authorization. Keep the footprint rectangular and fixed during customer trials.

Run focused checks after emitting dependencies:

```sh
bun test apps/editor/lib/property-scenes.test.ts
git diff --check
```
