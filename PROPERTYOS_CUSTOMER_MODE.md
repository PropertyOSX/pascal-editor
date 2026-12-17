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
