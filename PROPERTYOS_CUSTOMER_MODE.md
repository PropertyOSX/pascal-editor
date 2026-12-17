# PropertyOS customer mode

## Mandatory development policy
Reuse the full upstream Pascal Editor and its native packages, host props, plugins, scene state, tools and camera controls. Configuration before customization; customization before new development. Do not recreate existing features or replace engines without explicit approval. Preserve upstream main and existing Decoratus production. Cloud-only development; no local PC installation. Do not provision paid infrastructure without approval.

## Customer experience
Open directly inside one furnished room at an eye-level saved viewpoint. Default Decoratus experience: living room, selectable interior wall surfaces, paint, wallpaper, murals, tiles, panelling, furniture and custom artwork. Provide preset interior viewpoints, reset view, limited zoom and look-around. No exterior orbit, behind-wall views, roof/floor/site/structural editing or access to other rooms. Customer permissions must be enforced beyond hidden UI; isolate projects and validate permitted scene changes server-side before public release. Professional mode retains complete Pascal functionality.

## Implementation order
1. Audit existing editor host props, native preview/walkthrough, camera constraints, material tools, and scene initialization. Reuse existing behavior first.
2. Run unmodified editor in private cloud preview using supported upstream setup. Use synthetic data only; never expose shared workspace to customers.
3. Configure a customer host using the complete @pascal-app/editor package and existing extension points. Establish a single-room scene, saved opening view, restricted camera and tool set. Keep professional mode unchanged.
4. Verify camera cannot leave room or expose wall backs via zoom, orbit, touch, keyboard, view switching or reset; verify permissions and project isolation. Test desktop/mobile.
5. Add supplier materials and evaluate existing Decoratus renderer and 4K comparison work only after baseline passes.

## Candidate upstream integration points (not yet validated)
- packages/editor/README.md: host props, registered views, room selection and scene persistence.
- packages/viewer/src/ui/components/viewer-opening-camera.tsx
- packages/editor/src/components/editor/custom-camera-controls.tsx
- packages/viewer/src/components/viewer/live-walkthrough-controller.tsx
- apps/editor/components/scene-loader.tsx

Status: requirements recorded; implementation, cloud runtime and tests pending.
