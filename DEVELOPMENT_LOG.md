# PropertyOS development log

## START HERE: where things stand (2 January 2027)

Everything below this section is history, oldest first. This section is the summary; keep it true, and rewrite it rather than adding to it.

**State.** Live site: app code `7967618f`, deployment `s0pupi4m2v`, 2 January 2027. It includes fitted features, room design and pricing from Cocoon, which stay hidden until Cocoon publishes features and approved products. Cocoon runs `propertyos/catalogue-live` at `78ccce1`, deployment `5g9t4nzht6`, with its database updated.

**Words, in code and on screen.** A *style* is the look of a room. A *feature* is one fitted thing we build, such as a TV wall or wardrobe (`FittedFeature`). A *design* is the whole finished room, and nothing smaller. What customers make from their own pictures is *artwork*. Chimney breasts and alcoves are also called features inside `lib/room-shape.ts`; saved rooms hold that name, so it stays.

**What a customer can do, all live at studio.decoratus.co.uk**
- Properties and rooms: type sizes, or import an iPhone room scan (USDZ or JSON). L-shapes, chimney breasts, alcoves, sloping loft ceilings, roof windows, small dormers.
- Design: paint each wall face, doors and windows, furniture from the studio catalogue, prices in a room cart and a property basket.
- Make your own: one picture as a mural, wall print, tile mural or mosaic, dragged into place while designing and after it is up. Kept in the customer's private catalogue; only the owner and the back office see it.
- 3D rooms: "Make 3D room" bakes the customer's own room on AWS into a page they can walk round; "My 3D rooms" keeps and downloads them.

**Where to look in `apps/editor`**
| Subject | Files |
|---|---|
| Property page, making rooms | `app/customer/dashboard.tsx`, `lib/property-scenes.ts`, `lib/property-rooms.ts` |
| Room outline, lofts, changing a room | `lib/room-shape.ts`, `lib/room-loft.ts`, `lib/room-parts.ts`, `lib/room-resize.ts`, `components/room-dimensions.tsx` |
| Import room | `components/import-room.tsx`, `lib/scan-file.ts`, `lib/room-scan.ts`, `lib/room-fittings.ts` |
| Make your own | `components/artwork-maker.tsx`, `components/artwork-mover.tsx`, `lib/artwork-area.ts`, `lib/artwork-on-wall.ts`, `lib/put-artwork-on-wall.ts`, `lib/maker-layout.ts` |
| 3D rooms | `components/walkthrough.tsx`, `components/photo-bridge.tsx` and the service in `services/photo-render` (`walkthrough.py`, `maker.py`, `viewer/`) |
| Moving furniture | `components/furniture-mover.tsx` (pointer and drawing), `lib/furniture-drag.ts` (where it may go) |
| Basket and prices | `lib/basket.ts`, `lib/property-cart.ts`, `lib/catalogue-prices.ts` |
| Fitted features | `lib/feature.ts` (reading and pricing), `lib/feature-fit.ts` (fitting to a wall), `components/feature-details.tsx`; worked examples in `lib/fixtures/features.ts` |
| Filling and designing a room | `lib/auto-room.ts`, `lib/room-finishes.ts`, `lib/room-changes.ts`, `components/room-designer.tsx` |
| Studio and Cocoon products | `lib/studio-catalogue.ts`, `lib/use-published-catalogue.ts` |
| What a signed-in customer may reach | `customerPathAllowed` in `lib/decoratus-customer-auth.ts`. A new customer API route fails with 403 until it is added there. |

**Adding supplier products.** Publish them in Cocoon (the back office: repository `PropertyOSX/propertyos-core`, Amplify app `property-osx-admin`). The studio reads its published list and shows items and finishes beside its own pieces, with no studio release. A finish published this way has not been seen in the live picker yet: check the first one. What was learned about supplier CAD files is in the 21 December showroom entry.

**Putting a change live**
1. Work on a `claude/*` branch from `origin/propertyos/customer-mode`. Fetch again before pushing: other sessions share the branch.
2. Studio only: push to `propertyos/customer-mode`, then create an Amplify Gen 3 deployment (`amplifygen3`, eu-west-2, app `propertyos-studio`, environment `production`, that branch). It does not deploy by itself. About 2 minutes. Check the deployment says SUCCEEDED and names your commit.
3. Changes in `services/photo-render` also need a new service image; see `services/photo-render/aws/DEPLOYED.md` and the 28 December entries. Test it under a separate tag, then move `latest`, keeping the old image as `previous`.
4. To go back, redeploy the commit named at the end of the entry before.

**Known test noise.** `bun test lib` has two old failures (`bundled assets licence notice`). A full type check runs out of memory: check the changed files only. "Cannot convert undefined or null to object" in the local copy is an old Pascal worker message.

**Not yet proven**
- One full run on the live site, signed in, and on a real phone. At phone size the buttons at the top of the room are crowded.
- A real scan by the owner or a builder. Only public samples have been tried.
- A 3D room made from an imported room.
- How smooth dragging feels: the test machines had no graphics card.
- Features, Design my room and the renamed Make your own, seen signed in on the live site, and a 3D room with a feature in it.

**Waiting on the owner**
- Supplier models, finishes and prices, expected during January. Nothing in the catalogue had a price on 1 January 2027, and there is no supplier floor finish.
- His own features: one TV wall and one wardrobe he has really built, with sizes, materials, costs and fitting time. Claude writes the drawing. The two in `lib/fixtures/features.ts` are examples with made-up prices.
- Whether the builder or the homeowner pays. The basket adds up prices, but there is no checkout, order or payment.
- Prices for Make your own designs, which add nothing to the basket yet.
- The wall printer's make and model, for its file format.
- Whether to raise the limits of 5 3D rooms and 10 Make your own designs a day for each customer.

**Agreed next, when work resumes:** two or three builders each try it on a real job, and what they get stuck on comes first. **Catalogue plan:** one style first (Warm Contemporary), one living room with about 10 pieces that can be supplied, then a bedroom. **AI, later and only on his go:** the rules stay in charge of placing, sizes and prices. An AI may one day read a customer's wishes or photo and choose among approved products. Compare models on the same rooms first, give him the price, and send no names, addresses or contact details. **Offered, not asked for:** painting a whole main wall in one click.

**Working with the owner.** Plain words, no jargon. Build only what he has asked for. New AWS spend and secrets need his yes. This repository is public: no customer pictures, scans, names or credentials in it.

## 2026-12-18 · propertyos/customer-mode · 5a4c62b

The existing source checkpoint was pushed and verified against the staged Git tree. No changes to main, production or the separate CLI on 3002.

- Open /customer to enter a room count, shared height and numbered dimensions in metres. Save the resulting property URL. Each room is a separate Pascal scene under one project ID. The dashboard supports renaming and reopening. Customer controls constrain the eye to the initial rectangular interior. Professional routes remain separate.
- Use bash scripts/propertyos-dev.sh for sequential dependency emits and editor development on 3003. In this cloud checkout, emitting the missing geometry sandbox and IFC exports resolved initial module errors. The editor served customer routes without exit 137. Reuse the running server for incremental changes. No full monorepo rebuild.
- bun test apps/editor/lib/property-scenes.test.ts passed 4 tests with 38 assertions covering validation, native geometry, persistence, independent renames and camera bounds. Scoped Biome checks and git diff --cached --check passed.
- Cloud smoke tests used disposable data. POST /api/customer created two scenes. PATCH rename and PUT edit survived reload with the other room unchanged. Chromium created two rooms, renamed one, checked a 390px dashboard, opened Pascal and returned via All rooms. The first screenshot still showed a loading indicator. The viewer fell back to WebGL and reported failed external drywall texture loads. A separate fetch rejection was also logged.
- Full editor type checking stopped under memory pressure. Avoid running it concurrently with Next. Customer navigation is not an authorization boundary. Keep trials private. Structural edits can invalidate original bounds.
- Next verify a settled canvas and camera gestures, check the failed requests, and test the unrestricted professional route. Before public use enforce owner access and address changes to room geometry.

## 2026-12-18 · propertyos/customer-mode · rollback milestone based on dcd2758

- Reproduced incomplete rollback with concurrent SQLite deletes when the third save fails. Cleanup now uses sequential native deletes with expectedVersion, continues past conflicts and reports partial failures to the server. A concurrent rename and a pre-existing property survive cleanup.
- bun test apps/editor/lib/property-scenes.test.ts passed 5 tests and 48 assertions including the new SQLite failure regression. Scoped Biome checks passed. Reused existing dependencies and server.
- Follow-up Chromium reached the room and scene event stream (HTTP 200). Screenshot timed out after fonts loaded. No repeated full builds. Next use a GPU-capable browser on the private cloud dev server at /customer, open a generated room, verify textured walls, orbit and pan against each boundary, then compare /project/[id]. Inspect failed material requests and the separate fetch rejection before changing the renderer. Prior access and type-check limitations remain.

## 2026-12-18 · propertyos/customer-mode · private room preview from f63f431

- Reused port 3003 and POST /api/customer for a single 4 × 5 m room with 2.6 m clear height. The geometry fixture now matches it. bun test apps/editor/lib/property-scenes.test.ts passed 5 tests with 48 assertions. No builds or dependency changes.
- Headless Chromium rejected the cloud proxy CA on Draco, Basis and drywall requests. In a disposable test HOME, initialized an isolated NSS database with certutil and imported the installed environment-proxy-ca and nebula-dns certificates from /usr/local/share/ca-certificates. TLS verification stayed enabled. Both Draco files, both Basis files and all four drywall KTX2 maps returned 200. No renderer or customer trust setting changes.
- In native Pascal low quality WebGL software fallback, initial readiness timers expired before progressive wall builds completed. Waited for all four wall meshes and examined four corner captures including floor and ceiling. Mouse rotation and right drag, Chromium CDP one- and two-contact gestures moved the camera. All 327 sampled frames during movement and view checks stayed inside bounds at 1.60 m above the slab. Physical mobile and hardware WebGPU remain untested.
- Owner-only HTTP 3004 forwards to the running loopback editor via workspace service work/pascal-preview.mjs outside the repo. Port 3000 left untouched. Room path /customer/8552894afe6c returned 200 through the non-loopback listener, foreign Origin returned 403 and signed-out hosted request returned 401. Owner browser session still needs personal testing. Cloud restarts the forwarder on wake. If the editor stops, reuse the original PASCAL_DATA_DIR=/tmp/pascal-dev-data and run bun run dev --port 3003 from apps/editor with existing emits. Test data is temporary.
- Next step is personal review of the private room. Keep private pending the access controls described above.

## 2026-12-18 · propertyos/customer-mode · owner-only Studio staging from 4ff05a1

- Added opt-in PASCAL_AUTH=decoratus to native Pascal login, throttle and session handling. A fixed Decoratus Amplify endpoint receives an email/password sign-in for the configured staging owner only. Require a matching verified server session, attempt transient sign-out, then issue a one-hour Pascal admin session. This is separate sign-in with the same credentials. No account sync, Google-only login or multi-customer isolation. Registration stays on Decoratus. Never expose this single-owner editor to general signups.
- Read-only live /auth/get-session returned HTTP 200 and null signed out. From apps/editor, bun test lib/studio-auth.test.ts lib/self-host-auth.test.ts proxy.test.ts passed 29 tests, 168 assertions including simulated provider, origin check, signed cookie and customer gate. No real user sign-in tested. bash -n scripts/studio-staging.sh passed and missing Codespace was rejected. No installation or full build. Next automatically reloaded configuration.
- Deployment blocked. Connected GitHub account reported zero Codespaces and repository Codespaces API denied integration access (403). Cloud preview requires separate OpenAI authorization and its current forwarder strips cookies. Do not point this login through that forwarder.
- Next use the existing private Codespace with prepared dependency outputs. On propertyos/customer-mode fast-forward from origin, set STUDIO_OWNER_EMAIL to the verified owner and AMPLIFY_BACKEND_PUBLISHABLE_KEY via Codespaces secrets. Forward 3003 as Private in Ports and run bash scripts/studio-staging.sh with 3003 free. The launcher requires gh access, uses a fresh signing secret each start and a separate ignored data directory. Verify a real login, room creation, reopen and logout. No production changes.

## 2026-12-18 · session close / owner acceptance review · base 0191d267

### What actually worked on the owner's computer

- The OpenAI cloud preview URL was inaccessible to the owner despite the port 3004 setup; the owner saw an authentication/portal access error. We switched to the existing GitHub Codespace on `propertyos/customer-mode`, not a new machine, and left Decoratus production, upstream/main and the official CLI on 3002 untouched.
- Codespace: existing 2-core / 8 GB RAM / 32 GB storage environment for this repository. Its old checkout was at 29bdca07 with a single local devcontainer-lock change. The owner stashed that file as "Preserve Codespace lock change", then fast-forwarded to 0191d267. Do not discard that stash. Git status was clean after the pull.
- The Codespace's `node` was a Bun fallback symlink. Installed official Node.js 24.24.0 under `$HOME/.local/node24` with the distribution SHA-256 checksum verified; Bun 1.4.4 was already present. Use `export PATH="$HOME/.local/node24/bin:$PATH"` in each fresh terminal and check `node --version`. All six dependency packages (core, geometry-script, viewer, nodes, ifc-converter, mcp) emitted sequentially using the same build steps as `scripts/propertyos-dev.sh`, including the geometry sandbox and viewer theme. Reuse these outputs; avoid reinstalling or rebuilding unless they are missing or a source package actually changed.
- Forwarded Codespace port 3003 as **Private**. `scripts/studio-staging.sh` started Next.js 16.5.1 and served the Decoratus Studio login. The owner could not complete the real Decoratus email/password sign-in (password unavailable); the integration code remains committed but real provider authentication is unverified. No Google-only sign-in implementation. For owner review only, stopped that process and started the same editor using native Pascal password authentication, a fresh random temporary admin password, no scene API token and the same ignored `.studio-staging-data` directory. The local password login returned HTTP 204.
- **Owner acceptance evidence:** authenticated in their own desktop browser, completed onboarding to create four independent rooms, saw the "Your rooms" dashboard, and opened Room 1 in native Pascal. Screenshot confirmed an interior view with walls, floor and ceiling. This is the first actual owner-visible milestone; the owner reported that the editor was slow and much too complicated. This screenshot does not verify physical touch, WebGPU, full camera containment, customer save/reopen behaviour or satisfaction with rendering quality.
- Initial login compile took roughly 86–101 s; a subsequent login GET was 2.9 s. The customer and editor routes also compile on demand in Next dev. Separate the cold compilation cost from actual warm load and interactive frame-rate/latency measurements. The dev server reported a slow filesystem; investigate before changing the renderer.

### Resume safely

1. Open the existing Codespace and use its terminal at the repository root. Run `git status --short --branch`, preserve any unrelated local changes, and fast-forward the customer branch only (`git pull --ff-only origin propertyos/customer-mode`). Read AGENTS.md, PROPERTYOS_CUSTOMER_MODE.md and this log. The current handoff is a documentation-only commit beyond the last code checkpoint.
2. Restore Node on PATH as above. Check existing dependency outputs and port visibility; port 3003 must remain Private. Do not expose the native admin workspace publicly. Do not persist, commit or share passwords, session cookies, keys or owner account details. The owner's earlier temporary password was shared in chat; do not reuse it. Stop the server and generate a fresh password before any future staging session. Stop/suspend the Codespace at end of use to avoid idle compute consumption.
3. For private owner-only UI tests while Decoratus auth remains unresolved, use the native Pascal password mode with a newly generated strong credential, `PASCAL_DATA_DIR="$PWD/.studio-staging-data"`, `PASCAL_AUTH` and `PASCAL_SCENE_API_TOKEN` unset, and start `../../node_modules/.bin/next dev -H 127.0.0.1 --port 3003` from apps/editor. Authenticate at the private forwarded /customer URL. For the actual Decoratus integration, securely configure STUDIO_OWNER_EMAIL and AMPLIFY_BACKEND_PUBLISHABLE_KEY outside the repo and use the existing staging script; test with a verified email/password account. Do not weaken access controls. The SQLite staging scenes are test data, not a production database.

### Agreed next milestone: simplified Customer Design Studio

The user has established that exposing Pascal's full professional UI is unacceptable for customers. Keep native scene geometry, storage, renderer, material system, object placement and existing camera integration. Create a visually distinct, simplified customer host interface using the existing Editor integration points (sidebarTabs, navigation and viewer toolbar slots, cameraControlsSlot), extending them only where necessary. Keep the unrestricted professional path separate and verify it still works.

- **First priority:** remove the professional Build/Plugins/outdoor/structural tools, storey controls, technical inspectors, floating room area label and 2D/3D/Split selector from customer mode; provide a spacious interior canvas, simple undo/redo/save and clear back-to-rooms navigation. Start with walls, floors, ceiling, furniture, lighting. Keep room dimensions and structural modifications under professional control (approved customer door/window placement can be supported separately, not full structural editing). Do not merely hide buttons as a substitute for authorization.
- **Next:** click/tap an interior surface, apply paint, wallpaper, tiles and mosaics from a concise material catalogue, preserve the opposite face, and persist the native scene. Support intuitive drag-and-drop or tap-to-place furniture using existing native item placement. Prices and approved supplier materials follow after the basic interaction works. Use a brighter neutral interior lighting baseline; do not replace the renderer prematurely.
- **Device strategy:** desktop and tablet editing with touch-friendly controls; phone primarily project finances, documents, photographs and viewing saved/configured rooms, not complex structural/design editing. Test actual desktop/tablet input when possible.
- **Performance gate:** record cold compilation, warm page load, render settling, interaction responsiveness and resource consumption on the owner's hardware. Prefer scoped changes and cached/incremental builds. Confirm native save/reopen, per-room isolation, camera bounds, materials and unrestricted professional route. Remaining full type checking, real provider auth and tenant/owner authorization must be addressed before any public trial.
- **Hosting direction:** Codespaces is a private temporary development server, not production hosting. Evaluate a separate AWS Amplify Gen 3 staging deployment and durable PostgreSQL-based property/scene persistence with S3 assets/documents. Validate compatibility with native scene operations, streaming, storage and auth; do not assume Amplify can host the current SQLite server as-is. No EC2 or paid new infrastructure without owner approval; no changes to existing Decoratus production.
- Commit/push each working milestone to `propertyos/customer-mode`, update this log, verify the remote commit, and stop before unnecessary builds or long speculative work. First next task: a clean customer-only interface with a properly rendered room and simple surface-selection controls; owner must review this before adding more complexity.

Session closed with code at 0191d267, manual visual review completed, design simplification and performance work outstanding. No new application code changes were made during the owner acceptance review.

## Next extended session — customer MVP + owner catalogue manager (priority override)

The owner has one remaining extended development block and wants a functional, personally testable customer design workflow plus a usable owner-facing interface for uploading materials, finishes, furniture and fixtures. This is a vertical-slice sprint, not a visual polish or infrastructure exploration sprint. Complete and commit the smallest end-to-end workflow at each checkpoint before expanding it. Reuse native Pascal and existing compiled outputs. Timebox difficult integrations; do not spend the entire block on a single speculative fix.

### P0 — customer workflow in private staging

1. Replace the exposed professional customer UI with the minimal room canvas and product-category catalogue. Preserve native interior camera, room isolation and geometry; provide back to rooms, select, undo/redo and save. Keep full professional tools under separate professional mode.
2. Click/tap a wall's interior face, floor or ceiling and choose a compatible finish; demonstrate paint, wallpaper and tile/mosaic with native material application, sensible scale and orientation, no unintended change to the opposite wall face, and save/reopen persistence.
3. Demo furniture and fixtures using native item placement: select, drag-and-drop or tap-to-place, then move, rotate and remove. Keep items inside the room as appropriate. Provide simple catalogue filters/search, a product thumbnail, name, dimensions and price/unit where available. Basic door/window/lighting fixture placement only where supported by safe existing native tools; do not expose general structural modelling.
4. Verify a real end-to-end scenario: onboard property, open room, apply finishes, place furniture/fixture, save, return to dashboard, reopen, independently confirm another room is unchanged. Test simple desktop and tablet interactions and record warm loading/interaction performance separately from Next dev cold compilation. Mobile remains viewing/project management rather than complex editing.

### P0 — owner/back-office catalogue manager

Implement an authenticated, owner-only catalogue screen (not visible or writable by customers) with real persisted records, not a static mockup. Use existing native asset/material types, scene IDs and storage conventions. Private staging may use an explicit ignored data directory and native persistence, with a clear storage adapter path to PostgreSQL/S3 later. Never write uploaded test assets or credentials into the public Git repository.

- Add/edit/archive or unpublish product records; categories: wall finishes (paint, wallpaper, decorative panels, mosaics and printed ceramics), floor/ceiling finishes, furniture, lighting, fixtures/fittings. Minimum fields: product name, category, customer-facing thumbnail, price with unit where available, supplier/brand or reference, physical dimensions/material repeat size where relevant, compatible surfaces or placement type, publication status.
- Material upload: common supported raster image(s), including a base-colour texture; expose repeat/real-world scale and optional native-supported normal/roughness maps. Prefer native catalogue/texture formats and do not fabricate photorealistic properties or unsupported map types. Preview inside a room.
- Furniture/fixture upload: start with self-contained GLB and thumbnail (or another existing native-safe supported format only if tested). Record real dimensions/orientation and native placement behaviour (floor/wall/ceiling as appropriate). Reject unsafe formats, invalid or oversized input, external dependencies and untrusted executable content; verify storage isolation and server-side authorization. Use owned/licensed test assets, not unverified upstream bundled commercial assets.
- Publish one uploaded material and one uploaded furniture/fixture item; the customer catalogue must consume the newly persisted published records without a code edit or full build. Apply/place both in a generated room, save/reopen and confirm the records actually persist. Test unpublished items are not offered for new placement; preserve already-saved scenes safely.
- Minimum useful commercial functionality is editable product pricing and an understandable design summary; full live quotes, payments, supplier feeds and contractor workflows are later work unless the P0 path is finished early.

### Execution gates / handoff

Work in small, testable commits: (A) reduced customer shell and native selection, (B) finishes and item placement, (C) owner uploads/catalogue persistence, (D) live customer consumption and save/reopen, (E) user smoke test and log. Prefer a functional thin vertical slice with one material and one asset over many unfinished categories. Reuse running Codespace if available, avoid redundant full builds/typechecks, but run targeted validation at each milestone. At each checkpoint push and verify the remote commit and document exact remaining failures. If time runs out, preserve working code and give the owner the private preview and explicit next steps. Do not change main, Decoratus production or order paid infrastructure.

"Fully functional" here means a private customer MVP with the complete demonstrated workflow and a real catalogue manager; a public customer launch still requires real account/tenant authorization, durable hosted data/asset storage, licence checks, security and performance validation, and a compatible AWS deployment. Do not skip those gates or imply that staging is public-ready.

## 2026-12-18 · propertyos/customer-mode · rendering and performance direction · base 854e7a4f

### Owner decision: responsive live editing, high-quality stills on demand

The owner reports that the official hosted Pascal editor runs smoothly on the same device while our Codespace preview lags. Treat this as useful comparative evidence, not proof of the bottleneck. Keep the next sprint's P0 customer workflow and owner catalogue manager intact. Build a lightweight, intuitive live room configurator rather than continuous photorealistic rendering; provide high-quality still-image generation/rendering as a separate, on-demand capability. Do not require a dedicated server GPU for routine interactive editing.

- Reuse Pascal's existing Three.js / React Three Fiber rendering stack and native scene/material APIs. Prefer improving the existing customer viewport over maintaining two independent engines. The existing native scene remains the source of truth; preserve room dimensions, camera restrictions, selected SKU/material, physical texture scale and furniture placement.
- Investigate [pmndrs/upscaler](https://github.com/pmndrs/upscaler) (Three.js/WebGPU FSR-based upscaling) as the first reconstruction candidate. Check the fork's exact Three.js, R3F, renderer and post-processing versions against the library's requirements, licence and maintenance status. Start with an isolated compatibility experiment and a feature flag; test WebGPU support and retain the existing WebGL/native fallback without requiring unsupported effects. Do not assume compatibility, temporal reconstruction support or performance gains without measuring them. Rendering 720p internally for 1080p output processes approximately 56% fewer source pixels (1080p to 4K: 75% fewer); these are illustrative pixel counts, not guaranteed GPU savings. Check edge quality, textile/mosaic detail, motion ghosting and reconstruction overhead.
- Add adaptive device-pixel ratio/internal resolution and scalable effects: reduce render cost during camera movement and drag-and-drop, restore fidelity once stable. Evaluate demand-driven rendering when idle, progressive refinement, baked/cached static lighting and inexpensive dynamic contact shadows. Invalidate lighting correctly for geometry, furniture or finish changes; never bake selected product colours irreversibly into a shared scene. Compress and lazy-load textures/GLB assets, cap texture resolution and geometry complexity, use appropriate mipmaps and levels of detail where supported. Maintain safe, reversible quality settings and handle device loss and memory limits.
- Keep an optional synchronized enhanced preview/split view under consideration for capable desktops only. Use shared authoritative scene data and camera sync; test whether a single viewport with a quality toggle is more efficient than two canvases. If split-screen is implemented, cap the secondary preview's refresh rate, avoid duplicate resources where supported and disable it automatically on constrained hardware. Tablet editing should remain touch-friendly with a single viewport/quality toggle; phone remains project finances, documents and saved room images/viewing. Professional structural editing stays separate. No requirement to implement a second live viewport for the MVP.
- Provide an explicit Generate high-quality image action after the configuration is saved. Capture the authoritative scene revision, camera, materials, lighting and catalogue identifiers; generate/render a still asynchronously and store it with the project. Use physically faithful rendering where exact product/dimension accuracy is required; if AI image enhancement is used, label it illustrative and do not let it silently change specified products or geometry. Generated imagery must not alter the saved scene. High-quality rendering/AI compute can be evaluated independently and on demand; no paid services or GPU infrastructure without approval.

### Performance investigation and acceptance gates

1. Establish comparable baselines on the owner's actual hardware/browser: official Pascal, our warm private development preview, and our production-mode customer branch build. If feasible compare an unmodified production build too. Measure cold compile separately from initial and warm load, asset/network timings, time until room ready, frame time/FPS (including p95), pointer-to-display latency, memory and rendering backend (hardware WebGPU versus WebGL/software fallback). Test a blank room and the same room with representative finishes, furniture and fixtures. Check device pixel ratio, excessive render loops, asset fetch failures, texture decoding and geometry-update costs.
2. The current Codespace is 2 cores / 8 GB RAM / 32 GB storage, with earlier cold login compilation around 86–101 s and a slow filesystem warning. Do not spend on larger hosting before isolating server compilation/asset delivery from browser-side rendering. Evaluate a production-optimised private staging deployment (Vercel as a comparison candidate or existing AWS Amplify infrastructure, subject to runtime/storage/auth compatibility and owner approval for new spend). AWS remains the intended central PropertyOS data and asset infrastructure; verify durable scene storage and authentication integration rather than relying on ephemeral SQLite in serverless hosting. Preserve existing production, main and the separate professional editor.
3. Benchmark native quality, adaptive resolution/demand rendering and the upscaler independently before combining them. Compare same-device visual quality and frame times on desktop and tablet; aim for responsive editing, with 30 FPS minimum and 60 FPS preferred as proposed targets subject to device/scene testing. Verify stable fine-pattern materials, correct surface selection, drag/drop, camera containment, native save/reopen and independent rooms. Reject changes that harm correctness or stability. Keep the existing P0 vertical slice ahead of speculative visual polish and timebox renderer experiments.

**Status:** owner-approved direction and research candidates only; no renderer code, dependency, hosting, infrastructure or database changes made in this handoff. No new performance measurements or compatibility tests run. Next executable step: profile the private production-mode baseline, then test native adaptive rendering and pmndrs/upscaler compatibility in a small isolated experiment as time permits alongside P0 delivery.

## 2026-12-18 · owner deployment direction · base 43ce79ee

The owner explicitly wants the real AWS Amplify production-mode stack to become the working sandbox for PropertyOS Studio, not the Codespaces dev server. There is no active Studio customer service to interrupt at this stage. This supersedes the earlier preference to defer production-mode deployment until the customer MVP is complete: establish a live, access-controlled Studio test endpoint now and deploy working checkpoints there from GitHub. Use Codespaces only for source development/build diagnostics, not as the performance baseline. Keep the separate Decoratus marketing site and upstream/main intact unless separately requested. Live hosting is not equivalent to opening an unauthorised multi-tenant or admin workspace to the public; use synthetic test data and retain owner authentication while testing.

Verified the branch's editor package uses Next 16.5.1, Three.js ^0.187 and R3F ^9.8.2. The upstream Docker runtime uses persistent local SQLite, so the existing server cannot be assumed to support durable saves on serverless Amplify compute; verify the target Amplify Gen 3 adapter, native scene routes/events and storage/auth integration. First get a real production build deployed, with clearly identified disposable test data or durable remote storage as appropriate, then compare warm load, asset fetches, frame times and interaction with the official Pascal on identical hardware. Preserve rollback via versioned Git deployments. AWS console returned HTTP 403 in the current session; no AWS resource, app, build or deployment changed or verified. Obtain authorised AWS access and inspect the existing apps/environments before configuring the Studio deployment. No paid new infrastructure or unprotected admin endpoints implied.

## 2026-12-18 · AWS Amplify Gen 3 Studio infrastructure

Owner approved creation of a separate app and its two IAM execution roles. AWS MCP authenticated successfully; read-only inspection verified the existing decoratus-web Gen 3 app in eu-west-2. Created propertyos-studio in eu-west-2 with production and preview environments and separate AmplifyGen3Execution-propertyos-studio-production and AmplifyGen3Execution-propertyos-studio-preview roles. Trust restricted to amplifygen3.amazonaws.com, the account, and each environment ARN; no permission policies attached at creation; both environment permission modes SCOPED. AWS ListApps and GetEnvironment verified both apps and both new environment/role assignments. Decoratus configuration unchanged. No shared credentials, broad role grants, database, Git source connection or application deployment created yet. Next prepare a compatible monorepo production build, connect only the customer branch and securely configure owner access and durable scene persistence; authorize the build and production deployment before executing. No verified Studio endpoint yet.

## 2026-12-18 · Amplify production-build preparation

Added --prepare-only to scripts/propertyos-dev.sh (leaves existing dev behaviour unchanged); bash -n passed. Added amplify.jsonc naming propertyos-studio with pinned Bun 1.4.4 frozen-lockfile install (ignore dependency lifecycle scripts), the existing sequential package preparation and official Amplify Gen 3 Next.js adapter run from apps/editor, output apps/editor/.amplify; ignored generated output. Git commits 6cecfdcb, 843a5cb1 and 853c4490. Applied and read back the same Web.BuildConfig on AWS propertyos-studio. No dependency install or production build actually run; config is untested on Amplify, and native SQLite/runtime compatibility remains unresolved.

AWS UpdateApp to connect https://github.com/PropertyOSX/pascal-editor failed with ValidationException: The Git account is not connected for use. ListGitConnections confirms only decoratusltd is connected in eu-west-2. Owner must authorize AWS Amplify Gen 3 GitHub access for PropertyOSX/pascal-editor via the AWS console (or follow the console link printed by aws amplifygen3 app edit --app propertyos-studio --git https://github.com/PropertyOSX/pascal-editor --git-branch propertyos/customer-mode --region eu-west-2). Scope to this repo. Then configure branch tracking for customer-mode only, verify owner-only access, run first approved build, inspect build/runtime logs and fix failures, and verify live URL. No live editor yet; Decoratus unchanged.

## 2026-12-18 · organisation/interface segregation and independent update cadence · base 53c7dd3a

Owner direction: organise PropertyOS work by party/interface so each can be developed, tested, updated and released independently, including in parallel ChatGPT/Codex sessions. Keep a shared PropertyOS core as the source of truth rather than building unrelated copies of Pascal or duplicating customer/project records. Git branches are development and release isolation, not an access-control or tenant-security boundary.

### Proposed organisational workstreams and interface boundaries

- Customer-facing Studio (`propertyos/customer-mode`, existing): simplified room-only configuration, approved materials and furniture, own-project quotations, finances, documents and saved imagery. Desktop/tablet editing; phone primarily project management and viewing. No unrestricted structural modelling or internal commercial data.
- Owner catalogue/material manager (proposed `propertyos/catalogue-admin`): upload and manage materials, finishes, furniture, fixtures, prices and publication; customers consume published records through the shared catalogue API. Keep this a P0 milestone alongside customer Studio.
- Professional design/back-of-house (proposed `propertyos/professional-mode`): full native Pascal editing, structure, geometry, drawings and specialist tools; authorised staff only.
- Contractor portal (proposed `propertyos/contractor-portal`): assigned projects, relevant drawings/documents, schedules, tasks, site updates and evidence; no unrelated projects or internal margin data.
- Supplier portal (proposed `propertyos/supplier-portal`): own catalogue, product records, orders and fulfilment as permitted.
- Management and super-admin (proposed `propertyos/management`): CRM, procurement, project finance, reporting, oversight; privileged administration for users, roles, brands and configuration. Separate privileged functions and limit access to each role.
- Shared-core changes and performance experiments may use dedicated short-lived feature branches/workstreams; keep one authoritative scene contract and compatible versioned APIs. The suggested names are not branches that have been created; decide exact repository/app boundaries as the corresponding work begins.

### Independent updates and release workflow

1. Assign each session a named branch, separate checkout/worktree and clear file/module ownership. Read the latest remote development log and relevant requirements, fetch the branch before editing, and coordinate shared schema/API, lockfile, deployment configuration and infrastructure changes. Never run competing writers against the same files or branch; no force-push over another session's work.
2. Use narrowly scoped commits, targeted tests, branch previews and pull requests; inspect differences and resolve conflicts before merging. Prefer short-lived feature branches and integrate shared fixes promptly rather than permanently diverging copies of the core. Preserve upstream/main and existing Decoratus production. Maintain an explicit stable release revision per interface and a rollback path.
3. Plan independently deployable interface applications/build targets (for example, distinct Amplify apps or separately configured environments where appropriate), with common authentication, project/scene APIs, catalogue, database and asset/document storage. Each interface can have a different update/release cadence: customer releases can be validated carefully while internal tooling receives more frequent updates. Avoid rebuilding/redeploying unrelated interfaces unnecessarily. Test against the real AWS production-mode stack using access-controlled test deployments and synthetic data; do not expose unfinished portals publicly or provision new paid resources without approval.
4. Enforce party and organisation segregation in the backend: authenticated identity, server-side role and brand/organisation membership, tenant/project ownership or assignment checks on every API and asset access, least-privilege IAM, scoped storage permissions, and audit history. Separate frontend URLs, branches and hidden controls alone provide no security. Preserve consistent scene/catalogue identifiers, revision/version checks and backward-compatible migrations; test cross-role and cross-project denial and old-scene load before public release. Never commit secrets, customer data or private commercial records to the public repository.

**Status / next step:** architecture and working-policy handoff only; existing customer branch and P0 scope remain unchanged. No new branches, applications, access grants, code, deployments or database changes were made in this session. Next continue the authorised Studio hosting/customer MVP and owner catalogue path; introduce separate workstreams/build targets when their boundaries are agreed and validate shared interfaces before parallel implementation.

## 2026-12-18 · first live Amplify build attempts

AWS ListGitConnections now confirms propertyosx and decoratusltd authorizations; Studio source connected to PropertyOSX/pascal-editor. Changed production branch pattern from main to propertyos/customer-mode, preview restricted to propertyos/preview/*, with automatic triggers disabled during manual build debugging. Production variables include sensitive temporary owner password and disposable /tmp scene directory; no durable database yet. Password values are not in Git. AWS rejected RUNTIME scope, so used supported ALL scope for these test-only settings; rotate the temporary credential before customer use. No changes to Decoratus or upstream main.

Manual production deployment mv53amumxp resolved to fe477382 (concurrent documentation commit) and FAILED after 68 seconds. AWS StatusReason confirms core, geometry-script (sandbox built), viewer, nodes, ifc-converter and mcp prepared successfully, then nested npm exec/npx invocation ended exit 127: @aws-amplifygen3/adapter-nextjs: No such file or directory. No live URL. CloudWatch build group not present at first check; deployment status provided actual error. Committed dba86630 separating npm exec preparation from the adapter launch, mirrored build settings to AWS, started retry y9gdzy5rdq (QUEUED at request acknowledgement). Await result; verify auth gate, live URL and performance before accepting. No actual scene/interaction benchmark yet.

## 2026-12-18 · production compilation achieved, packaging limit identified

Retry y9gdzy5rdq failed after invoking Next.js successfully, but the 1000-character deployment status truncated the cause. Checked IAM roles: Decoratus has PowerUserAccess; Studio initially had no attached policy. Added inline StudioScopedLogging to each approved Studio execution role, limited to create/write own build and environment runtime log groups/streams, with read-only DescribeLogGroups required account-wide; no PowerUser policy. CloudWatch confirmed the Studio build log group and full stream on diagnostic build fx2u1bt3nu. Frozen Bun installed 851 packages; all six workspace preparation steps passed; Amplify detected the monorepo and Next.js 16.5.1; optimized production build completed, copied 1307 static assets plus public assets, generated default and middleware compute bundles. Deployment failed exclusively at adapter size validation: default compute 356.2 MB exceeds 250 MB. No live URL yet. This is a hosting packaging limit, not evidence of slow browser GPU. Commit 7c8d7cb added read-only largest-path disk usage diagnostics if packaging fails; AWS build configuration mirrored; deployment yzfhkrlsbg queued. Await actual per-directory sizes before pruning any dependencies, and consider existing Docker image on AWS if a faithful native scene server cannot fit safely. No changes to Decoratus, main or actual rendering behaviour. Secret variables not logged.

## 2026-12-18 · targeted Amplify packaging optimisation

Diagnostic deployment yzfhkrlsbg failed at the same size gate. Largest server bundle paths: .next/static 144,964 KiB (including 108,636 KiB media), .next/server 160,472 KiB (including extensive SSR .js.map debugging files), public 33,896 KiB, node_modules 35,584 KiB (18,088 KiB native sharp/libvips library). Reviewed official Gen 3 adapter source: static assets are copied to the CDN and .next/static is retained in compute; size validation occurs before manifest generation, so do not bypass it. Verified Next.js v16.5.1 supports experimental.turbopackSourceMaps and serverSourceMaps. Commit a4f41275 conditionally disables these source maps and Next image optimization for Amplify builds only, leaving browser 3D geometry, textures, lighting and native editor unchanged. Images served directly rather than dynamically resized; confirm actual load time and assets in browser. Deployment nitb5ajswc queued using customer branch. Still no proven live URL; inspect build status and smoke-test before marking success. No durable scenes yet; no changes to Decoratus or main.

## 2026-12-18 · first live AWS production sandbox

Deployment nitb5ajswc at commit a4f41275 completed successfully in eu-west-2; build SUCCEEDED at 13:27:36 UTC, deploy SUCCEEDED at 13:27:50 UTC. Confirmed both source-map settings active, 1307 static assets copied, default and middleware compute bundles built, size/entrypoint and manifest validation passed. AWS production alias routes 100% to this deployment: https://propertyos-studio.amplify.app (immutable deployment https://nitb5ajswc--propertyos-studio.amplify.app). Independent browser smoke check loaded the production alias and redirected to /login, rendering Pascal's admin-password form. Auth gate is visible; authenticated editor, scene CRUD, rendering performance, materials and customer flow are NOT yet verified. Temporary generated admin credential must be replaced/set by owner in Amplify production variables, then deploy again as required; never store credentials in Git. Scene storage remains ephemeral /tmp pending durable storage. Automatic triggers remain off until deployment/rollback workflow is agreed; Decoratus and upstream/main untouched. Next: owner login, run production-mode customer/editor performance tests, then persistent project storage and catalogue interface. No rendering quality reduction was made to pass packaging.

## 2026-12-18 · owner access credential rotation

Owner requested usable temporary admin access. Existing sensitive PASCAL_ADMIN_PASSWORD was not recoverable from GetDeployment. Rotated it in production as a SENSITIVE variable; supplied new temporary password only to owner in chat (not Git, logs, or this document). Deployment adm8e4q4p1 queued using the exact previously verified code commit a4f41275, deliberately avoiding potentially parallel branch changes. This is single-instance admin access, not multi-user authentication. Await deployment and verify production alias; prior deployment URL retains old credential. Future milestone: individual owner/customer accounts and backend authorisation; do not reuse temporary password for real customer data.

Owner credential redeployment adm8e4q4p1 SUCCEEDED, build 13:40:41 UTC, deploy 13:40:56 UTC, production alias 100% routed to new deployment. Verified AWS status and exact code revision; owner login still to be exercised. No Git secrets or unrelated application changes.

## 2026-12-18 · correct customer entry routing

Owner reported that successful production login opened native Pascal dashboard rather than agreed customer journey. Customer route /customer and room /customer/[id] were already present. Fixed on customer-mode branch: preserved the original projects dashboard at /backoffice (944fd997), made the PropertyOS Amplify root redirect to /customer (4dc6c56d), defaulted PropertyOS sign-in to /customer while preserving validated deep links and branded the login with a text wordmark (95b6e719). Native editor, settings, project error and app header home links point to /backoffice; replaced Pascal customer dashboard instruction with neutral design wording. Last code commit 14ef29d0. No auth-role separation yet: current owner password still allows both routes, so customer-facing multi-user access must wait for per-role authorization. No customer-flow geometry or storage changes. Existing deployed customer route can be accessed directly while waiting for deployment approval; new route code not yet compiled or deployed.

## 2026-12-18 · Decoratus is the single customer entrance

Owner clarified that customer testing and future production access must always start through Decoratus website Design Studio, not direct PropertyOS Amplify URLs or a separate Pascal password. Inspected Decoratusltd/decoratus-web main: app/studio/page.tsx selects CloudStudio when managed Gen 3 auth is configured; CloudStudio.tsx supports verified email and Google sign-in, token-mode sessionStorage, password recovery and currently renders the old tab-local Review prototype after authentication. PropertyOS studio-auth.ts is explicitly single-owner staging; self-host-auth.ts always returns ADMIN_PRINCIPAL. The current customer and scene APIs use global SceneOperations and do not enforce per-customer ownership. Do not connect public Decoratus customer sign-ins to those admin sessions or embed/share the temporary password.

Integration acceptance: (1) signed-in customers enter the new PropertyOS room journey directly from decoratus.co.uk/studio/, using their existing verified Decoratus identity; no second sign-in, admin password or direct Amplify URL in normal customer flow; (2) use managed provider identity verification on the server and immutable issuer/subject account mapping, not browser-supplied email/ID; (3) use existing customer-database branch schema, durable per-account and brand-scoped scene adapter and authorization of every customer route, scene, event and artifact; (4) put customer editor on a branded same-site route or subdomain after testing single-sign-on, logout, cookie/CSRF/origin and return path; (5) full Pascal backoffice remains separate and staff-only; (6) test registration/login, owner-only test access, multiple accounts unable to access each other's rooms, create/save/reopen and sign-out before switching Decoratus from Review to PropertyOS. Customer database workstream has locally tested SQL but no target DB or adapter deployed. Coordinate that branch before changing auth or storage. No public launch link or secrets added, no AWS or Decoratus deployment changed this turn.

## 2026-12-18 — Decoratus customer sign-in integration

- Separate integration branches `propertyos/decoratus-sso` (Studio) and `propertyos/studio-sso` (Decoratus); neither main branch changed. Studio review commit `95ef32b0`; Decoratus build commit `3bf78979`.
- Existing verified Decoratus sign-in is the customer entry point. Restricted signed short-lived server handoff, separate customer session, scoped scene routes and per-account temporary storage. Customer cannot use staff/editor administration routes. No new customer password, no credentials committed.
- Local signed-ticket, expiry, tamper, isolated account workspace and route restriction tests passed. Decoratus Amplify preview build `h1oqhxbsti` succeeded. Existing Studio Amplify preview deployment `ugo1vsrwzy` queued for integration commit. Production remains unchanged pending explicit approval and successful build. End-to-end verified-account browser testing still outstanding.
- Test storage is ephemeral, not production-grade persistent PostgreSQL; no live customer data should be entered. Ticket expires after 45 seconds; durable single-use replay protection remains a future hardening task.

### Production deployment — approved and completed 2026-12-18

- AWS Studio production deployment `vm133r3bjf` (commit `95ef32b0`) succeeded at 14:18 UTC; Decoratus production deployment `arigphtm8m` (commit `3bf78979`) succeeded at 14:20 UTC. Both existing production configuration sets were verified intact after adding the separate sensitive test settings; no secrets or account identifiers logged.
- Live unauthenticated Studio `/customer` redirected to `https://decoratus.co.uk/studio/` and displayed the existing Decoratus sign-in page in browser testing. No separate Pascal login needed for the intended test flow.
- End-to-end real customer login, room creation and reopen still await the authorized tester signing in. Test remains allowlisted; temporary storage is not a durable database; no schema or IAM changes made.

## 2026-12-18 · customer database schema workstream · base 3de580b1

Owner requested the initial database for customer login and room configuration, expandable into payments and project management later. Created a separate `propertyos/customer-database` workstream so the active customer-mode Amplify packaging/deployment session is not interrupted. Deliverables: `propertyos-database/001_customer.sql`, `001_customer.test.sql`, and `README.md` in that directory. Full PostgreSQL schema: organizations, accounts, provider identity mappings, customer membership, property projects, independent rooms, native graph revisions and scene-event cursor. Preserve existing property/scene IDs and the exact serialized graph/hash; authenticated transactions use account and organization context, RLS, separate NOLOGIN runtime/identity roles, least-privilege grants and immutable revisions. No passwords/card data; future quotes, orders, payments, documents and catalogue use additive migrations and stable IDs. The current SQLite factory and existing owner-only staging auth remain untouched. No new AWS resources, network access, login credentials, IAM grants or deploy changes made.

Validation: executed migration and fully rolled-back integration SQL on a disposable PGlite 0.6.3 PostgreSQL 19 WASM runtime; both passed, eight tables created. Tested owner/brand isolation, no-context denial, disabled account and suspended membership, restricted identity service, initial room/version constraints, stale-update guard, independent room save, graph hash/serialization, history protection and structural dimension write denial. No target AWS PostgreSQL instance, actual managed-auth session, backend adapter, native scene round-trip or multi-connection concurrency verified. Next: confirm target engine/cost, private connection and distinct schema/runtime/identity principals; apply to disposable target DB then implement authenticated PostgreSQL SceneStore adapter and end-to-end tests. Review the dedicated branch before integrating; do not merge or redeploy while active build debugging is in progress without coordination.

## 2026-12-18 · Claude session · customer database adapter branch · base 3103f72

Branch `claude/customer-db-adapter`, created from `propertyos/decoratus-sso` (3103f72). Merged `propertyos/customer-database` (ee4975f) in 0fbb65e so the schema in `propertyos-database/` sits on the SSO tip. Only conflict was this file; both entries kept. No application code changed yet. Read PROPERTYOS_CUSTOMER_MODE.md, the SSO log entries, and `SceneStore` (`packages/mcp/src/storage/types.ts`, backend union is `sqlite | supabase`) and `apps/editor/lib/scene-store-server.ts` (customers currently get a per-account temp-dir SQLite store).

Checks: `bun install --frozen-lockfile --ignore-scripts` FAILED in the Claude sandbox. The egress proxy returned 403 for GitHub API tarballs of sudhir9297/webxr-pascal-plugin, pascalorg/plugin-streetscape, sudhir9297/pool-pascal-plugin and pascalorg/plugin-trees. No dependency install, typecheck or test has run on this branch. Sandbox is Node 22.23.5 (repo asks for Node 24) and Bun 1.4.4 (matches).

Outstanding: install is blocked in this sandbox; database product and target AWS account networking not chosen or provisioned; no Postgres SceneStore adapter exists. Nothing deployed or pushed to other branches.

Next: obtain a working install (CI runner, Codespace, or attach the four plugin repos), then add a `postgres` backend to the `SceneStore` union and implement the adapter against `propertyos-database/001_customer.sql` with the per-request `propertyos.account_id` / `propertyos.organization_id` transaction context, plus cross-account denial tests, before touching customer routes.

## 2026-12-18 — Postgres room store (dormant until configured)

- Branch `claude/customer-db-adapter`, fast-forwarded into `propertyos/customer-mode`.
- Added `packages/mcp/src/storage/postgres-scene-store.ts` (+ `postgres-pool.ts`): same behaviour as the SQLite store, in Postgres, with every table keyed by `workspace_id` (one customer each). `createSceneStore` uses it only when `PROPERTYOS_DATABASE_URL` and `PROPERTYOS_WORKSPACE` are both set; the studio passes the customer principal as the workspace. With the variable unset nothing changes (temporary SQLite).
- Added `pg` 8.13.1 (+ `@types/pg`) to `packages/mcp`; `bun.lock` changes are additive only.
- Fixed a pre-existing type error in `apps/editor/lib/property-scenes.ts` (cast of child id).
- Added `.github/workflows/propertyos-check.yml`: type check, `apps/editor/proxy.test.ts`, SQLite and Postgres store tests against a Postgres 16 service container. Dependencies install fine on GitHub, so the sandbox install blocker no longer matters.
- Results (GitHub run on the final commit): type check pass; proxy tests 14 pass; storage tests 51 pass, 0 fail (9 Postgres tests incl. persistence across new store instances, cross-customer isolation, version conflicts, events).
- Outstanding: create the production database in AWS and set `PROPERTYOS_DATABASE_URL` on the studio app (needs owner approval: cost); network path from Amplify compute to the database; per-customer room limits; Row Level Security (isolation is currently enforced in code by `workspace_id`).
- Next: owner creates the database; set the variable; create a studio deployment; sign in and confirm a room survives a redeploy.
## 2026-12-18 · Claude session · branded studio address · base 3103f72

Branch `claude/branded-studio-domain` (f9809aa, 0bc157e plus this entry). The studio hostname was hardcoded as `propertyos-studio.amplify.app` in `decoratus-handoff.ts`, two origin checks in `scene-api-security.ts` and the two `/customer` pages. It now comes from one exported `STUDIO_ORIGIN`, which reads `PROPERTYOS_STUDIO_ORIGIN` (validated as an https origin) and defaults to `https://studio.decoratus.co.uk`. The handoff ticket audience uses the same value, so the Decoratus site (`decoratus-web`, same change) must run the matching version. Custom domain `studio.decoratus.co.uk` is Active on the production environment with an issued certificate (owner console screenshot), DNS managed manually.

Checks: no install or typecheck was possible in the Claude sandbox for this repo (proxy 403 on four GitHub plugin tarballs); edits are mechanical string-to-constant replacements. The Decoratus counterpart typechecked with `tsc --noEmit`. Not yet verified: live sign-in from decoratus.co.uk landing on studio.decoratus.co.uk, cookie behaviour on the new host.

Outstanding: confirm the Amplify production build for this commit succeeds before updating Decoratus; test sign-in end to end; social-login callbacks still use the `decoratus-web.backend.amplify.app` backend address.

## 2026-12-18 — Decoratus tab icon

- Branch `claude/decoratus-tab-icon`, from `propertyos/customer-mode` 9633670.
- Replaced the Pascal `app/favicon.ico` with `app/icon.png` (192px) and `app/apple-icon.png` (180px), cropped from the Decoratus emblem.
- `proxy.ts` matcher now skips `/icon.png` and `/apple-icon.png` (the sign-in gate would otherwise redirect the tab icon); `proxy.test.ts` updated to match.
- Checks: not run. Dependencies cannot be installed in this sandbox (proxy refuses four GitHub plugin tarballs), so typecheck and `proxy.test.ts` are outstanding.
- Next: run `proxy.test.ts` where dependencies install; after approval, fast-forward `propertyos/customer-mode` and create the studio deployment by hand.

## 2026-12-18 — Open the latest property after sign-in

- Branch `claude/open-latest-property`. `/customer` without `?property=` now redirects to the customer's most recently edited property (first match of `listScenes`, newest first) instead of showing the create screen. Cause found from the studio access logs: autosave PUTs were succeeding (200) and rooms were stored, but nothing remembered which property to open after sign-in.
- Checks: GitHub check on the branch (type check, gate tests, storage tests).
## 2026-12-18 — Session summary (Decoratus sign-in, old studio removed, tab icon, database in progress)

Branch `propertyos/customer-mode` at the commit that carries this entry. Decoratus site is repo `Decoratusltd/decoratus-web` on `main`.

Done today
- Customer-facing hostname: studio is served at `studio.decoratus.co.uk` (Amplify custom domain, certificate issued). Both repos read the studio origin from `PROPERTYOS_STUDIO_ORIGIN`, defaulting to that address.
- Open registration for testing: `app/api/studio/customer-launch/route.ts` in decoratus-web no longer restricts the hand-off to one allow-listed email; any verified Decoratus account gets a ticket (decoratus-web `1bc3f69`).
- Old Decoratus "Review" prototype studio deleted from decoratus-web (`533ce7e`); signing in shows an "Opening your design studio" panel with a visible message if the hand-off fails.
- Root cause of the sign-in loop found and fixed (decoratus-web `d7c26d0`): the launch code read a session value that nothing ever set, so it always stopped with "no session captured". The value is now captured from the sign-in client's own request through the `global.fetch` option. Confirmed working by the owner after the production deployment.
- Studio tab icon: Pascal `favicon.ico` replaced by the Decoratus emblem (`app/icon.png`, `app/apple-icon.png`); `proxy.ts` matcher and `proxy.test.ts` exempt the icon paths from the sign-in gate.
- GitHub checks added (`.github/workflows/propertyos-check.yml`): type check, gate tests, SQLite and Postgres storage tests against a Postgres 16 service. Final run green. Dependencies install on GitHub, so the sandbox install blocker no longer matters.
- Postgres room store written and tested (see the previous entry); dormant until `PROPERTYOS_DATABASE_URL` is set.

Production state
- decoratus-web production deployed from `main` by hand in the Amplify console (automatic publish on push is off for production environments).
- propertyos-studio production deploys from `propertyos/customer-mode` by hand. Latest commit on that branch is not necessarily deployed; check the Amplify deployment list.

In progress
- AWS RDS PostgreSQL instance `propertyos-studio` (London, db.t4g.micro, single instance, public access with password and SSL) is being created by the owner in the AWS console. Not yet confirmed Available.

Outstanding
- Finish the database, restrict its security group, set `PROPERTYOS_DATABASE_URL` on the studio app by hand in Amplify (never in source or chat), publish the studio, then sign in and confirm a room survives a redeploy.
- Rooms stay in temporary storage until then; no per-customer room limits yet; isolation between customers is enforced in code by `workspace_id` (no Row Level Security yet).
- Social-login still goes through the `decoratus-web.backend.amplify.app` address.
- Rotate the temporary studio admin password before real customers; unused `PROPERTYOS_TEST_CUSTOMER_EMAIL` setting can be removed.
- Later: staff catalogue upload page, high-resolution rendering, faster and simpler room editor, move this public log to the private docs repo.

## 2026-12-18 (evening) — Permanent room storage live

Branch `propertyos/customer-mode`. Production environment of `propertyos-studio` deployed by hand from it.

Done
- AWS: RDS PostgreSQL 18.3 instance `propertyos-studio` (eu-west-2, db.t4g.micro, 20 GiB gp2, single instance, public access, own security group `propertyos-studio-db` with port 5432 open to the internet, password and TLS required, no initial database name so the default `postgres` database is used). Created by the owner in the console. No credentials recorded here.
- The owner added the connection string as `PROPERTYOS_DATABASE_URL` in the studio's Amplify environment (sslmode=no-verify; never in source or chat). The studio created its tables (`scenes`, `scene_revisions`, `scene_events`) on first use.
- AWS MCP connector linked to this session (read logs and metrics, edit the security group). Used to read the studio's access and runtime logs (`/aws/amplifygen3/propertyos-studio/production/*`) and the database's CloudWatch metrics and error log.
- Fix: `/customer` without `?property=` now redirects to the customer's most recently edited property (the studio did not remember which property to open after sign-in). Branch `claude/open-latest-property`, merged into `propertyos/customer-mode` at 85f8868.

Verified
- Autosave PUT requests to `/api/scenes/<id>` returned 200 (18:34-18:36 UTC) and were written to the database (connection and network activity on the instance, no errors in the Postgres log).
- A room edited at about 18:34 UTC was still present after the studio restarted at 19:02 UTC and after sign-out and sign-in. The old temporary storage would not have survived that, so rooms are stored in the database. Owner confirmed the table he placed in room `d924023e0ca0` is shown.

Open issue
- The owner reports an item added at about 19:10 UTC disappeared on refresh. The studio logs after 18:41 UTC show static files only (no page or save requests), so it is not yet known whether this was log delay, a save the browser did not send, or a save error shown in the editor. Needs a screenshot of the editor right after an edit (save status text, address bar) and the matching log minute.

Outstanding
- Restrict the database firewall (currently open to the internet), use a verified TLS certificate instead of `sslmode=no-verify`, store the secret with Amplify's secret option, and consider Row Level Security (isolation is by `workspace_id` in code).
- Per-customer room limits, backups and retention review, and moving this log to the private docs repo.
- Rotate the temporary studio admin password; remove the unused `PROPERTYOS_TEST_CUSTOMER_EMAIL` setting; social-login still uses the `decoratus-web.backend.amplify.app` address.
- Later: staff catalogue upload page, high-resolution rendering, faster and simpler room editor.

## 2026-12-18 (late evening) — Disappearing item resolved

- The owner confirmed on retest that items are no longer lost on refresh and everything saves correctly. The earlier report (item added about 19:10 UTC) was not reproduced; cause not established (likely a test made before the latest deployment finished or an edit refreshed before autosave ran). Removed from the open issues above.
- Next from the owner's priority list: high-resolution curtain attachment, staff upload page, faster and simpler editor.

## 2026-12-18 (night) — Curtain: high-resolution reveal over the live view

- Branch `claude/curtain`, fast-forwarded into `propertyos/customer-mode`.
- Owner's "curtain" request (clarified): a draggable overlay comparing the live editor view with a high-resolution picture of the same view. (Not the FSR upscaler; `@pmndrs/upscaler` was researched and deferred: WebGPU-only, needs scene colour, depth and velocity, and Pascal's custom pipeline makes a blind integration risky. Safer first step noted: adaptive resolution.)
- New `apps/editor/components/curtain.tsx`, mounted in the customer room page toolbar (`scene-loader.tsx`, rooms only). The button requests an ephemeral viewport capture with `supersample: 2` through the existing `camera-controls:generate-thumbnail` / `snapshot:captured` events (nothing is stored), shows it over the 3D canvas clipped by a draggable, keyboard-accessible handle, and offers Download, Retake and Close.
- Checks: GitHub run on the branch (type check, gate tests, storage tests) green. Not yet looked at in a real browser: the owner is to try it on a room. Known limits: the picture is a snapshot, so moving the camera afterwards means pressing Retake; "high resolution" here is the same pipeline at 2x pixel density, not path tracing.
- Next: visual check of the Curtain in a browser, adaptive resolution, then the upscaler behind a test switch, and true photographic rendering as a later stage.

## 2026-12-18 — Room camera: zoom and orbit instead of standing inside

- Branch `claude/room-camera`, from `propertyos/customer-mode` at 6610e9f.
- Why: the customer camera stood fixed inside the room (wheel disabled, no zoom out), which felt jumpy and could not show the whole room.
- Changes: `customer-camera.tsx` now orbits the room centre (left-drag turn, wheel/pinch zoom, right-drag pan limited to the room, eased motion, never under the floor), starts on a whole-room dollhouse view, and walls use Pascal's cutaway so the view is clear from outside. `property-rooms.ts` `cameraBox`/`containEye` replaced by `orbitView`; test updated. Professional editor camera untouched.
- Checks: GitHub `propertyos-check` green at 9cf589c (type check, tests). Not yet seen in a browser.
- Next: customer to try zoom/orbit feel; tune speeds and start angle from feedback.

## 2026-12-18 — Wall-by-wall views

- Branch `claude/wall-views`, from `claude/room-camera` (fd0f02c, live on `propertyos/customer-mode`).
- Added: a button strip (Whole room, Wall 1-4) in the customer toolbar. A wall button glides the camera square-on to that wall from inside the room with the whole wall in frame (`wallView` in `property-rooms.ts`); Whole room glides back to the orbit view. Buttons talk to the camera through a window event, since the 3D canvas is a separate React tree. Walls use Pascal's cutaway, so the near wall hides itself.
- Not built: a true unfolding-walls animation.
- Checks: GitHub propertyos-check green at 144667f (type check, tests). Not yet seen in a browser.

## 2026-12-18 — Floor and ceiling views

- Branch `claude/floor-ceiling`, from `propertyos/customer-mode` at 258f663.
- Added Floor (straight down on the floor) and Ceiling (up at the ceiling from near the floor, with a temporary wide lens restored on any other view) buttons beside the wall buttons; `surfaceView` in `property-rooms.ts`, test added. Ceiling view lifts the upward tilt limit; Whole room restores it.
- Known: dragging while in Ceiling view can tilt low; Whole room resets. Not yet seen in a browser.
- Checks: GitHub propertyos-check green at ba5970a (type check, tests).

## 2026-12-18 — Curtain: cleaner, sharper picture

- Branch `claude/curtain-quality-2`, from `propertyos/customer-mode` at edb0281.
- Change: the Curtain capture turns off ink outlines (`edges: 'off'`, the drawn-line look) and renders at 3x instead of 2x (capped by Pascal's pixel limits). The capture already used Pascal's lighting pipeline (soft corner shadows, bounced light, sun and sky); this removes the sketch look and adds detail.
- Not done: true photorealism (path tracing or AI image enhancement). Needs a decision on spend and a model key. Not yet seen in a browser.
- Checks: recorded below once GitHub is green.

## 2026-12-18 — Curtain: live path-traced photo view

- Branch `claude/photo-curtain`, from `claude/curtain-quality-2` (edb0281 plus the no-outline, 3x capture tweak).
- Added `three-gpu-pathtracer` 0.0.29 (WebGPU compute path tracer) and `three-mesh-bvh` 0.10.1, nested under the studio app. 0.0.30/0.0.31 call `THREE.GPUTimer`, which does not exist in three 0.187 and breaks the Turbopack build; 0.0.29 is the newest that bundles. The lockfile entries were generated by bun in a scratch copy (sandbox cannot fetch the GitHub plugin tarballs) and spliced in; CI `--frozen-lockfile` accepts them.
- How it works: `LiveViewBridge` (inside the canvas) shares the live camera; `lib/photo-render.ts` makes its own `WebGPURenderer` on a separate canvas, copies the room's visible meshes (walls, floor, items, doors, windows; ceiling left out so the sky lights the room) from `sceneRegistry` into a plain scene, lights it with the studio HDRI plus a sun, and path traces progressively (6 bounces, up to 256 passes). It follows the live camera and re-reads which walls are cut away once the camera stops. Unsupported surfaces fall back to plain colour. The Curtain's right side shows the photo canvas once 2 passes exist, otherwise the high-resolution picture. A "Photo view: on/off" button switches it. Devices without WebGPU, or any error, keep the high-resolution picture.
- CI: added an informational `build` job (turbo build of the studio) to `propertyos-check.yml`.
- Checks: `check` job green (type check, sign-in gate tests, storage tests); `build` job green (production build compiled).
- NOT verified: how it looks. No GPU in the sandbox or CI. Unknowns: whether Pascal's node materials and compressed finish textures trace correctly, brightness, speed on the customer's device, and the 512 px finish textures limit realism.
- Next: customer to try the Photo view and report the picture; then tune lighting/bounces, convert unsupported materials, and replace 512 px finish images with 2K-4K sets via the staff upload page.

## 2026-12-18 — Photo view: first live test and faster settling

- Branch `claude/photo-faster`, from `claude/photo-curtain` (b32a5f6, live).
- First real test by the customer on a furnished room (door, window, armchair, table, lamp): the path-traced right side lines up with the live camera and shows real sun shadows. Convergence was too slow: very grainy at the start, still speckled at 1 minute, clean at about 2 minutes. Not yet photoreal: dark navy default floor, flat grey walls, plain 512 px finishes, no window light in the traced scene.
- Changes: the sky image is pre-blurred (`BlurredEnvMapGenerator`, 0.35) so it settles in fewer passes; `frameBudget` 250000 to 600000 (more work per frame; the tracer drops to a low-res preview while the camera moves); the pass counter moved to the bottom-left (it was hidden behind the Ground floor panel).
- Checks: `check` and `build` jobs green on this branch.
- Open: OIDN denoiser needs `rt_hdr_alb_nrm.tza` from RenderKit/oidn-weights; it is a Git LFS file the sandbox cannot download (clone gives a 132-byte pointer). Plan: have a GitHub Actions step fetch it and commit it under `apps/editor/public`. FSR upscaler (`@pmndrs/upscaler`) is the other speed-up. Window/area light, ceiling, and Decoratus 2K-4K finish sets are the realism work.

## 2026-12-18 — Photo view: denoiser

- Branch `claude/photo-denoise`, from `claude/photo-faster` (4523b99, live).
- Customer test, corrected reading of the screenshots: the clear picture was the static high-resolution capture shown before the path tracer begins; the path-traced side was very grainy at the start, still grainy at 1 minute and 2 minutes, and still speckled at 6 minutes. So the raw path tracer is slower to settle than expected on the customer's GPU and, undenoised, looks worse than the high-resolution capture.
- Added `oidn-webgpu` 0.7.1 (MIT) and the model `rt_hdr_alb_nrm_small.tza` (Apache-2.0, from the `oidn-weights` npm package, since the RenderKit repo's Git LFS files cannot be fetched in the sandbox) under `apps/editor/public/oidn/` with its licence. The tracer now draws 32 passes, then the denoiser cleans the picture (it only runs once drawing stops, so `maxSamples` was cut from 256 to 32). Status text shows pass N of 32, then "Cleaning up the picture…", then done. If the denoiser fails to attach, the raw picture is kept.
- `proxy.ts` matcher excludes `/oidn/` like the other public folders (the proxy drift test requires it).
- Lockfile entries for `oidn-webgpu` and `@petamoriken/float16` were generated by bun in a scratch copy and spliced in.
- Checks: `check` and `build` green. NOT verified: speed or look on a real GPU.

## 2026-12-19 — Real textured furniture and a renderer test

- Branch `claude/real-furniture`, from `propertyos/customer-mode` (731be32, live).
- Customer verdict on the Photo view with the denoiser: "still not good". Diagnosis: the browser path tracer runs on the customer's own GPU, and the room itself is plain (Pascal's bundled furniture is untextured flat colour and its finishes are 512 px images), so even a clean renderer draws a plain scene.
- Proof of look (scratch only, nothing in the repo): the same room rendered with Blender Cycles on the sandbox CPU, once with Pascal's furniture and once with two Poly Haven pieces. Cycles lighting is clearly better than the browser tracer (about 1 min at 24 passes). The two textured pieces lifted the picture far more than any renderer change.
- Added two CC0 pieces from Poly Haven under `apps/editor/public/items/`: `mid-century-lounge-chair` (Kuutti Siitonen) and `chinese-tea-table` (Kirill Sannikov). Converted from the 4K Blender downloads: textures to 2K, geometry Draco-compressed (about 1.9 MB and 1.4 MB). Each folder has a README with source and licence, plus a Cycles-rendered thumbnail.
- `lib/studio-items.ts` holds the two item definitions; `EditorItemsPanel` shows them after the built-in catalogue (`items` prop on `ItemsPanel`, no change to the Pascal packages).
- `ASSETS.md`: rows for the two items (CC0) and, fixing a gap from the denoiser change, a row for `public/oidn` (Apache-2.0). Note: Pascal's other bundled items still have no recorded licence, which is a reason to move the catalogue to licensed pieces.
- Checks: `bun test lib/studio-items.test.ts lib/bundled-assets-policy.test.ts` 13 pass, 0 fail (run in `apps/editor`). Type check cannot run in the sandbox (workspace packages do not resolve); relying on the CI `check` job.
- NOT verified: how the pieces look in the live editor (orientation, scale, shading, load time). Front is assumed to face +Z like Pascal's other items.
- Decision recorded: always-on cloud rendering was costed in outline only (roughly $0.35-0.81 per GPU hour; nothing created in AWS). Direction for now: keep the live view, make pieces and finishes realistic, offer a later "Make photo" button. Supplier shortlist (Armourcoat, Omexco, Noël & Marquet and others) found but not yet checked for permission to show their products.
- Next: customer checks the two pieces in the editor; then supplier permission and real finish sets via the staff upload page; then lighting upgrade in the live view.

## 2026-12-19 — Customer sign-off on realistic editor pieces

- Branch `claude/real-furniture-log`, from `propertyos/customer-mode` (ede2b45, live).
- Customer deployed ede2b45 and reports the vision is achieved: textured, realistic pieces in the live editor (Mid Century Lounge Chair, Chinese Tea Table). Reported by the customer; no screenshot reviewed by Claude in this session.
- Conclusion for the render question: realism comes mainly from the assets (real textured models, high-resolution finishes), then from lighting. The browser path-traced Photo view stays as an optional extra; no AWS resource was created and no GPU spend was approved.
- Open items:
  - Supplier shortlist (Armourcoat, Omexco, Noël & Marquet and others): get written permission to show their products, then fetch real finish and model sets. Armourcoat texture ZIPs and Omexco 3D files are free to download; formats, resolutions and usage terms still unconfirmed.
  - Staff upload page (2K-4K PBR finish sets: colour, roughness, normal; GLB models), not started.
  - Optional later: lighting upgrade in the live view; "Make photo" button using Blender Cycles on a capped cloud GPU (cost to be approved first; roughly $0.35-0.81 per GPU hour quoted by providers, not yet costed for AWS London). AWS Activate startup credits could offset it.
  - Pascal's other bundled items have no recorded licence; replace over time.
  - Hardening: tighten the RDS firewall (currently open), verified TLS, DB URL as an Amplify secret, rotate the temporary studio admin password.
- Checks: documentation-only change; CI to run on push.

## 2026-12-19 — Correction: the new pieces loaded as red boxes

- Branch `claude/own-assets`, from `propertyos/customer-mode` (46b32d2, live).
- Correction to the sign-off entry above: when the customer deployed ede2b45 both new pieces appeared as red wireframe boxes (Pascal's "model failed to load" placeholder), so the vision was NOT yet achieved. What the customer meant was that the 3D studio itself is configured and working.
- Probable cause (not yet confirmed in a browser): `resolveCdnUrl` turns `/items/<slug>/model.glb` into `https://editor.pascal.app/items/<slug>/model.glb` when `NEXT_PUBLIC_ASSETS_CDN_URL` is unset, and Pascal's CDN does not have the studio's own files. Built-in catalogue items use absolute Supabase URLs and the demos' items exist on Pascal's CDN, which is why only the new pieces failed.
- Change: `apps/editor/lib/bootstrap.ts` now defaults `assetsBaseUrl` to the site's own origin in the browser (still overridden by `NEXT_PUBLIC_ASSETS_CDN_URL`). Relative asset paths (items, materials, HDRIs) then load from the studio's own `public/` folder. Side effect to watch: materials and HDRIs now also load from our host instead of Pascal's CDN; the files exist in `public/` and the sign-in gate already excludes those folders.
- Risk: on the server render the base is still Pascal's CDN, so a server-rendered `<img>` for the new items' thumbnails could mismatch on first paint.
- Checks: recorded below once GitHub is green.

## 2026-12-19 — Path tracer removed from the Curtain (parked)

- Branch `claude/remove-tracer`, from `propertyos/customer-mode` (d03e4b3, live).
- Decision (customer): drop the in-browser path-traced Photo view for now. Reasons: it runs on the customer's own GPU and converged too slowly even with the denoiser ("still not good"); the realism gap came mainly from the assets (untextured furniture, 512 px finishes), which better models fix in both the editor and the Curtain.
- Removed: `lib/photo-render.ts`, `lib/live-view.ts`, `LiveViewBridge`, the Photo view controls in `curtain.tsx`, the `three-gpu-pathtracer`, `three-mesh-bvh` and `oidn-webgpu` dependencies (lockfile restored to its state before they were added), `public/oidn/` (denoiser weights), the `oidn` entry in the sign-in gate matcher, and its row in `ASSETS.md`.
- Kept: the Curtain itself (draggable reveal over a high-resolution capture, outlines off, 3x detail) and the live orbit camera with wall, floor and ceiling views.
- To bring it back: the work is in git history (commits 265df59, df311bd, 5d6cda2, a8d8291, 5320a42 on `claude/photo-curtain`, `claude/photo-faster`, `claude/photo-denoise`). Pin `three-gpu-pathtracer` to 0.0.29 (0.0.30 and later need a newer three). Revisit only after real finish and model sets are in the catalogue, or replace with a server-rendered "Make photo" button (Blender on a capped cloud GPU, cost approved first).
- Checks: recorded below once GitHub is green.

## 2026-12-19 — Research: fast, low-cost photoreal rendering (nothing built)

- Branch `claude/log-render-research`, from `propertyos/customer-mode` (7810527, live). Documentation only; no code, no AWS resources, no spend, no accounts.
- Question (customer): get Cycles-level realism in the Curtain as fast as cloud Cycles on a GPU, with less consumption.
- Findings, from published guides and provider pages (not measured by us on a GPU; prices are US-region provider quotes, not AWS London):
  - No technology is both faster than Cycles-on-GPU and production-ready for editable designs. Cost is dominated by keeping a GPU running, not by the render itself.
  - Cycles on a pay-per-second GPU (L4 or RTX 4090 class, about $0.69-0.80 per hour): a 10 s picture is about $0.002 and a 60 s picture about $0.013, plus CPU/memory charges. Scale-to-zero means no cost while idle; container cold start about 1-5 s plus scene load. Render farms quote about $0.04-0.28 per 1080p frame, including their margin.
  - Ways to cut consumption: 64-128 samples with OIDN/OptiX denoising (farm guidance: about 4x cheaper than 200 samples), 1080p not 4K (4K is about 4x), cache by design hash, per-customer daily cap, EEVEE for quick previews and Cycles only for the final picture.
  - EEVEE: 5-60 s per 1080p frame on a workstation, but weaker than Cycles for interiors (bounce light, glass, off-screen reflections).
  - Neural single-step renderers (for example RenderFlow, 0.19 s at 512x512 on an RTX 4090): research stage, weights/licence unconfirmed, quality below path tracing. Few-step diffusion redraws (SDXL Turbo, FLUX): fast but can change the product, so unsuitable for catalogue items. Gaussian splatting: suits captured real rooms, not editable designs. Real-time path tracing (NVIDIA RTXPT, ThreeRT): needs ray-tracing hardware or Apple silicon on the customer's side; ThreeRT's fast path is Mac/iOS apps only.
  - Baked-lighting and two-stills sliders suit a fixed showcase room, not customer edits. Possible use: a pre-rendered showroom slider on decoratus.co.uk.
  - Light Tracer Web SDK ($49.99 and $199.99 per month plans, client-side, free watermarked trial) and CL3VER (quote only) are unevaluated.
- Own test (scratch only, not in the repo): Blender Cycles on the sandbox CPU, 2 cores, 720p, 24 samples with OIDN: about 1 minute; 64 samples about 2.5 minutes. Lighting quality clearly beats the browser tracer; furniture textures mattered more than the renderer.
- Funding: AWS Activate credits ($25,000 and up) may offset GPU cost; NVIDIA Inception needs AI central to the product and probably does not fit. Both need an account in the customer's name.
- Decision: customer asked for nothing to be built yet. Recommended direction, pending approval: a server-side "Make photo" using Cycles on a pay-per-second GPU, scale to zero, with sample cap, per-customer daily limit and a monthly spend cap. Needs customer approval of cost and account steps first; secrets go in Amplify, never in chat or source.
- Open: exact AWS or alternative-provider cost, whether Pascal's GLB export keeps finishes for the render service, which provider (AWS Batch/ECS GPU vs a pay-per-second GPU service), supplier permissions (Armourcoat, Omexco, Noël & Marquet) before real finishes go live.
- Checks: not applicable (documentation only).

## 2026-12-19 — Paint finishes with sheen and plaster relief

- Branch `claude/realistic-editor`, from `propertyos/customer-mode` (a8ad82b, live).
- Finding: Pascal already has 46 flat paint colours (matt, roughness 0.9, white clamped to about 0.83 albedo for realistic bounce) and a paint mode; painting a wall works today. It also has an automatic quality tier (`renderQuality`, auto-detected per device: low, medium, high) and a daylight look (sun, sky, bloom, grade). These live in the viewer store and are persisted per browser, so the customer's actual tier is unknown from the sandbox.
- Added `lib/studio-paints.ts`: 12 paints (Chalk, Warm Stone, Soft Grey, Sage, Deep Navy, Charcoal; each in Matt and Silk). Colour tint over the bundled `plaster_painted` normal and AO maps (faint relief), roughness 0.93 matt and 0.42 silk. Registered with `registerLibraryMaterials` in `scene-loader.tsx`, so they appear in the paint panel's Colors group; no change to the Pascal packages. The colours are a generic starter set, not the Decoratus palette.
- Checks: `bun test lib/studio-paints.test.ts lib/studio-items.test.ts` 6 pass, 0 fail (in `apps/editor`); type check and build via CI.
- NOT verified: how the paints look in the live view (relief strength, sheen), and whether Silk and Matt are distinguishable in the paint panel swatches (they share a preview colour).
- NOT done: (a) 2K finish images: the sandbox cannot download them; bundled finishes are 512 px KTX2 (about 1024 px WebP for some woods); real sources are ambientCG and Poly Haven (both CC0) or supplier files. (b) Live-view quality settings were not changed blind. To check: viewer toolbar Quality menu (Auto/Low/Medium/High) and time of day/weather; High enables full ambient occlusion and bloom.
- Next: customer screenshot of a painted wall and the Quality menu; then the real Decoratus palette and finish sets via the upload page or supplier files.

## 2026-12-19 — Brighter interiors (indoor exposure)

- Branch `claude/realistic-editor`, from `propertyos/customer-mode` (e421d80, live).
- Customer screenshots (Wall 1 view, weather Clear, 11:55): interior near black, windows blown out. Cause in `daylight-atmosphere.tsx`: with the camera inside an enclosed room the metered exposure is clamped to `INTERIOR_EV`; a dark room (dark floor and walls, light only through windows) hits that clamp, so it cannot open up further.
- Change: `INTERIOR_EV` 2.4 to 4 (maximum indoor boost, in stops) and `INTERIOR_BIAS_EV` 0.35 to 0.8. Outdoor metering and the other constants are unchanged. Window panes and lamp shades are compensated by the existing `glowComp`, which tracks the exposure.
- Existing viewer tests do not pin these values (`elevation-target.test.tsx` checks only that exposure differs between inside and outside, by more than one stop).
- NOT verified: how much brighter the interior looks in a real browser, whether windows now clip too hard, or whether the camera counts as inside in every wall view. Tune the two constants from a screenshot. Levers that need no code: weather Overcast, lighter floor and wall finishes, desk lamp on, more windows or a skylight.
- Checks: commit 5ad47a3 on `propertyos/customer-mode`; GitHub `check` success, `build` success.

## 2026-12-19 — Photorealism parked

- Customer decision: photorealism and the Curtain's resolution are parked; to be revisited later. Nothing in progress, no AWS resources or spend, no accounts created.
- Direction agreed in discussion, for when it resumes (none of it built or tested):
  - No cloud render service for now. The Curtain stays a high-resolution snapshot of the live view; it does not need to be Cycles-level, and AI redraw is ruled out because it can change the product.
  - Bake the light once per room shape (Cycles, low samples, denoised): walls, floor and ceiling only, no furniture, no colour bounce and no reflections. Bake as neutral grey light-and-shade and multiply by the chosen paint in the viewer, so repainting needs no rebake. Furniture keeps Pascal's live shadows. Rebake only when walls, windows or doors move. Unverified: whether Pascal's viewer can take a second lighting map on walls and floors (may need a custom material), and how good its live shadows are.
  - Inputs matter most: real textured models, 2K or higher finish sets, calibrated sheens (roughness in `lib/studio-paints.ts`), a lighter default palette.
  - Cheapest honest cloud route if a "Make photo" button is ever wanted: Cycles on a pay-per-second or spot GPU (about $0.15-0.58 per hour, roughly 0.1-0.4p per 30 s render), scale to zero, sample cap, per-customer daily limit and monthly spend cap; cost to be approved first. Render farms (for example GarageFarm) are queues priced per OB-hour or GHz-hour, so they suit pre-rendered showroom pictures, not an on-demand button.
- Seen working in the customer's screenshot: the Mid Century Lounge Chair and Chinese Tea Table now load (the red-box fix in d03e4b3 worked).
- Interior brightness: indoor exposure raised in 5ad47a3; amount unverified.

## 2026-12-19 — Customer studio: floating menus and ivory frame (milestone 1 of 4)

- Branch `claude/realistic-editor`, from `propertyos/customer-mode` (3d30b17, live). Customer asked for, in order: (1) floating, auto-collapsing side menus over the editing space with a lighter, brand-themed frame; (2) an "Edit room dimensions" button as the only way to resize a room; (3) a right-hand navigation panel with sliders as the only way to move the view or a selected item, with a mode indicator; (4) items snap to the floor with only valid rotations. Only (1) is done here.
- Design: the opt-in prop `floatingPanels` on `Editor` (v2 layout, desktop only) is set only by the customer route (`Boolean(room)`). The professional editor, mobile layout and every other host are unchanged. In `editor-layout-v2.tsx` the menu and the open tool panel become one dark, translucent block (`FloatingDock`) over the scene. It starts folded to the menu button, opens on a click, and folds again 3 s after the pointer leaves it (waits while a menu or dialog is open or a field in the dock is focused). The page around the scene is a frame marked `data-floating-frame`, themed in `apps/editor/app/globals.css` with the Decoratus ivory (`#f5f1e8`), charcoal text (`#20211f`) and bronze accent (`#b69a65`); these colours were read from the Decoratus website's code, not an official brand guide. The scene area and the dock keep the dark theme. The scene sits in the frame with 16 px rounded corners.
- Logic in `packages/editor/src/lib/dock-auto-collapse.ts` (injectable timers). Tests: `bun test packages/editor/src/lib/dock-auto-collapse.test.ts` 5 pass, 0 fail; with `apps/editor/proxy.test.ts` and `lib/studio-items.test.ts` 22 pass, 0 fail. Biome check clean on the changed files.
- Known limits: the floating layout does not carry a column tab (chat); the sidebar state is stored per browser, so a stale "open" state may show the dock for the first 3 s before it folds. The Pascal viewer's own overlays (sky chip, toolbar) are unchanged.
- NOT verified: how any of it looks or behaves in a real browser (the sandbox cannot run the app); in particular dock height, translucency over the scene, the light top strip's contrast, and whether any Pascal panel assumes the dark theme everywhere.
- Also seen in a customer screenshot: a red "Live scene connection closed" message from the live-update stream (`EventSource` on `/api/scenes/[id]/events` in `scene-loader.tsx`); cause not investigated.
- Checks: commit a709836 on `propertyos/customer-mode`; GitHub `check` success (type check, proxy tests, storage tests), `build` success.

## 2026-12-19 — Customer studio: Edit room dimensions and locked walls (milestone 2 of 4)

- Branch `claude/realistic-editor`, from `propertyos/customer-mode` (90445df, live). Requirement: the form is the only way a room's size changes; dragging, drawing or deleting walls does nothing.
- Lock (`packages/core/src/store/node-write-lock.ts`): an opt-in rule in the scene store, off by default (`setNodeWriteLock(null)`). When set, the four write entry points (create, update, apply-changes, delete in `node-actions.ts`) drop locked fields from updates, refuse creates and deletes the rule disallows, and drop an update left empty. Writes carrying the reconciler capability (`DERIVED_WRITER_TOKEN`) pass, so floor, ceiling and room zone still follow the walls. `runWithoutNodeWriteLock` lifts it for one write and restores it even if the write throws. Exported from `@pascal-app/core`. Every drag handle, tool and key path is held at once because the lock sits at the store, not at each handle.
- Studio (`apps/editor/lib/room-lock.ts`, installed in `scene-loader.tsx` only when the page is a customer room): wall `start/end/curveOffset/height` and level `height` locked; walls cannot be created or deleted. Everything else (paint, doors, windows, furniture) is free.
- Form (`components/room-dimensions.tsx`, button "Edit room dimensions" next to the wall tabs): length, width and ceiling height in metres (1-50, 1-50, 2-6), validated with plain messages. Applies as one undo step. Room size is read from the scene (site `metadata.propertyRoom`), so camera views follow a resize or undo, and the view reframes to the whole room after Apply.
- Planner (`lib/room-resize.ts`): moves the four walls to the new inside size (each keeps its drawn direction), sets wall and storey height (plane = height + the original floor build-up), clamps doors and windows along their wall, pulls floor furniture back inside only if it would be outside, leaves wall, ceiling and stacked items alone, refuses a room that is not a plain rectangle.
- Customer Build panel: the Rooms drawing tools (Rectangle, Polygon, Walls) are hidden (`hideRoomDrawing`).
- Tests: `bun test src/store` in `packages/core` 1435 pass, 0 fail (5 new for the lock); `apps/editor` `lib/room-resize.test.ts`, `lib/room-lock.test.ts`, `proxy.test.ts` 26 pass, 0 fail; `dock-auto-collapse` 5 pass. Biome clean on the new and changed files (an accidental whole-folder `--write` reformatted unrelated files; those were reverted).
- Known limits: wall handles and arrows may still be drawn but do nothing (hiding them is a later tweak). Any future customer-mode feature that must change walls has to go through `runWithoutNodeWriteLock`. Items on a shortened wall: doors/windows are clamped but not checked against each other for overlap. Old scenes load unchanged (the lock only filters writes).
- NOT verified: the form and button in a real browser, undo of a resize in the browser, how the reconciler re-derives floor/ceiling after a resize in the live app (only covered by core's existing reconcile tests), whether any Pascal tool tries to write a locked field and shows an error.
- Follow-up: the first push (f7497f5) failed CI `check` on a type error in `lib/room-resize.ts` (a tuple indexed as possibly undefined); fixed by typing the wall corners. Result of the fixed commit recorded below once CI finishes.
- Checks: commit 9a878c0 on `propertyos/customer-mode`; GitHub `PropertyOS checks` success (type check, proxy tests, storage tests, build).

## 2026-12-19 — Customer studio: navigation panel and slider-only movement (milestone 3 of 4, floor items)

- Branch `claude/realistic-editor`, from `propertyos/customer-mode` (386b6f7).
- View: `CustomerCamera` no longer listens to mouse, wheel or touch (every `CameraControls` action is `NONE`). It publishes its state (rotate, tilt, distance, left/right shift along the screen, look-at height) to a small store (`lib/customer-nav.ts`) and takes commands from the panel on a window event. The Whole room / Wall / Floor / Ceiling buttons still work and the panel follows them.
- Panel (`components/nav-panel.tsx`, mounted through the `viewerBanner` slot, customer rooms only): right-hand floating panel, slightly transparent black. View mode sliders: Left/right, Up/down, Rotate, Tilt, Zoom (right = closer). A pill at the top centre says "Moving: View" or "Moving: <item name>". With an item selected the sliders become that item's: Left/right, Forward/back, Spin (whole degrees). Sliders stop where the item's footprint (turned by its spin) meets the wall, and turning an item beside a wall pushes it back in.
- Items: catalogue floor items (`components/catalog-placer.tsx`) now appear in the middle of the room, selected, in one undo step, instead of following the pointer. Their `position` and `rotation` are locked by the store write lock (`lib/room-lock.ts`), so dragging, the move tool and the rotate key do nothing; the sliders write through `runWithoutNodeWriteLock`. Floor height is not stored: the viewer's floor-elevation system lifts floor items onto the slab, so a floor item stays on the floor at any x, z.
- NOT done in this step (milestone 4): wall and ceiling items (`asset.attachTo`) keep Pascal's own click placement and dragging, with no sliders yet. Doors and windows are unchanged. Undo records one step per slider change, not one per drag.
- Tests: `apps/editor/lib/customer-nav.test.ts` 7 pass (limits, turning near a wall, labels, view store), `lib/room-lock.test.ts` 4 pass. The other 13 failing tests in `apps/editor/lib` fail identically without these changes (workspace packages do not resolve in this sandbox); CI runs them.
- NOT verified in a browser: that the camera ignores the mouse, that the sliders drive it smoothly, that the panel sits well beside the floating menus, that the placer fires from the catalogue click, and the moving indicator.
- Checks: commit ccd8d8c on `propertyos/customer-mode`; GitHub `PropertyOS checks` success (type check, proxy tests, storage tests, build).
- Milestone 4 status: floor items already snap to the floor (never stored off it) and allow only left/right, forward/back and spin. Remaining: wall items (slide along the wall plus height, no spin) and ceiling items (hang from the ceiling) still use Pascal's own placement; they need sliders and a lock like floor items. Not started, to be done after the customer has looked at this build.

## 2026-12-19 — Customer studio: level list hidden, room pinned to its level (fix from first screenshot)

- Customer screenshot of the deployed build (room "gladis") showed no walls, a "Basement" row highlighted in a stacked widget under the menu button, and a "Copy exterior walls from the level above?" prompt. Likely cause (from the screenshot, not reproduced): Pascal's floating level list has + buttons; a Basement level was added and became the active level, which is empty, so the room's walls were not on it. The list also overlapped the floating menu button at the top left.
- Fix: new `Editor` prop `levelSelector` (default true) hides the level list; the studio passes `!room`. The write lock now also refuses creating or deleting levels (`FIXED_KINDS` = wall, level). `lib/room-level.ts` `roomLevelId` picks the level that holds the room's walls (nearest the ground), `CustomerMode` selects it whenever the viewer's level differs, and the resize form uses it instead of the first level found.
- Existing rooms: a room that already has an extra Basement keeps it saved (nothing deletes data); it is no longer reachable or shown as the active level.
- Tests: `lib/room-level.test.ts` 3 pass, `lib/room-lock.test.ts`, `room-resize`, `customer-nav` all pass (23 in total). Biome clean.
- NOT verified in a browser: that the walls reappear on "gladis", that the empty Basement is not drawn under the room, what the tan rock-shaped object and the 9.33 m measurement line in the screenshot are (likely items of the empty Basement level or an active measure tool; not investigated), and the remaining Pascal widgets (view-mode strip, bottom tool bar, sky chip).
- Checks: commit 6161125 on `propertyos/customer-mode`; GitHub `PropertyOS checks` success.

## 2026-12-19 — Customer studio: navigation sliders fixed (customer said "the sliders dont do much")

- Causes found by reading the code (not reproduced in a browser): (1) the Tilt slider ran to 174 degrees but the camera is held at 87 degrees outside the ceiling view, so its right half did nothing; (2) the Left/right slider's range was larger than the area the look-at point may move in (the camera boundary is the room), so most of it did nothing; (3) commands eased in over about 0.2 s while the slider thumb followed the camera, so dragging felt sticky.
- Fix: the camera publishes its current maximum tilt and the slider uses it; Left/right runs to the room's half-diagonal; slider commands now apply with no easing so the camera stays under the thumb. Wall/Floor/Ceiling buttons still ease.
- Tests: `lib/customer-nav.test.ts` 7 pass. NOT verified in a browser.
- Checks: commit eb9b2b8 on `propertyos/customer-mode`; GitHub `PropertyOS checks` success.

## 2026-12-19 — Customer studio: Forward/back view slider (customer: "we are missing forward back")

- Added a Forward/back slider to the view sliders: it moves the look-at point along the way the camera faces (level, no height change), alongside Left/right. Maths checked for several rotations: setting it reaches the requested value and leaves Left/right unchanged. Range is the room's half-diagonal, as the camera boundary is the room.
- Tests: `lib/customer-nav.test.ts` 7 pass. NOT verified in a browser.
- Checks: commit 11bf4b6 on `propertyos/customer-mode`; GitHub `PropertyOS checks` success.

## 2026-12-19 — Customer studio: step buttons replace the sliders (customer request)

- The navigation panel now has arrow buttons instead of sliders, with a step chooser: 1, 2, 5 or 10 inches per click (default 5). Turning (Rotate, Tilt, Spin) uses the same number as degrees. Holding a button repeats the step (after 0.38 s, every 0.09 s).
- View: Left/right, Forward/back, Up/down, Rotate, Tilt, Zoom in/out, each clamped to the same limits as before (room-sized reach, tilt maximum, zoom range).
- Floor items: Left/right, Forward/back, Spin. Moves are as the viewer sees them (right is screen-right at any rotation) and still stop at the walls; the item is read fresh at each click. Wall and ceiling items show a message that they are still dragged for now (not yet given buttons).
- Tests: `lib/customer-nav.test.ts` 10 pass (step sizes, inch conversion, screen-relative moves). NOT verified in a browser: button feel, hold-to-repeat rate, icon clarity, or that the panel fits the screen.
- Checks: commit 9f57e9d on `propertyos/customer-mode`; GitHub `PropertyOS checks` success.

## 2026-12-19 — Customer studio: camera limits lifted for now (customer: "its no working ... lift any restrictions from camera movement for now")

- Cause of "not working" not confirmed (no reproduction). Likely part of it: a 5 inch step is 0.127 m, which is barely visible when the camera is about 16 m away.
- Temporary change, to be reinstated or re-decided later: mouse drag (rotate), right-drag (pan), wheel and middle (zoom) and touch work again alongside the buttons; the room-sized boundary is removed; tilt may be 0 to 180 degrees; distance 0.05 to 500 m; the buttons' clamps are 500 m. The view buttons' step is now scaled by camera distance (distance / 5 m, at least 0.25), so a click shifts the picture visibly in a large scene; item steps stay exact inches.
- Tests: `lib/customer-nav.test.ts` 10 pass. NOT verified in a browser. The limits were previously `orbitView` (`apps/editor/lib/property-rooms.ts`) values and a `Box3` boundary in `customer-camera.tsx`.
- Checks: commit 6603917 on `propertyos/customer-mode`; GitHub `PropertyOS checks` success.

## 2026-12-19 — Customer studio: view buttons did nothing (customer: "the view buttons are not working")

- Likely cause, found by reading the engine (not reproduced in a browser): the viewer draws frames on demand (`frame-scheduler.ts`; `frameloop: 'never'` with the island engine waking it). Mouse input and eased camera transitions wake it. The panel's commands moved the camera with no easing from outside any pointer event, and nothing woke the renderer, so no frame ran and the move was never drawn or published. This also explains the earlier "sliders don't do much", since those were eased moves that mostly did not wake it either.
- Fix: after each view command `CustomerCamera` calls the live `invalidate` (through `useThree(s => s.get)`, since the island replaces `invalidate`), which requests a frame; the camera then updates and publishes its state as usual.
- NOT verified in a browser. If the buttons still do nothing, next suspect is `watchEngineCameraControls` in `packages/viewer/src/engine`.

## 2026-12-19 — Customer studio: view and item buttons still did nothing (customer: angle numbers did not change from the arrows or from mouse drags)

- Deployed build (about 15:32) already contained c698cc5, so the renderer wake was not the cause (the engine's `watchEngineCameraControls` already wakes on instant moves, so that `invalidate()` call is redundant but harmless; left in place).
- Evidence: the Rotate/Tilt readouts stayed fixed even when the mouse moved the picture, so the panel was reading and commanding a camera-controls object that is not the live one. Likely cause (not reproduced in a browser): drei's `CameraControls` builds its instance from the camera, so a camera swap makes a new instance, while the panel effect had attached once, with empty dependencies, to the first.
- Fix: `CustomerCamera` keeps the live instance in state through a callback ref, and the publish/command effect re-attaches whenever it changes.
- NOT verified in a browser. If the numbers still do not follow the mouse, the next suspect is that `publish` never runs (check the `update` event and `navViewStore`) or that the panel overlay is not receiving pointer events.

- Checks: commit 4de64f6 on `propertyos/customer-mode`; GitHub `PropertyOS checks` success. (c698cc5 also success.)

## 2026-12-19 — Customer studio: view buttons confirmed working; item buttons still do nothing (customer)

- Customer confirmed the view buttons work after 4de64f6 (the live camera-controls fix). With an item selected the panel says "Moving: <item>" but Spin/Left/Right/Forward/back change nothing and the Spin degrees stay the same, so the write is not reaching the item.
- Checked: Pascal's store accepts the same write under the customer lock (`bun test src/store/node-write-lock.test.ts` in packages/core: lock held, `runWithoutNodeWriteLock` lets it through). Cause in the browser not found by reading code.
- Change: the item buttons now say why a move did not happen on the panel (read-only scene, a thrown error with its message, or the store leaving the item unchanged). Diagnostic and user-facing; next deploy should name the cause.
- NOT verified in a browser.

## 2026-12-19 — Customer studio: navigation panel moved to the bottom (customer: Pascal's item pill covers it; no error shown on the item buttons)

- The error line did not appear when pressing item buttons. Likely reason (not reproduced): Pascal's own item pill opens over the top-right navigation box when an item is selected, so the clicks landed on the pill, not our buttons.
- Change: the navigation panel is now a horizontal bar at the bottom centre (step chooser, then each control as a label over its two buttons), wrapping on narrow screens. Behaviour unchanged. The "Moving: …" pill stays at the top centre.
- NOT verified in a browser: whether the bar collides with another Pascal control at the bottom, its width on a tablet, or whether item buttons now respond.

## 2026-12-19 — Customer studio: item buttons click but nothing moves, and no error showed (customer: the pill can be moved, so it is not the cause)

- Customer: the Pascal pill is movable and the buttons do click; Spin stays the same; no message appeared. So the pill theory was wrong (the bottom bar, 31b57d6, CI success, stays as requested).
- Change: the whole item move is inside one try/catch, missing/read-only/unchanged cases are reported on the panel, and 0.4 s after a successful write the item is re-read: if something rewrote its position or rotation the panel says "The studio moved the item back." Still no cause found by reading; this isolates silent revert from silent failure on the next deploy.
- NOT verified in a browser.

## 2026-12-19 — Customer studio: item buttons undone ("The studio moved the item back")

- The panel's new check (27f85b1) reported "The studio moved the item back", so the write is accepted and then undone, not blocked. Store round trip checked here: a written position/rotation reads back exactly (scratch test, not kept), and the store accepts the write under the lock (`bun test src/store/node-write-lock.test.ts` 5 pass).
- Likely cause, from `packages/editor/src/components/tools/registry/move-registry-node-tool.tsx` (not reproduced in a browser): clicking an item starts Pascal's carry-the-item move (interaction scope `moving`). When that move ends uncommitted its cleanup re-applies the item's original pose, which wipes the button's change.
- Fix: `CustomerMode.sync` (also subscribed to the interaction scope) ends any carry of a floor item (an `item` with no `asset.attachTo`) with `setMovingNode(null)`, so floor items move only through the navigation buttons, as intended. Wall and ceiling items keep Pascal's placement. The pill's own "move" action for a floor item now does nothing.
- NOT verified in a browser. If it still moves back, the panel's check will say so and the next suspect is the autosave echo in `scene-loader.tsx`.

## 2026-12-19 — Customer studio: still "moved the item back" after ending the carry move (77c3432)

- Customer: same message after 77c3432, so the carry-the-item move was not (the only) cause. (77c3432 stays: floor items are not carried by Pascal.)
- Also fixed a flaw in the panel's check: a second click within 0.4 s, or hold-to-repeat, made the first click's check report a false "moved back". The check now applies only to the latest click.
- Change: when an item is rewritten after a click, the panel now shows the first rewrite's context: whether it came from a remote scene apply (autosave echo), the interaction scope kind, and the top five stack frames. Diagnostic text for the next deploy, to be removed once the cause is fixed.
- NOT verified in a browser.

## 2026-12-19 — Customer studio: item buttons undone by the floor binding (cause found)

- Customer's pasted item data showed a `surfaceBinding` (target slab, feature `top`, `u`/`v` equal to the item's x/z). The document resolves a bound item's `position` from that binding (`intent/settlement.ts`, "pose caches are resolved by the document"), so a button that wrote only `position`/`rotation` was undone straight away, which is what the panel reported as "The studio moved the item back". The live deployment at that point was 77c3432 (carry-move fix), which did not address this.
- Reproduced in `packages/core` (new `src/store/bound-floor-item.test.ts`, 3 tests): a position-only write to a bound item reverts to the binding; writing `surfaceBinding` `u`/`v` with `position` keeps it; a spin sticks when written as `rotation` plus `surfaceRotation`.
- Fix: the item buttons now also write `surfaceBinding` `{u: x, v: z}` and `surfaceRotation: spin` when the item is bound. `CUSTOMER_ROOM_LOCK` now holds `surfaceBinding` and `surfaceRotation` of floor items as well, so the mouse cannot move a bound item through the binding. Items placed from the catalogue tile (no binding) are unchanged.
- Tests: `bun test src/store/bound-floor-item.test.ts src/store/node-write-lock.test.ts` in packages/core, 8 pass; `bun test lib/room-lock.test.ts lib/customer-nav.test.ts` in apps/editor, 14 pass. NOT verified in a browser. The panel's moved-back diagnostic text (453e3fc) is kept for this deploy and should be removed once the buttons are confirmed working.

## 2026-12-19 — Customer studio: up first in every up/down pair (customer tweak)

- Customer confirmed the item buttons work after faf1a14. Requested: wherever there is an up/down pair, the up button comes first.
- Change in `components/nav-panel.tsx`: Forward/back (view and item, arrow up first) and Up/down now put the up button first; Tilt already did. Left/right, Rotate, Zoom unchanged. The row's props are renamed `first`/`second` since they no longer mean minus/plus. Each button keeps its own action.
- Tests: none for layout; scoped Biome check clean. NOT verified in a browser.

## 2026-12-19 — Customer studio: version history (customer: "build it in ... keep as default")

- Every save already wrote a numbered copy of the room to `scene_revisions` (Postgres and SQLite), but nothing read them back. Added a way to list and restore them. Nothing is pruned or deleted; no schema change.
- Store: `listRevisions(id, {limit})` (newest first, version/createdAt/authorKind/sizeBytes, no graphs; default 50, max 200) and `loadRevision(id, version)` on `SqliteSceneStore` and `PostgresSceneStore`, `SceneRevisionMeta`/`SceneRevisionListOptions`/`revisionLimit` in `storage/types.ts`, and `canListRevisions`/`listRevisions`/`loadRevision` on the operations facade.
- API (customer-reachable, each room scoped to the signed-in customer's workspace as before): `GET /api/scenes/[id]/revisions`; `POST /api/scenes/[id]/restore` `{version}` loads that version and saves it as a NEW version on top of the current one (history keeps today's too; empty versions refused; version conflict returns 409). `customerPathAllowed` allows exactly those two (GET revisions, POST restore); customer DELETE of a scene is still refused.
- Switch: `PROPERTYOS_VERSION_HISTORY=off` turns off the customer-facing list, restore and button (`lib/version-history.ts`); default is on. Recording of versions is not affected. A per-project switch is not built yet.
- Studio: a "Version history" button next to "Edit room dimensions" opens a dialog listing versions with time, "Current" on the newest, "Restore this" with a confirm step; a restore reloads the page.
- Tests: `bun test src/storage/sqlite-scene-store.test.ts` in packages/mcp 21 pass (new listing/loading test); `bun test lib/version-history.test.ts` in apps/editor 4 pass (switch, restore input, customer gate). The Postgres store tests skip without a database, so the Postgres queries (`listRevisions`, `loadRevision`) are NOT run locally; the routes, dialog and typing are checked only by CI.
- Not covered: retention (history grows with every autosave; old versions are never trimmed, to be decided), the editor reloading cleanly after a restore with unsaved local edits, and any viewing of what a version looks like before restoring it. NOT verified in a browser.


## 2026-12-19 — Customer property page: property names, property dropdown, delete, reset room

- Property page (`app/customer/page.tsx`, `dashboard.tsx`): the title is the property's name and can be edited in place (Save name appears when it changes); a Property dropdown lists the customer's properties with room counts and "+ New property". Unnamed properties are "Property N" by the order their first room was created (`lib/property-admin.ts`). "Set up another property" now opens the create form (`/customer?new=1`); before, it went to `/customer`, which redirected straight back to the latest property so the form could not be reached. The page now lists up to 1000 rooms (was 100), so properties no longer drop off past 100 rooms.
- Names are stored in a new small table `project_names` (workspace_id, project_id, name; name 1–80 characters), created by the existing `CREATE TABLE IF NOT EXISTS` migration on both stores (`listProjectNames`, `setProjectName`, `deleteProjectName`, plus `canNameProjects` and the three methods on the operations facade). Additive only; no existing table or row is touched. The Postgres SQL is NOT run locally (no database here); SQLite is.
- Delete: "Delete room" on each room and "Delete this property" on the page. Both open a box that needs DELETE typed (any case); the button stays disabled until then, and the server refuses a request that does not carry the confirmation (`typedDelete`). Routes: `DELETE /api/customer/rooms/[id]` (property rooms only), `DELETE /api/customer/properties/[projectId]` (deletes every room, thumbnails and share links, then the name). Deleting a room removes its saved versions with it (database cascade). Not reversible. `DELETE /api/scenes/[id]` is still not reachable by customers.
- Reset room: `POST /api/scenes/[id]/reset` saves the room back to bare structure as a NEW version (`lib/room-reset.ts`): every item (with anything inside it) is removed; paint and finishes are cleared on walls (`material*`, `interior/exteriorMaterial*`, `slots`, `legacyFaceMaterials`, `faceRegions`, `finishScripts`), slabs and ceilings (`material`, `materialPreset`, `slots`, `regions`) and zones (`floor.finish/regions/script`, `ceiling.regions`). Walls, doors, windows, dimensions and the room structure are kept. Because it is a new version, Version history can bring the room back. A normal confirm (no typing) is used for reset.
- Customer gate (`customerPathAllowed`) now also allows: PATCH/DELETE `/api/customer/properties/property-<uuid>`, DELETE `/api/customer/rooms/<id>`, POST `/api/scenes/<id>/reset`. Nothing else was opened.
- Tests: `bun test lib/room-reset.test.ts lib/property-admin.test.ts lib/version-history.test.ts` in apps/editor all pass (13 + gate tests); `bun test src/storage/sqlite-scene-store.test.ts` in packages/mcp 22 pass (new project-name test). Type check and build run only in CI.
- Not verified in a browser. Not done: a room's paint reset is judged from the schema field names, not from looking at a real saved room; a customer cannot choose a name when first creating a property (it starts as "Property N").
- CI on 3007273 failed type check (`reset/route.ts`: reset graph typed as a plain object, not a scene graph); fixed by making `resetRoomGraph` return the same type it is given.

## 2026-12-19 — Set up your property form: height per room, property name, add another property

- The form no longer has one ceiling height for the whole property. Each room row has its own "Ceiling height (m)", pre-filled with 2.5. `propertyInput` is now `{ name?, rooms: [{ width, length, height }] }` (top-level `height` removed, no fallback; the form and the API are deployed together). `saveProperty` builds each room with its own height. Rooms saved earlier are unchanged.
- "Property name" box on the form. `name` (1–80 characters, trimmed) is saved after the rooms are created via `setProjectName`; if that write fails the rooms still exist and the property shows as "Property N" (logged).
- "Add another property" button beside "Create property": saves the property, then returns to a blank form (`/customer?new=1&saved=1`) with a "Property saved" line; the property list above the form then shows it.
- Tests: new `lib/property-input.test.ts` (2 pass: per-room height, bad measurements refused, name optional/trimmed/not blank/max 80). `lib/property-scenes.test.ts` updated to the new shape but cannot run locally (workspace packages do not resolve in this sandbox; runs in CI). Not verified in a browser.
- Decided with the customer: floor plan, LiDAR, photo and live-scan uploads are NOT for the Decoratus studio; they belong in the back-of-house tool. Nothing built for them.

## 2026-12-19 - Buttons for pictures, shelves and lights (wall and ceiling items)

Branch `propertyos/customer-mode`.

Changes:
- The right-hand panel now moves an item hung on a wall (Left/right along the wall, Up/down) or on a ceiling (Left/right, Forward/back) in steps of the chosen inches. Wall items stay inside the wall's length and height and keep their wall, side and facing; `wallT` is updated. Ceiling items stay inside the room. Left/right follow what the viewer sees, and switch to the screen's forward direction when the view is side-on to the wall.
- `CUSTOMER_ROOM_LOCK` now locks position, rotation, wall, wallT and side of settled wall/ceiling items, so dragging, the move tool and the rotate key no longer move them. A copy still being placed (`metadata.isTransient`) is left alone so Pascal can finish placing it. `CustomerMode` also ends a carry of a settled wall/ceiling item.
- The red diagnostic text is untouched.

Checks: `bun test lib/customer-nav.test.ts lib/room-lock.test.ts` pass; scoped Biome shows no errors. Not run locally: type check and build (workspace packages do not resolve here; CI runs them). Not tried in a browser.

Outstanding: how placing a NEW wall/ceiling item from the catalogue behaves with the lock has not been seen in a browser; no spin buttons for hung items; wall items on curved or sloped walls untested.

## 2026-12-19 - Curtain buttons readable

Branch `propertyos/customer-mode`. The Curtain, Download and Close buttons took their colours from theme variables that came out dark-on-dark over the picture (Download/Close were nearly invisible). They now use fixed brand colours (cream fill, dark text, hover and disabled states) in `components/curtain.tsx`. Checks: scoped Biome clean; type check and build run in CI. Not seen in a browser.

## 2026-12-19 - Curtain buttons on the wall-button row; room frozen while the curtain is open

Branch `propertyos/customer-mode`. Curtain / Retake / Download / Close now sit in one group at the right-hand edge of the page, level with the wall buttons (`components/curtain.tsx`, found through `data-customer-toolbar` in `scene-loader.tsx`). While the curtain is open: the scene is set read-only (restored on close), a full-frame layer over the picture takes the mouse, the top button row and the navigation panel are `inert` (`CurtainFreeze`, state in `lib/curtain-state.ts`), and keyboard shortcuts are swallowed except on the curtain's own controls; Escape closes it. Checks: scoped Biome clean; type check and build in CI. Not seen in a browser. Outstanding: the side panels (paint, build) are not greyed out, but edits through them are refused because the scene is read-only.

## 2026-12-19 - Studio side of the Cocoon catalogue link (switched off until an address is set)

Branch `propertyos/customer-mode`. The studio can now show items published in Cocoon, following the contract in propertyos-core `STUDIO_CATALOGUE.md` (`GET <origin>/api/catalogue/manifest?brand=decoratus`, paged by `next`).
- `lib/studio-catalogue.ts`: reads every page for the decoratus brand (max 20 pages), keeps only items whose model, thumbnail, floor plan and texture maps are served from Cocoon's own https address; drops the rest. Not a direct database read.
- `app/api/studio-catalogue/route.ts` (GET, customer gate allows GET only): returns `{assets, materials}`; empty unless env `STUDIO_CATALOGUE_ORIGIN` is set to Cocoon's public https address; empty rather than an error if Cocoon is down; cached 5 minutes in memory; no redirects followed.
- `lib/use-published-catalogue.ts` and `scene-loader.tsx`: the item panel adds published pieces after the built-in and studio ones; published materials are registered with `registerLibraryMaterials`. The studio's own pieces never wait for it.
Checks: `bun test lib/studio-catalogue.test.ts lib/version-history.test.ts` 12 pass; scoped Biome clean; type check and build in CI. Not tried against a real Cocoon.
Not done / needs a decision before it shows anything: Cocoon's publishing is still off (it needs `CATALOGUE_PUBLIC_ORIGIN`, the asset bucket CORS for the studio origin, and items marked published after distribution rights are confirmed); then set `STUDIO_CATALOGUE_ORIGIN` on the studio app. Archived items used in saved rooms (`&id=` lookup) are not resolved yet; saved items keep their own model address, but a saved paint from a retired material would not render. Models and textures are fetched by the browser from Cocoon, so check CORS and the signed redirect in a browser.

## 2026-12-19 - Limits (10 rooms per property, 5 properties per login) and spin for wall and ceiling items

Branch `propertyos/customer-mode`.
- Limits: `MAX_ROOMS_PER_PROPERTY = 10` and `MAX_PROPERTIES = 5` in `lib/property-admin.ts`. `propertyInput` allows at most 10 rooms (form field too). `POST /api/customer` counts the login's existing properties and answers 409 with a plain message at 5. The page hides "+ New property" / "Set up another property" at 5, shows a note, and disables Create (and "Add another property" when the next would be the sixth). Rooms can only be added when a property is created, so the room limit holds there. Existing customers already over a limit keep what they have; nothing is deleted.
- Spin: ceiling items turn on the ceiling (kept inside the room). Wall items turn in the plane of the wall (roll, `rotation[2]`) about their middle, and the turned item is kept inside the wall (`placeWallItem` replaces `nudgeWallItem`). Whether the viewer shows the roll correctly on every wall side has not been seen in a browser.
Checks: bun tests for customer-nav, property-input, property-admin, room-lock pass; scoped Biome clean; type check and build in CI.
Also this session: studio side of the Cocoon catalogue link, commit 69d1a61, CI green (see entry above).

At the property limit the notes now read "Delete a property to add a new one." (page, create form and the server's refusal).

## 2026-12-19 - Basket and price labels

Branch `propertyos/customer-mode`.
- `components/basket.tsx`: a pill in the bottom-left corner (item count and total). Clicking it opens a basket overlay listing every item in the room with its price ("Price on request" when it has none) and a total of the priced ones. The bin button on a line deletes that item from the room (`useScene.deleteNode`, selection cleared); the delete is a normal scene change, so it is saved and reachable through version history. Hidden while the curtain is open.
- `ItemPriceLabels`: a price tag floating by each priced item in the 3D view (drei `Html`, mounted in the camera slot inside the canvas); also hidden while the curtain is open.
- `lib/basket.ts` (lines, total, pounds formatting, label positions) with `lib/basket.test.ts` (7 pass); `lib/studio-prices.ts` holds placeholder test prices for the two built-in studio pieces only (lounge chair £899.00, tea table £325.00).
Checks: bun tests pass; scoped Biome clean; type check and build in CI. Not seen in a browser.
Outstanding: real prices. Cocoon's public manifest deliberately omits prices, so Cocoon needs to publish the customer sale price and the studio needs to read it in place of `studio-prices.ts`. Label positions for wall and ceiling items are estimates from the stored position (ceiling labels sit near the top of the room). Pascal's built-in furniture has no price, so it shows "Price on request" in the basket and no tag.

## 2026-12-19 - Basket split into items and services

Branch `propertyos/customer-mode`. The basket overlay now has two sections. Items: what stands or hangs in the room, with a bin to remove each (unchanged). Services: the fitting work the room's finishes call for, one line each for walls, ceiling and floor that carry a paint or finish, charged by area (walls: length x height of the finished walls; ceiling and floor: the room's floor area) at placeholder rates in `lib/studio-prices.ts` (walls £18, ceiling £16, floor £45 per m2). Service lines have no bin: clearing the finish removes the line. The pill and the basket total add both. `serviceLines` in `lib/basket.ts`, tests in `lib/basket.test.ts` (11 pass). Checks: scoped Biome clean; type check and build in CI. Not seen in a browser.
Outstanding: the rates are invented placeholders; real ones belong to the Cocoon catalogue's installation rates. Services are inferred from finishes only; there is no installation charge for items yet. Wall area ignores door and window openings.

## 2026-12-19 - Basket: supply-and-fit wording and a full overlay

Branch `propertyos/customer-mode`. All prices are supply and fit: item lines say "Supply and delivery" (small pieces) or "Supply and fit, old one taken away if needed" (any side of 1 m or more, `LARGE_ITEM_METRES` in `lib/basket.ts`, an assumed threshold), service lines read "Supply and fit wall/ceiling/floor finish", and the basket says "All prices are supply and fit." The corner pill is now only a summary (items, services, total). Clicking it opens a separate full-size overlay (dimmed backdrop, Escape or the close button or a click outside closes it) with two tiers, Items and Services, each with a subtotal, then the grand total. The bin on an item line still deletes it from the room. Checks: `lib/basket.test.ts` 11 pass; scoped Biome clean; type check and build in CI. Not seen in a browser.
Outstanding: the large-item threshold and whether "taken away if needed" should be a customer choice per item (not built). Prices are still placeholders.

## 2026-12-19 - Last 20 versions per room, and the property master cart

Branch `propertyos/customer-mode`.
- Versions: `KEEP_REVISIONS = 20` (`packages/mcp/src/storage/types.ts`). Each save (and rename) of a room now deletes that room's saved versions older than the newest 20 (`pruneRevisions`, SQLite and Postgres). Nothing is deleted in bulk: a room's extra old versions go the next time it is saved. Version history lists at most 20. `sqlite-scene-store.test.ts` has a new test (23 pass). The Postgres delete is plain SQL mirroring SQLite but has no automated test here (Postgres tests are skipped without a database). `scene_events` (live-sync copies) is not pruned.
- Master cart: the property page (`app/customer/page.tsx`) loads the current property's rooms (at most 10), builds each room's basket (`lib/property-cart.ts`, reusing `lib/basket.ts`), and shows a "Property basket" summary button above the property name (`components/property-cart.tsx`). It opens an overlay with each room's Items and Services tiers, room subtotals and a grand total; it shows rooms as last saved and is read-only (deleting stays inside a room). A room that cannot be read is skipped and logged; the page still opens. `lib/property-cart.test.ts` 4 pass.
Checks: bun tests pass; scoped Biome clean; type check and build in CI. Not seen in a browser.


## 2026-12-19 - Show Cocoon materials when Paint opens first

Branch propertyos/customer-mode, based on 8bd1c29. Customer rooms load the published feed without opening Items. Paint exposes published materials directly, using the native paint action and library refs. Visible rooms check every minute and on return. The upstream server cache lasts five minutes. The 35 commercial records are separate from published studio assets.

Checks before commit: TypeScript transpilation of the three edited modules and a Node harness with mocked React, fetch and editor APIs passed for Paint first, request sharing, swatch selection, network failure, refresh and cleanup. Full type check and build in CI. Verify Warm Linen visually in a signed-in Decoratus room and reopen the room to check persistence. No supplier files published by this change.

## 2026-12-19 - Adding an item now says why it failed

Branch `propertyos/customer-mode`. Reported: items cannot be added (and rooms cannot be edited) after the 22:50 deployment, which also carried ChatGPT's commit `a771f8f` (Cocoon paints in Paint, catalogue refresh every 60 s). Checked and ruled out: saving (Postgres store tests incl. the 20-version prune pass against a local PostgreSQL 16), live server logs (no errors in 4 hours), the read-only state (only the Curtain sets it, restored on close). Cause not yet found. `components/catalog-placer.tsx` no longer fails silently: for floor items it now shows a short red message at the bottom of the 3D view (room read-only / no room selected / the studio refused it / the error text) for 10 seconds. Wall and ceiling items are placed by Pascal's own tool and do not get the message. Checks: scoped Biome clean; type check and build in CI. Not seen in a browser.

## 2026-12-19 - Floor furniture can be dragged with the mouse again

Branch `propertyos/customer-mode`. Requested: floor items dragged across the room by mouse, like paint. Floor items are no longer locked in `CUSTOMER_ROOM_LOCK` (wall, ceiling and room-shape locks stay), `CustomerMode` no longer cancels a carried floor item, and `CatalogPlacer` (drop in the middle of the room on a tile click, with its on-screen failure message) is removed so Pascal's own placement runs: pick a tile, the item follows the cursor, click to drop. New `components/floor-keeper.tsx` pulls any floor item left outside the room's clear floor back inside (position and surface binding), skipping items still being placed. The navigation buttons still move and spin floor items. Checks: `lib/room-lock.test.ts` 5 pass; scoped Biome clean (3 existing infos); type check and build in CI. Not seen in a browser. Not covered: no automated test for `FloorKeeper`; a drag that ends outside the room snaps back on drop rather than stopping at the wall during the drag.

## 2026-12-20 - Five textured Poly Haven furniture pieces added

Branch `propertyos/customer-mode`. Requested: free, higher-texture furniture for better-looking rooms and Curtain pictures. Added from Poly Haven (all CC0): Arm Chair (Kirill Sannikov), Three Seat Sofa (Fran Calvente, id `scanned-sofa`, folder `scanned-sofa`; Pascal's own `sofa` item is untouched), Classic Nightstand and Classic Console Table (Kirill Sannikov), Wooden Table (Gabriel Radic). Each has a folder in `apps/editor/public/items/` with `model.glb` (2K JPEG textures, Draco geometry, 0.5 to 2.7 MB), thumbnail and a README with source and licence, and an entry in `lib/studio-items.ts`; the nightstand, console and table have a `surface` height so items can sit on them. Left out: Wooden Chair 01 (2.3 m tall, too large for a room). Checks: `bun test lib/studio-items.test.ts` 3 pass (files exist, CC0 note, no id clash with built-ins). Not seen in a browser. Known weakness: thumbnails are a crop of each model's colour texture (Poly Haven's picture host and Blender were not available here), so tiles show a swatch, not the furniture; these items have no price yet (a null price in the basket, left out of the total), until Cocoon supplies one. Sizes measured from the GLB bounding boxes.

## 2026-12-20 - Amplify deployments failed: server bundle over 250 MB

Branch `propertyos/customer-mode`. Deployments `3ejk5wtcm4` and `adgujyuwr8` (commit `4af9cd9`, the five Poly Haven models) failed at the Amplify build step: "Compute bundle size validation failed: 257.4 MB exceeds the 250 MB limit" (read from the CloudWatch build log). GitHub checks had passed because they do not run the Amplify bundle step. Cause: the five models added about 8 MB to a bundle already near the limit. Fix: in `apps/editor/next.config.ts`, for Amplify builds only, `outputFileTracingExcludes` drops `@img/**` and `sharp/**` (the native image library, `libvips` about 18 MB, unused because images are served unoptimized). Expected bundle about 239 MB; NOT measured, only an Amplify build can confirm. If it still fails the next savings are unused built-in items in `public/items` (18 MB) and tree models in `.next/static/media` (108 MB). Previous successful deployment: `0rcq1gaj3k` (commit `a331cc4`).

## 2026-12-20 - Furniture moved from built in to Cocoon; Amplify build size restored

Branch `propertyos/customer-mode`. The five Poly Haven pieces (Arm Chair, Three Seat Sofa, Classic Nightstand, Classic Console Table, Wooden Table) are now published in Cocoon (per the Cocoon development log: ten public downloads matched the pinned source byte for byte, sale prices null), so the built-in copies were removed: five folders under `apps/editor/public/items/` and five entries in `lib/studio-items.ts` (the lounge chair and tea table stay built in). Also removed the `outputFileTracingExcludes` setting added in `f6645f7`: Amplify build `z3ntsv3h7j` showed it had no effect (still 257.4 MB, libvips still shipped), so it was dead code. Expected bundle: about 249 MB (the last good build, `0rcq1gaj3k`, was within 1 MB of the 250 MB limit), NOT yet measured; only an Amplify build confirms. Margin is under 1 MB, so the next added asset can fail the build again; the real saving is the 109 MB of tree and plant models from the outdoor plugins, not yet touched. Checks: `bun test lib/studio-items.test.ts` 3 pass. Not seen in a browser: whether the Cocoon furniture appears in the catalogue panel and places correctly.

## 2026-12-20 - Curtain: clicks outside it now say "Close the Curtain to continue"

Branch `propertyos/customer-mode`. Requested: with the Curtain open, trying to add items or use menus should tell the customer to close it, not silently do nothing. Change in `components/curtain.tsx`: while the Curtain is open a capture-phase listener on the window swallows every pointer event (pointerdown, mousedown, click, dblclick, right-click) that is not inside the Curtain's own controls (`data-curtain-ui`: its buttons, the slider, Download, Close). A press shows a notice at the top of the page, "Close the Curtain to continue." with a "Close Curtain" button; it hides after 4 seconds or when the Curtain closes. This covers the side panels and catalogue as well as the toolbar and navigation panel, which were already inert. Existing behaviour kept: scene read-only, shortcuts swallowed, Escape closes. Checks: scoped Biome clean; type check shows only the existing "Cannot find module @pascal-app/core" environment error, nothing new. Not run in a browser; no automated test (no browser test setup for the Curtain). Known gap: scroll-wheel and keyboard are swallowed silently with no notice.

## 2026-12-20 - Photo Curtain button (studio side only; no render service yet)

Branch `propertyos/customer-mode`. Requested: a "Photo Curtain" button next to Curtain that makes a Cycles picture so the difference can be seen. Built: the button in `components/curtain.tsx` (Photo Curtain / Retake photo; while it works the room is locked like the open Curtain, with a "Rendering your photo..." panel and Cancel; the result opens in the same slider labelled "Photo render"; Download names it "... photo render.png"); `components/photo-bridge.tsx` inside the 3D canvas (exports the room as GLB with embedded textures, visible parts only, and reads the camera); `lib/photo-render.ts` (job flow: ask the service for a job, PUT the GLB to its upload address, poll, fetch the picture; size cap 1920 x 1080; not connected, cancel, failure and timeout cases); `app/api/photo-render/route.ts` (customer-gated, validates, forwards with a shared secret, passes status and the picture back; 503 "not connected" until `PHOTO_RENDER_URL` and `PHOTO_RENDER_KEY` are set); gate line for `/api/photo-render` GET and POST in `lib/decoratus-customer-auth.ts`; `PHOTO_RENDER.md` (the contract the service must meet). NOT built: the render service itself (Blender on a GPU that exists only while a job runs), so today the button answers "Photo Curtain is not connected yet." No AWS resources, spend or accounts created; cost to be approved before the service is. Also not built: any render count or daily limit (the contract puts that in the service). Checks: `bun test lib/photo-render.test.ts` 5 pass (size cap; success path; not connected; failed render and failed upload; cancel and timeout); scoped Biome clean; type check shows only the existing "Cannot find module" environment errors. Whole-suite run here shows 13 failures, all "Cannot find module @pascal-app/..." in files this change does not touch. NOT verified: the Pascal GLB export inside a real room in a browser (its materials, size and whether it fits a service upload), the camera pose, and the button layout next to Curtain. Sample Cycles picture made separately in a scratch scene (not part of the repo).

## 2026-12-20 - Photo Curtain render service: options and cost, PAUSED

Branch `propertyos/customer-mode`. Customer decision: pause the render service. Nothing in progress, no AWS resources, spend or accounts created. The studio side of the Photo Curtain button is already pushed (`cbad5c8`) and answers "Photo Curtain is not connected yet." until `PHOTO_RENDER_URL` and `PHOTO_RENDER_KEY` are set; the service contract is in `apps/editor/PHOTO_RENDER.md`.
- Where it cannot run: Amplify (no GPU, no Blender, 60 s request limit, and the studio server bundle is already within about 1 MB of the 250 MB limit). An always-on EC2 server is not needed.
- Account facts (read from AWS today): the service quotas for G and VT (GPU) instances in eu-west-2 are 0 for both on-demand and spot, so no GPU render can start until an increase is requested (may take a day or more). g4dn.xlarge on-demand in London is $0.615 per hour (AWS price list), about 1 US cent a minute, billed only while running.
- Options: (A) CPU on ECS Fargate, started per job, scale to zero, works now with no quota, about 30 s to 2 min per picture depending on cores, about 2 cents per 1080p picture (see the costing entry below; the half-penny to 1p estimate here was for 720p and too low); (B) GPU started per job, needs the quota increase first, and a cold instance start makes it dearer per picture than CPU (see the costing entry below; the 'about 1p or less' figure here was wrong); (C) always-on GPU EC2, about $450 a month, only worthwhile for all-day rendering; (D) an outside pay-per-second GPU service, needs a new account in the customer's name.
- Recommended when resumed: start with A, move to B after the quota increase. Needs from AWS: a container image with Blender and the render script in the registry; a bucket for the room file and picture that deletes everything after 24 hours (customer rooms); a small control piece to start a job, report progress and hand out upload addresses; the two settings in Amplify. Add a daily limit per customer and a monthly spend cap before going live. Bring the exact resource list and a cost per picture to the customer for approval before creating anything.
- Evidence: a Cycles test render of a sample room (the Poly Haven furniture, parquet floor, window light; not a saved customer room) took about 2 minutes at 1280 x 720, 48 samples, OpenImageDenoise, on two CPU cores in the sandbox; a scratch Blender setup (`bpy` in a throwaway Python environment) was used and is not in the repo. Still unverified: whether Pascal's room export imports into Blender with correct materials and scale.
- Also still open from today: Amplify build size (about 249 MB against the 250 MB limit; the 109 MB of tree and plant models from the outdoor plugins is the real saving, awaiting the customer's go); Curtain click message and Photo Curtain button not yet seen in a browser; the five Cocoon furniture pieces not yet seen in a room.

## 2026-12-20 - Photo Curtain render service: costing (nothing created)

Prices read from the AWS price list for EU (London) today; no resources created. Assumptions: 1920 x 1080 picture, 96 samples, OpenImageDenoise, x86 Fargate; render time scaled up from the one measured test (1280 x 720, 48 samples, about 2 minutes on 2 CPU cores, about 15 core-minutes at 1080p/96 samples), plus about 60 s per job for task start and image pull. These times are estimates and must be measured on a real Pascal room export; if rendering is twice as slow, the cost doubles.
- Fargate x86 London: vCPU $0.04656 per hour, memory $0.00511 per GB-hour, public IPv4 $0.005 per hour. Fargate ARM is cheaper (vCPU $0.03725, GB $0.00409) but untested for Blender here.
- Per picture, compute only: 2 vCPU / 4 GB about 8.5 min, $0.017; 8 vCPU / 16 GB about 3 min, $0.023; 16 vCPU / 32 GB about 2 min, $0.029. Extras per picture (data out $0.09 per GB for a 3 MB picture, logs $0.5985 per GB, S3 and Lambda requests) about $0.0004. Recommended 8 vCPU / 16 GB: about $0.024 (about 1.9p at roughly 78p to the dollar; rate assumed).
- Fixed monthly: container image in the registry about 2 GB at $0.10 per GB-month = $0.20; S3 with files deleted after 1 day, about 43 MB per job, under $0.05 at 1,000 pictures; control Lambda on a function URL (no API Gateway) a few cents. Floor about $0.30 a month. S3 is $0.024 per GB-month, PUT $0.0053 per 1,000.
- Monthly totals at 8 vCPU: 100 pictures about $3; 1,000 about $24; 5,000 about $120. Fargate Spot is typically about 70% cheaper with interruption risk (price not retrieved).
- GPU (g4dn.xlarge London $0.615 per hour; GPU quota is 0 today): started per job with a cold instance (3 to 5 min to start, 20 to 40 s render, render time unmeasured) is about $0.04 to $0.06 per picture, dearer than CPU. An always-on GPU is about $443 a month and only beats Fargate above about 19,000 pictures a month, or when seconds matter more than cost.
- Needed regardless: a monthly spend cap enforced by the control Lambda (a render counter), a daily limit per customer, AWS Budgets alert at a set amount (alerts only; it does not stop spend), files deleted after 24 hours.
- Not priced: outside pay-per-second GPU providers (Modal, RunPod and similar), which need a new account in the customer's name.

## 2026-12-20 - Stronger paint relief and a wood starter floor

Branch `propertyos/customer-mode`. Customer screenshots of room "gladis" (Matt Deep Navy on one wall, a Dulux-named Cocoon colour on another, navy flat floor, built-in desk/armchair/lamp) showed: the studio paints work but their plaster relief is too faint to see; the floor is Pascal's flat default colour; the furniture has no contact shadows; the two Curtain halves are almost identical (same renderer). Changes: (1) `lib/studio-paints.ts` relief strength Matt 0.5 to 1.1, Silk 0.35 to 0.8; (2) new rooms now start with the Hungarian Parquet 10 floor (`slots.surface = 'library:wood-hungarianparquet10'` on the floor slab, set in `blankRoom`; `STARTER_FLOOR` lives in `lib/room-reset.ts`), and "Reset room" puts that floor back instead of clearing it to the flat default. Existing rooms are NOT changed: their floors stay as they are; a customer picks a wood finish with the Floor tab. Checks: `bun test lib/room-reset.test.ts lib/property-scenes.test.ts lib/studio-paints.test.ts lib/room-resize.test.ts` 24 pass (needed `packages/core` built with `tsc --build`; `packages/mcp` build fails here on a missing `pg` type, not used by these tests). NOT verified in a browser: how the stronger relief looks, and that a blank room's floor renders the parquet (the finish is written the same way the paint operation writes a floor finish). NOT done: contact shadows and corner darkening. The viewer already runs GTAO ambient occlusion on High (blend 0.48, `AO_BLEND` in `packages/viewer/src/components/viewer/post-processing.tsx`) and has sun shadows, but the strength has no setting and is shared with the professional editor; raising it needs a new optional setting for customer mode and a way to look at the result, so it was not tuned blind. Also open: real window view, skirting board, scanned replacements for the built-in desk, armchair and lamp.


## 2026-12-20 - Studio sign-in no longer expires after one hour ("Save failed (401)")

Branch `propertyos/customer-mode`. Customer screenshot of room "Front room" showed a red "Save failed (401)" banner. Cause (read from code, not reproduced in a browser): the customer session cookie lasted a fixed 3600 s (1 hour) from the hand-off from decoratus.co.uk and was never renewed, so after an hour every call, including the autosave, answered 401 and edits since then were not saved.
- `lib/decoratus-customer-auth.ts`: `CUSTOMER_TTL` 3600 -> 28800 (8 hours). New `renewedCustomerSession()` returns a fresh cookie value for a valid session that is past half its life; forged, missing or already expired sessions are never renewed.
- `proxy.ts`: when a request carries a valid session past half its life, the response sets the renewed cookie, so anyone working keeps their sign-in. Nothing else in the gate changed.
- `components/scene-loader.tsx`: a 401 on save now says "Your sign-in has expired, so this was not saved. Sign in again in a new tab, then make another change here to try saving again." instead of the bare code.
- Tests: new `lib/customer-session.test.ts` (2 tests: renewal timing, same customer, expiry, forged/missing/no key). `bun test lib/customer-session.test.ts lib/studio-auth.test.ts` 6 pass. Full `bun test` in `apps/editor`: one failure, "the editor stylesheet emits shared layout, theme and reduced-motion styles", which fails identically with my changes stashed (not caused by this work).
- Not verified in a browser. Edits made after the earlier expiry in "Front room" may not have been saved. The flat blue floor in that screenshot is an existing room's old floor (new rooms get parquet from `5541539`) or a deployment older than that commit; not checked.
- Next: create a new Amplify deployment from this commit (bundle margin under 1 MB; this change adds almost no size), then confirm a long session stays signed in.

## 2026-12-20 - Photo Curtain render service written (not deployed)

Branch `propertyos/customer-mode`. Customer go: prepare Cycles now, decide where to deploy later; Cycles is free so the only cost is the server. Nothing created in AWS, no spend. A GPU quota increase was requested earlier today (G and VT on-demand and spot, London, 0 -> 64 vCPUs each, both pending; ids c7308821da894fc7903df847675a60e22SCCeFUp and 133240a9f925425c9fac0483c9d78a17W6cvXYD9). EC2 prices read: c7i.4xlarge $0.8484 per hour, c7i.2xlarge $0.4242, c7i.8xlarge $1.6968, c7a.4xlarge $0.9757 (London, Linux, on demand); the CPU quota is 32 vCPUs.
- New `services/photo-render/` (outside the studio app, so no effect on the Amplify bundle): `render.py` (Blender via the `bpy==5.3.1` package: GLB import, camera from the studio pose with the three.js Y-up to Blender Z-up conversion, sky plus sun, Cycles, OpenImageDenoise, AgX, GPU if present), `server.py` (the contract in `apps/editor/PHOTO_RENDER.md`: bearer key, request checks, signed browser upload with CORS only for the studio origin, one render at a time with a time limit, sample cap 96, daily per room, daily total and monthly caps, delete after 24 hours), `Dockerfile`, `requirements.txt`, `README.md`, tests. `apps/editor/PHOTO_RENDER.md` updated to say the service is written.
- Checks run: `/tmp/bv/bin/python -m unittest test_render test_server` in `services/photo-render`: 11 tests pass (8 server, 3 camera). A real Cycles render of a generated room through `render.py` (640 x 360, 24 samples, about 9 s on 2 cores) showed correct left/right/depth/floor. First two renders were overexposed (Blender 5 sky sun disc doubled my sun); fixed by turning the sky sun disc off and lowering sky and sun strength. Blender 5 renamed the sky type (`NISHITA` -> `MULTIPLE_SCATTERING`), hence the version pin.
- Not checked: a real Pascal room export (materials, scale), the Dockerfile (no Docker daemon in the workspace), GPU rendering, speed at 1920 x 1080 / 96 samples, https, any deployment, the studio calling the service. The Python tests are not run by GitHub CI.
- Known gaps: no per-customer limit (the studio sends no customer id); in-memory queue; one render at a time per machine; service speaks http and needs https in front.
- Next executable steps (each needs the customer's approval of exact resources and cost first): choose where it runs (CPU EC2 c7i.4xlarge start/stop, Fargate per job, or GPU after the quota is approved); build and run the container; render a real Pascal export; set `PHOTO_RENDER_URL` and `PHOTO_RENDER_KEY` as studio secrets.

## 2026-12-20 - Photo Curtain render service deployed on AWS Fargate (studio not yet pointed at it)

Branch `propertyos/customer-mode`. Customer approved Fargate and set the cap at 5 renders a day per customer. Created in AWS account 373013012950, eu-west-2 (full list in `services/photo-render/aws/DEPLOYED.md`): private S3 bucket (jobs deleted after 1 day, CORS for the studio origin), DynamoDB counters table, ECR repository, ECS cluster and Fargate task definition (16 vCPU / 32 GB), Lambda controller with a function URL, SSM SecureString shared key, four minimal IAM roles, security group (no inbound), CodeBuild project, three log groups (7 days). Defaults chosen by me, to be confirmed or changed by the customer: 100 renders a day and 1,000 a month overall. No budget alert yet (needs an email address from the customer). Earlier today a GPU quota increase was requested; cases are open (not approved), so GPU is not used.
- Code: `services/photo-render/aws/controller.py` (Lambda: job request, per-customer/day/month limits all-or-nothing in one DynamoDB transaction, signed S3 upload URL, S3 trigger starts one Fargate task, status, 302 to a 5-minute picture link, stuck-job timeout), `worker.py` (render job), `Dockerfile`, `requirements.txt`, `test_aws.py`. Studio: `app/api/photo-render/route.ts` now sends `customer` (anonymous workspace id from the session), shows "You have used your 5 photo renders for today. Try again tomorrow." on a 429, and follows the picture redirect (https `*.amazonaws.com` only). `PHOTO_RENDER.md` updated.
- Checks run: `python -m unittest test_aws test_render test_server` in `services/photo-render` (venv with bpy and boto3): all pass (12 controller/worker, 3 camera, 8 server tests). `bun test lib/photo-render.test.ts` 5 pass; Biome clean on the route. Real AWS test with a generated 5-box room (5,140 bytes) at 960 x 540, 96 samples, 16 vCPU Fargate: queued 34 s, rendering from about 52 s, done at about 71 s from upload; picture 514,470 bytes; redirect host the bucket; uploaded room deleted. Limits tested on the real controller: sixth request from one customer in a day refused (429 `daily_limit_for_this_customer`), another customer accepted, wrong key 401, oversized width 400. Test jobs used customer ids of all `e` and `d` characters and scene ids `e2e-test` and `limit-test`; their files expire after 1 day.
- Not checked: the studio calling the service end to end (not deployed with these changes and the two variables are not set); the browser upload from the studio (the S3 CORS rule and the signed content type were not tried from a browser; the test used a direct S3 write); the picture's appearance (only its size was checked); a real Pascal room export (materials, scale, size up to the 60 MB cap); two renders at once (Fargate account limit 30 vCPUs allows one 16-core job at a time; a second job waits and the status check retries starting it, tested only with fakes); GPU.
- Cost per picture is expected around 3 cents (16 vCPU, billed while the task runs, roughly 35 to 60 s here), nothing when idle; fixed cost under a dollar a month. Unmeasured on real rooms.
- Outstanding: set studio secrets `PHOTO_RENDER_URL` (function URL, no trailing slash) and `PHOTO_RENDER_KEY` (value in SSM `/propertyos/photo-render/key`) and create a new Amplify deployment of this commit; budget alert email; run a real room through it; decide on cold-start wait (about 35 s before rendering starts).

## 2026-12-20 - Photo Curtain pictures: why they were black, and the catalogue look (code only; not yet deployed)

Branch `propertyos/customer-mode`. Customer's first real render looked flat, grey and black ("so so shit"). Cause found by rendering the customer's own room file (kept from a real job; 18,081,860 bytes; copied from the job bucket to `keep/<job>/room.glb` before the worker deleted it) in my workspace:
- Pascal's portable export writes every double-sided surface twice, once reversed (`bakeDoubleSidedMeshes` in `packages/editor/src/lib/portable-export.ts`, deliberate). In Cycles each furniture surface then shadowed itself: the console top, chest front and nightstand went black. Proof: swapping the furniture materials for plain grey still left those panels black; a front/back-face colour test; 7,513 of 15,038 faces on the console were reversed twins. Removing the twins gave real wood grain, panels and fabric. (My first guesses, wrong: metal setting, normal maps, inside-out winding, culling. All tested and ruled out.)
- Wall, floor and slab materials carry an emissive colour equal to their base colour, so the room glowed like a lamp (night with every lamp off measured mean brightness 110; after switching it off, 0.3).
- The room in the test is a 10 m x 10 m box with a pure white floor and flat paint; those are the customer's data, not a renderer fault.
Changes (`services/photo-render/`): `render.py` rewritten: removes reversed twin faces and sets materials double-sided; switches off emission on walls, ceilings, slabs and zones only; reads node kinds from the GLB (`kind_of`); `--time` (morning, midday, evening, overcast, night), `--lamps` (off, led, warm, incandescent, spots), `--camera` (catalogue, studio). Catalogue camera: eye height 1.45 m inside the room, searches positions on a 0.5 m grid so every item is in frame, aims at the furniture. The ceiling is a real ceiling seen from inside the room (invisible to the camera when the studio view is outside it) and does not block daylight. Daylight: sun, sky and a soft window panel on the camera's left; lamps: ceiling panels or spotlights over each item. AgX Punchy colour curve. Default samples 128. `aws/controller.py` validates and stores `look` (unknown values refused, missing = midday/led/catalogue); `aws/worker.py` passes it; studio `lib/photo-render.ts` (`validPhotoLook`, menu lists), `app/api/photo-render/route.ts` (validates and forwards `look`), `components/curtain.tsx` (the Photo Curtain button now opens a small menu: Time of day, Room lighting, View, "Create photo").
Checks run: `python -m unittest test_render test_server` (13) and `test_aws` (14) pass; `bun test lib/photo-render.test.ts` 7 pass; Biome clean on the four studio files; `tsc` shows no errors in the changed files (other errors in the app are unbuilt packages). Real renders of the customer's room with these settings at 800 x 450, 40 samples on 2 cores (about 55 s each): all four times of day differ (mean brightness 172, 114, 155, 146 for midday, morning, evening, night); picture quality judged by eye, shared with the customer.
NOT checked: the menu in a browser; the new service on AWS (image not rebuilt yet); upload from a browser; a room with windows and doors (their glass materials and openings are not handled specially; doors and windows are not treated as light sources); very large rooms (grid search cost); the studio's slider comparison against the live view when the camera is the catalogue view (different viewpoints). Known look limits: pure-white floors and walls blow out at midday; there is no skirting board, window view or rug; midday exposure is tuned on one room only.

### Addendum 2026-12-20 - the catalogue-look service is live on AWS

CodeBuild `propertyos-photo-render-build` run `52a7f2c8-b630-4c14-9792-162c0704cb26` (one-off buildspec override that downloads the files from GitHub at commit `5d3b651`, so the project's stored recipe is unchanged) built and pushed `propertyos-photo-render:latest` and wrote `build/controller.zip`; Lambda `propertyos-photo-render-controller` code updated from it (status Successful); ECS task definition `propertyos-photo-render:2` registered with SAMPLES 128 (JOB_SECONDS 600); the controller uses the family name so it takes the newest revision.
Real AWS test: the customer's own room file (18,081,860 bytes), customer id of all `f`, scene `catalogue-test`, look evening / warm / catalogue, 1280 x 720: queued 2 s, rendering from 42 s, done at 170 s after the request; picture 1,006,851 bytes, 1280 x 720, looked at by eye (real wood and fabric, eye-height view, warm light); uploaded room deleted by the worker. The upload was a copy inside the bucket plus a synthetic upload event to the controller (a direct browser upload was not tried). CI on `5d3b651`: success.
Render time on 16 vCPU Fargate: about 128 s of drawing at 128 samples for 1280 x 720; the 16 vCPU task costs about 3 cents a minute, so roughly 6 to 7 cents a picture at this setting (estimate, not billed data). Cold start before drawing about 40 s.
Left in the bucket on purpose: `keep/r5wb-IFLsxhdSQZx83ePwA/room.glb` (the customer's test room, no customer id inside) for further tuning; it is NOT covered by the one-day clean-up (only `jobs/` and `build/` are). Delete it when tuning ends. Test job files under `jobs/` expire after a day.
Studio: the menu and the new route code are in commit `5d3b651` but NOT deployed; a new Amplify deployment of `propertyos/customer-mode` is needed before customers see the menu. Until then the deployed studio sends no `look`, so the service uses its defaults (midday, white LED, catalogue camera), which means customers already get the catalogue view and fixed furniture without the menu.
Next: customer builds a studio deployment and presses Photo Curtain on a real room (browser upload, CORS and the menu are untested); tune the look on more rooms (windows, doors, wood floors); decide whether the slider against the live view makes sense when the camera differs.

## 2026-12-20 · propertyos/customer-mode · based on 7da948f

Added Cocoon staff room shell and scoped API paired with propertyos-core
propertyos/staff-crm. See CRM.md there for server settings. Requests resolve
an encrypted grant through Cocoon on every room read/write. No new customer
session. Native room tools and version-checked saves preserve room ownership.
Staff mode skips customer thumbnails, events, history and Photo Curtain.
No deployment, live grants or customer database tests.

Local esbuild syntax checks passed for all changed modules. Temporary route
harness with fake storage, CRM resolution, graph validator and catalogue and
real property summaries, room dimensions and empty graph guards passed listing,
access denial, load, stale version, missing metadata, empty overwrite,
wrong property, revoked access and save preserving identity checks.
Full Studio build and Bun suite unavailable in this partial checkout. Next run
Studio type checks and test a disposable client on paired previews, including
a concurrent edit and employee reassignment. No changes to professional mode.
## 2026-12-20 - Photo Curtain: automatic styling (window, curtains, rug, skirting)

Branch `propertyos/customer-mode`. Customer: the catalogue-view picture was "a bit better but nowhere near catalogue". Reference image given: bright airy room with a window and sheer curtains, rug, skirting, shelves and plants, warm reflective floor, soft depth of field. Lighting alone cannot make that; the scene needs content. `services/photo-render/render.py` now adds a styling pass (on by default, `--staging off` turns it off): a lit window (sky gradient with soft foliage, white frame and cross bars, sill) on the wall the camera faces, doing double duty as the light through it; two sheer curtains with folds; skirting boards round the room; a rug sized to the furniture; a little floor sheen (floor roughness capped at 0.38); depth of field on the furniture (f/5.6). Skipped when the room is not rectangular (floor area under 92% of its box), when the room has a Pascal door (skirting) or window (staged window). Room box is now the inside of the floor zone (the earlier box included the wall thickness, which hid the first window). Per-time window brightness (`pane`) added to the presets.
Checks: `test_render test_server` 14 pass, `test_aws` 14 pass. Real renders of the customer's room file on 2 cores (960 x 540, 40 samples, about 90 s): window, curtains, skirting and rug visible, window light and shadows look right at midday and evening; judged by eye only. NOT checked: on AWS (needs image rebuild), rooms with real doors or windows, non-rectangular rooms, small rooms (the test room is 10 m x 10 m so the rug is huge and the room still feels empty), the window position when the camera faces a short wall, curtains clipping a tall item near the window. Still missing for a true catalogue look: props (plants, books, lamps, wall art), a real floor finish (the test floor is flat white), a smaller room.

### Addendum 2026-12-20 - styling pass live on AWS
CodeBuild run `1ab0feeb` built `propertyos-photo-render:latest` from commit `22ce53f` (controller unchanged, Lambda not updated again). Real AWS test on the customer's room file: customer id all `9`, scene `catalogue-test2`, midday / white LED / catalogue, 1280 x 720: queued 2 s, rendering from 42 s, done at 171 s; picture 1,046,606 bytes; looked at by eye: window with foliage, curtains, skirting, rug and soft shadows appear as in the local test. Known flaw seen: four small black dots at the corners of the window pane (cause not found; likely the frame pieces or pane corner geometry), cosmetic. CI on `22ce53f`: success. The kept test room is still at `keep/r5wb-IFLsxhdSQZx83ePwA/room.glb`. Studio menu still needs a new Amplify deployment; note another session pushed `6dd15cd` (Cocoon staff-room) between my commits, so the next studio deployment will include that too.

## 2026-12-20 - Photo Curtain: studio lighting instead of a staged window, plus realism pass

Branch `propertyos/customer-mode`. Customer rejected the staged window ("random windows") and asked for window or photo-shoot lighting, and a check of Cycles realism settings. `services/photo-render/render.py`: the staged window and curtains are removed (with the `pane` preset key and the window light flag). Daylight is now the sun plus two invisible soft area lights set like a photo shoot: a key light on the camera's left where a window would be, a weak fill on the right (preset key `window` is the key light power). Cycles quality raised: 12 bounces, indirect clamp 10, adaptive threshold 0.01. New realism pass (on with staging): bevel on every material (4 mm on furniture, 2 mm on structure) so edges catch light; uneven roughness noise on furniture materials; sheen on non-metal furniture materials; and a finishing step on the saved picture adding faint bloom, darker corners and film grain (numpy through bpy images).
Checks: `test_render test_server test_aws` 28 pass (the preset-keys test now checks `window`). Local renders of the customer's room (960 x 540, 40 samples, about 80 s on 2 cores): lighting soft and even, no window; realism pass visible but small, judged by eye only. Note the before/after picture sent to the customer compared with and without only the finishing step, not the bevel/roughness/sheen changes. NOT checked: on AWS (image rebuild needed), rooms with real doors or windows, small rooms, the bloom and grain strength on bright rooms. Known flaws: an odd bright trapezoid on the ceiling in the catalogue view (cause not found), furniture still dark and ornate, test room still a bare 10 m x 10 m box. GPU quota cases still open, limits 0. Still missing for a catalogue look: props, a real floor finish, a smaller realistic room, light modern models. Customer also asked whether better 3D models are needed: answer given is that materials and style matter most.

### Addendum 2026-12-20 - studio lighting and realism pass live on AWS
Commit `a24c9e2` pushed and remote verified. CodeBuild run `f62baf91-c664-4372-87c7-f9dd3b11c1f9` built `propertyos-photo-render:latest` from that commit (render.py, worker.py, Dockerfile, requirements fetched at the commit; controller unchanged, Lambda not updated). Real AWS test on the customer's room file (synthetic job `BSkaE2mlsD-r_xAdnspDEQ`, customer id all `9`, midday / white LED / catalogue, 1280 x 720): status rendering about 3 minutes after start, done by the next check; picture 1,443,510 bytes, 1280 x 720, looked at by eye. CI on `a24c9e2` not yet checked. The kept test room is still at `keep/r5wb-IFLsxhdSQZx83ePwA/room.glb` (delete when tuning ends).

## 2026-12-21 - Catalogue brochure, Phase 1 (overlay with showroom)

Branch `propertyos/customer-mode`. Customer asked for the Paint and Items menus to become a luxury two-page digital brochure, as an overlay on the studio, with a showroom picture that changes wall colour instantly. Added: `components/brochure.tsx` (overlay over the room, left page catalogue with search, category, colour family, finish, sort, favourites filter and paging; right page showroom or item picture, details, price text and apply buttons; expand, minimise, close, Escape), `components/open-catalogue.tsx` (button at the top of the Paint and Items tabs), `lib/brochure-model.ts` (entries, filters, paging, available actions, price text), `lib/brochure-state.ts` (open state, favourites in browser storage), `lib/showroom-recolour.ts` (multiplies the lit grey wall by new colour over grey in linear light using a wall mask). Showroom: `services/showroom/showroom.py` renders a styled living room in Cycles (neutral grey walls, albedo 0.6, Standard view transform so the maths is exact) and a wall mask; pictures in `showrooms/living-room/` (base.jpg 150 KB, walls.png 153 KB), loaded from `NEXT_PUBLIC_SHOWROOM_BASE` (default the raw GitHub path of this branch) so they do not add to the Amplify bundle. Apply buttons arm Pascal's own paint tool with the chosen surface and scope (single wall, whole room, ceiling, floor) or arm item placement, then close the overlay; the customer then clicks the surface in their own room. Nothing changes the room while browsing, and the basket is untouched (it already counts only what is in the room). `COCOON_BROCHURE.md` lists what the manifest supplies and what Cocoon would need to add.
Checks: `bun test` brochure-model, showroom-recolour, studio-paints, studio-items, basket: all pass (29 across 5 files at one point, 12 for the two new files). Type check: no errors in the new files; remaining errors in the checkout (`@pascal-app/viewer`, `@webxr/plugin`) are older. Biome run on the new files. Showroom render checked by eye with four wall colours; furniture is the dark antique set, a stand-in until better pieces exist.
NOT done or not checked: not seen in a browser (overlay layout on desktop and tablet, apply buttons arming the paint tool, picture loading from GitHub with the browser's cross-origin check); NOT deployed (needs an Amplify deployment from this branch); favourites are per browser, not saved to the customer account (Phase 2); one showroom only, no other rooms; no manufacturer, collection, price, SKU, coverage or pack size because the manifest has none; floor paint applies to the floor slab and is untested; paint prices read "Price on request".

## 2026-12-21 - Showroom v2 (real assets and supplier models), paused

Branch `propertyos/customer-mode`. Customer said the first showroom looked nothing like catalogue photos. Rebuilt `services/showroom/showroom.py` (v2) from real assets: Poly Haven HDRI sky through a real window opening, scanned herringbone parquet, plants, vases, linen and sage fabrics, plus customer-supplied supplier CAD models. `fetch_assets.py` downloads the Poly Haven files into `/tmp/ph` (not committed). `cad3ds.py` is a small reader for manufacturer `.3DS` files (Blender's own importer is not in the `bpy` build), builds meshes at real size on the floor, and gives the two largest parts fabric and the rest wood, because the CAD files carry no finishes.
Supplier files checked: Lunar high-back chair (16k vertices), Lunar coffee table (22k, in mm), Mandarin lounge chair, Mandarin dining chair, Ming chair: usable, no textures, units inches (table mm). Lunar small dining chair: corrupt vertex, unusable. Ougi bar chair: 300k faces, 1,200 parts, too heavy for web. CHJ62SW/CHJ63SW: office staff chair (3DS, DWG, max, rvt, skp), office furniture, not used; max, rvt and skp cannot be read here. Customer verdict on the 3rd draft: "so much better", photorealism of the new models gives hope.
Draft renders only (960 x 540, 32 samples, about 3 minutes each on 2 cores). Layout: furniture turned to face the camera (CAD models face -y at rotation 0; the Poly Haven sofa faces +y).
NOT done: final render (1600 x 900, 128-160 samples, about 10 minutes), `showrooms/living-room/base.jpg` and `walls.png` are still the OLD showroom, so the brochure still shows the old picture. Layout tweaks wanted: Mandarin chair forward, high-back chair smaller, ottoman moved, real art in the picture frames, right wall near the camera slightly bright (cannot be recoloured where clipped), supplier tabs and finish sets for Cocoon.
Next steps: run final render with `/tmp/bv/bin/python services/showroom/showroom.py --out-dir out --width 1600 --height 900 --samples 144` (needs `SHOWROOM_ASSETS` with the Poly Haven files from `fetch_assets.py` and `SHOWROOM_SUPPLIER` with the three `.3DS` files; the supplier zips are in the customer's Drive and uploads), convert to JPEG q90 and grey wall mask PNG, replace the two files, update `showrooms/README.md`, push, verify remote and CI. Brochure still needs a browser test (desktop and tablet) and an Amplify deployment by the customer. CI on `c23f679` and `4b9c0f9`: success.

## 2026-12-21 - Photo Curtain: sealed ceiling, fabric colour kept, colour log

Branch `propertyos/customer-mode`, commit `fdddcd0`. Customer's renders (dining table and two built-in dining chairs, midday) looked like a lightbox with a diagonal sun patch, and the chairs came out grey/white. `services/photo-render/render.py`: the ceiling no longer passes light (it had `visible_shadow = False`); `seal_ceiling` makes every ceiling block light and adds a lid at wall height when the export has none; from outside the room the camera still sees through it. Furniture sheen now uses the material's own colour (was white, which bleached pale fabric) at weight 0.2 (was 0.4). Bloom threshold 0.92 (was 0.78) and strength 0.5 (was 0.9). Catalogue depth of field f/11 (was f/5.6), so background furniture no longer looks ghosted. New `report_materials` prints one `MATERIAL item=... material=... colour=#rrggbb texture=...` line per furniture material; `aws/worker.py` copies those lines to the worker log (`/propertyos/photo-render/worker`).
Checks: `test_render` 6 pass, `aws/test_aws` 14 pass (bpy 5.3.1 in a local venv). Local Cycles test room (4 x 5 m, built-in dining table and two dining chairs, Draco decoded with gltf-transform, 640 x 360, 32 samples): table colour saturation 0.19 -> 0.31, beige seat 0.14 -> 0.10 (still under the true 0.20; seat looks greyer, not fixed). CodeBuild run `35c3aaa3-d0f4-40f5-abcf-117d3f38c76a` built `propertyos-photo-render:latest` from `fdddcd0` (pushed 19:40), succeeded. Not checked: a real render on AWS after the rebuild.
Findings: the export's node-material conversion copies colour and maps; the kept room `keep/r5wb-IFLsxhdSQZx83ePwA/room.glb` (20 Dec, textured items only) carries item textures correctly. Whether built-in slot chairs (`library:preset-*` finishes) arrive with colour is unconfirmed: the room with the chairs was deleted after its render. The pip `bpy` build has no Draco bridge (fine for studio exports, which are not Draco-compressed).
Next steps: after the customer's next Photo Curtain render, read the `MATERIAL` lines in the worker log. If chair colours arrive grey, fix the studio export (`packages/editor/src/lib/glb-export.ts` convertMaterial / item slot materials); if they arrive right, tune seat saturation in render.py (AgX look, exposure). Wall/floor base light leaks are not reproduced locally.

## 2026-12-27 - 3D walkthrough replaces the Curtain buttons

Branch `propertyos/customer-mode`. Customer's decision: remove the Curtain and Photo Curtain buttons, keep their code, and put the whole-room 3D walkthrough in their place, live. `scene-loader.tsx` now mounts `components/walkthrough.tsx` where `Curtain` was; `curtain.tsx`, `lib/photo-render.ts`, the photo API route and the AWS render service are untouched and unused by the studio. The button opens a full-screen sandboxed frame with the 22 Dec sample room, `showrooms/room-3d/index.html` (4 MB), fetched from raw GitHub on this branch (override: `NEXT_PUBLIC_WALKTHROUGH_URL`) so it stays out of the Amplify bundle. The header says "Sample room, not your own design".
Checks: studio run locally in Chrome with a real customer room: no Curtain or Photo button left, walkthrough opens, load failure message and "Try again" work, Step inside works, closing returns to the room. Biome clean on the new file. NOT checked: GitHub checks (no run appeared for the side branch), phone layout, the live site signed in. An uncaught "Cannot convert undefined or null to object" appears in the local copy at load; cause not found.
Finding: 822 of 925 finish picture files named in the code are not in the repository (for example hungarian_parquet_10 512 px files) and return 404 locally.
Next steps: make the walkthrough from the customer's own room (`services/room-3d`, branch `claude/room-3d`); remove Pascal's own models (customer asked 27 Dec).

## 2026-12-27 - Pascal's own models removed from the studio

Branch `propertyos/customer-mode`. Customer: "delete all models that came with pascal and only keep those we have added". The Items tab and the catalogue now list only `STUDIO_ITEMS` and the pieces published in Cocoon. Deleted 145 bundled model folders from `apps/editor/public/items` (kept `mid-century-lounge-chair` and `chinese-tea-table`). The landscape, trees, streetscape, pool and bath-space plugins are no longer registered, transpiled or scanned for styles, so they should leave the Amplify bundle; they are still in `package.json` and `bun.lock` (a lock change could not be made safely here). `PoolSectionBanner` removed. Kept: doors, windows and cabinets from the Build tab (drawn by code, not model files), and the environment, bones and WebXR plugins.
`CATALOG_ITEMS` stays in the upstream package but nothing in the studio offers it. Those models load from Pascal's own storage, so rooms already saved with them should still show them (not tested). `packages/mcp` still lists the deleted local files in its default catalogue: pass our own catalogue before using the MCP server; its `view-assets.test.ts` and core's `asset-views.test.ts` read the deleted folder and will need our models or fixtures.
Checks: studio run locally: the Items tab shows the two studio pieces, the catalogue opens, no request to Pascal's item storage. The uncaught "Cannot convert undefined or null to object" seen locally comes from `createDocumentFacade` in a Pascal web worker, not from these changes. Run again after the bath-space removal: same result, no missing modules.

## 2026-12-27 - The 3D walkthrough now shows the customer's own room

Branch `propertyos/customer-mode`. Customer: "do this quickly", after agreeing that rooms run on the AWS account. The button exports the room (the Photo Curtain exporter), starts a `kind: walkthrough` job on the existing render service and polls it; the customer can keep designing, and a reload picks the job up again (job id in browser storage). When ready the button becomes "Open my 3D room", a full-screen sandboxed frame that the API redirects to a short-lived S3 link.
`services/photo-render/walkthrough.py` (new) takes any exported room: regroups it into floor, ceiling, walls, door and window fittings per wall and one piece per item; trims wall ends and doorway floor; adds invisible designed lights plus daylight at real windows; bakes diffuse light with Cycles; exposes to a common level; packs one HTML page with `viewer/viewer.js`. `controller.py` accepts `kind`, passes `progress`, serves the page, runs walkthroughs on 8 vCPU / 16 GB; `worker.py` runs it with progress. The sample page `showrooms/room-3d` is removed.
Also fixed: 223 picture paths in `material-library.ts` pointed at `.ktx2` files that are not in the repository. They now point at the original `.webp` files, which restores 46 finishes including the wood floors (new rooms had a plain white floor, visible in the customer's own photo from 27 Dec).
Checks: service tests 16 and 6 pass, `photo-render.test.ts` 7 pass; the studio run locally from button to opened page with the service faked; real studio exports baked locally (furnished room with window and door; empty room; phone size). On AWS: the kept 10 m room took 13 minutes at the first settings, about $0.10 of Fargate time at list price; settings were then reduced.
NOT checked: L-shaped or angled rooms, very large rooms at the new settings, glass furniture, the live site signed in.
Known gaps: 110 finishes still have no picture anywhere in the repository and show as plain colour; finished rooms are deleted after 1 day; walkthroughs share the photo limits (5 a day per customer, 100 a day, 1,000 a month overall).
Measured after release (service image from `33d307ae`, studio deployment `ygpf9zieb9`): the kept 10 x 10 m room with five pieces took 2 min 22 s from upload to ready (35 s start, 100 s baking) on 8 vCPU, about $0.015 of Fargate time at list price; the page was opened and looked at. A press of the button on the live, signed-in site is still unconfirmed.

## 2026-12-28 - Pascal's finishes no longer offered

Branch `propertyos/customer-mode`. Customer: "hide everything that comes out of the box with pascal". The material picker (`material-catalog-model.ts`) now lists only registered materials: `STUDIO_PAINTS` and what Cocoon publishes. Pascal's 249 built-in finishes are hidden, not deleted: they still resolve, so saved rooms and the starter floor (`wood-hungarianparquet10`) keep theirs. The source tabs (Pascal, Mine, Community) are removed from the picker. The brush starts on Matt Chalk instead of Pascal's White.
Checks: studio run locally in Chrome: the Paint tab shows Colors only, with the studio paints; Matt Chalk is preselected; the parquet floor still shows; Biome clean on the model file. NOT checked: a material published in Cocoon appearing in the picker, the live site signed in.
Consequence: with no floor finish in Cocoon, a customer who changes the floor can only choose from the paints; undo, version history or Reset room bring the parquet back.
Still from Pascal and visible: the Plugins group in the side menu (Environment, WebXR, Browse plugins).

## 2026-12-28 - Make your own: one picture as a mural, wall print, tile mural and mosaic

Branch `propertyos/customer-mode`. The customer screen is `components/design-maker.tsx` (button at the top of the Paint tab in customer rooms): one picture, one wall at its real size with its doors and windows, live preview of the four finishes, then "Make my designs". Layout maths is in `lib/maker-layout.ts` and, the same, in `services/photo-render/maker.py`; `maker-cases.json` checks one against the other. `maker.py` enlarges with Real-ESRGAN (BSD 3-Clause, licence beside the model) only when the picture is below the target sharpness and under 12 megapixels, then writes a full-size print, mural panels with overlaps and hanging plan, numbered tiles with laying plan, and a mosaic chart with a count by colour. `lib/design-on-wall.ts` lays the preview once across a wall region; two walls run backwards in Pascal's wall map coordinates, so it uses negative repeats there.
Private catalogue: records in new tables `customer_designs` and `customer_design_access` (created on first use) beside the rooms; pictures under `designs/` in the private render bucket, served through `/api/designs` only to the owner. A made design never changes. The back office sees them from the staff room through a one-hour cookie for that one customer (`lib/design-access.ts`), and alone can download the files to print from; each opening and download is recorded, but without a staff name because the Cocoon grant does not carry one.
Also: `/api/photo-render` now tells the service who is asking, so a finished 3D room opens only for the customer who made it. The export for photos and walkthroughs now makes every wall solid first: walls turned see-through for the camera used to lose their patterns.
Checks: `test_maker` 10 pass, `test_aws` 25 pass, `designs.test.ts` (including a real Postgres), `maker-layout`, `photo-render` and `proxy` tests 35 pass. In a local studio with a local copy of the service: whole wall with a window, part of a wall, reuse of a picture, save and reload, and the picture the right way round on walls 1 and 2 and in a baked walkthrough. Type check: no errors in the changed files; older ones remain in `kitchen-browser` and `sample-client`.
Not done: prices, orders, the wall printer's own file format (needs its make and model), real mosaic colours (needs a supplier), HEIC pictures, walkthroughs made by staff.

## 2026-12-28 - My 3D rooms, downloads, and clear walls

Branch `propertyos/customer-mode`. Finished 3D rooms used to be deleted after a day and only the last one was remembered, in one browser. The worker now writes them to `renders/<customer>/...` in the private bucket, kept until the customer deletes them. `components/render-gallery.tsx` lists them (button beside 3D walkthrough, on the property page, and in the staff room) and `components/render-viewer.tsx` opens one with a Download menu: a picture of the current view, all six views in a zip, or the 3D room itself, which opens offline and has its own Save picture button. Pictures are taken by the 3D page (`viewer/main.js`) at up to 3840 pixels, asked for by message because the page runs sealed off. The list's small picture is taken the first time a room is opened. Routes: `/api/renders`; ownership comes from the reader's own folder. The back office reads with the same one-hour cookie as designs, now on `/api`.
Clear walls: `components/clear-walls.tsx` moves the walls Pascal's cutaway has hidden, with their doors, windows and pictures, to the shadow-only layer (new reason `cutaway` in `scene-visibility.ts`), so nothing of them is drawn but the light stays the same. Only the customer room uses it; the professional editor keeps the dotted veil.
Also fixed: a picture whose file is gone (a deleted design) stopped the whole room export; it is now left off. The export waits up to 20 seconds for pictures still loading.
Checks: `test_aws` 29 pass; studio tests 48 pass; `glb-export` 74 pass; `scene-visibility` 15 pass. In a local studio with a local copy of the service: clear walls from two views, making a room, all three downloads, the downloaded room opened by itself, the list from the property page, and delete. Type check: no errors in the changed files.

## 2026-12-28 - 3D rooms: better light, reflections and surfaces (live)

Branch `propertyos/customer-mode`, merged from `claude/photoreal` (`db7624a6a`) after the customer saw before and after and said yes. Only the render service image changed; the studio was not redeployed.
`walkthrough.py`: sun and stronger daylight through real windows, softer lamps with light thrown on the ceiling, finer light pictures, and Open Image Denoise called from Blender's own library (Cycles does not clean baked light). Pictures are halved in size past a total of 32 million pixels, for phones. `viewer/main.js`: floor reflections, reflections placed from where each larger piece stands, surface detail that catches the light, a soft view outside, and fewer pixels then no floor reflection on a slow device.
Checks: `test_render` 6, `test_server` 8, `test_maker` 10 and `test_aws` 29 pass; none of these covers the look. A furnished test room and a lamp-lit empty room baked locally and looked at; phone size; one view, thumbnail and all six 4K pictures through the same messages the studio sends. Furnished room: 3 min 53 s on 2 cores, page 4.1 MB.
On AWS, before switching: the kept 10 x 10 m room with five pieces, run from the new image under a separate tag, took 4 min 38 s from start to ready (37 s start, 231 s baking) on 8 vCPU, against 2 min 22 s before; page 4.9 MB, opened and looked at.
NOT checked: a press of the button on the live, signed-in site; a real phone; carpet; L-shaped rooms; glass furniture.
Still weak: faint mottling under the window, weak shadow where table legs meet the floor, slightly grey-pink white walls, plain colour outside the window.
Licences for paid pictures (`ASSETS.md`): Poly Haven pieces are CC0 and fine. Pascal's floor and wall pictures, including the starter floor `wood-hungarianparquet10`, have no recorded licence, so they need replacing or written permission before pictures are sold. Cocoon's supplier pieces were not checked.
To go back: in ECR, put the `latest` tag on the image tagged `previous`.
Next: look at a customer's own room made on the live site; fix the weak points above; replace the unlicensed floor before pictures are sold.

## 2026-12-28 - 3D rooms: the bar of views hides itself

Branch `propertyos/customer-mode`. Customer request. In `services/photo-render/viewer`, the bar (Whole room, Step inside, Corner 1 to 4) tucks away 5 seconds after opening, 3 seconds after use, or as soon as the room is touched, and leaves a "Navigation" label; pointing at, tapping or tabbing to the label brings it back. It stays while pointed at or while used by keyboard, and a click meant for the label never also picks a view. Part of each page, so rooms made earlier keep the fixed bar. Ships in the render service image only.
Checks: in Chrome at computer and phone size: hides, opens by hover, tap and keyboard, stays while pointed at, picks a view, hides on touching the room. NOT checked: a real phone, the live site signed in.

## 2026-12-28 - Design screen: the Move view panel hides itself

Branch `propertyos/customer-mode`. The customer meant this panel, not the bar in the 3D room (entry above); the 3D room keeps its own for now. `components/nav-panel.tsx`: the panel tucks away 5 seconds after the room opens, 3 seconds after use, or when the room is pressed, and leaves a "Navigation" label. Pointing at, tapping or tabbing to the label opens it, and so does picking an item. On phones the panel now uses the full width (its top was cut off) and the label sits at the right, clear of the price.
Pascal's tool bar (select, measure, delete, camera) sat unseen behind the panel in customer rooms. New `toolDock` setting on `Editor`, default on, leaves it out there; the professional editor keeps it. Customers can still delete an item from the buttons over it.
Also fixed in both: a mouse resting on the very bottom edge would have opened and closed the panel over and over.
Checks: in a local studio in Chrome at computer and phone size: hides, opens by hover, tap, keyboard and picking an item, stays while in use, a press on the label never moves the view. `customer-nav` tests 17 pass. NOT checked: a real phone, the live site signed in.

## 2026-12-28 - "Make 3D room" always there

Branch `propertyos/customer-mode`. Customer report: no way to make a 3D room, the button only opened finished ones. Cause: for 23 hours after a room was made, "3D walkthrough" became "Open my 3D room". `components/walkthrough.tsx` now always shows "Make 3D room" (it shows progress while one is being made); "Open new 3D room" appears beside it when one finishes and goes once closed; earlier ones are in My 3D rooms.
Checks: local studio with a local copy of the service, in a browser that had already made a room that day: make, progress, ready, open, close, listed in My 3D rooms. NOT checked: the live site signed in, a phone.
Follow-up: the customer still saw no button. Their browser was watching a room finished before `status.json` carried `render`; "done" without it was polled for ever, so "waiting to start" stood where the button belongs (seen in the access logs). That record was repaired, and `walkthrough.tsx` now treats every "done" as finished.

## 2026-12-28 - Cart button moved to the top strip

Branch `propertyos/customer-mode`. Customer request: the cart covered the time and weather at the bottom left. `components/basket.tsx` now sits at the right of the top strip, above the 3D room buttons, and opens over everything.
Checks: local studio in Chrome at computer and phone size: position, opening, removing an item, closing. NOT checked: a real phone, the live site signed in. Still crowded on a phone: the wall buttons, 3D/2D switch and room labels overlap near the top of the room (older).

## 2026-12-28 - Room shapes: L-shapes, chimney breasts and alcoves

Branch `propertyos/customer-mode`, merged from `claude/room-shapes` (`a78786d0d`). Customer request, step 1 of an agreed order (sloping loft ceilings, the AI designer and phone scanning come later and are not approved yet).
"Room size" is now "Room shape and size": rectangle or L-shape, with chimney breasts and alcoves on any main wall and a plan that redraws while typing. Every flat face is its own wall, so it takes its own paint, tiles or picture and has its own price. The shape is kept on the site (`metadata.propertyRoom.shape`); a room without one is a plain rectangle, as before. The outline and names are in `lib/room-shape.ts`, the change to an existing room in `lib/room-resize.ts` (one undo step; finishes, doors, windows, pictures and furniture follow their wall). `components/room-dimensions.tsx` is the screen.
3D rooms: `walkthrough.py` and `viewer/main.js` follow any outline (walls hidden from outside, lamps for each part of an L, nobody walks through walls).
Faults found and fixed on the way:
- The cart read old paint fields, so painted walls, floors and ceilings were not priced. They are now, so some existing totals will go up. The starter floor is not charged.
- Folding the menu away put down the paint brush after about 3 seconds. It stays in hand, shown on a small label with Done, until the customer finishes (`foldsAway` in `editor-layout-v2.tsx`, off for the professional editor).
- Square-on to one wall, the walls beside it could vanish: the cutaway went by look direction alone, which cannot tell for an edge-on wall. `wall-cutout-cache.ts` now also keeps any wall whose inside faces the camera. Shared with the professional editor.
- A room could be sent for its 3D page before every wall was drawn. `photo-bridge.tsx` waits, or asks to try again.
Checks: `bun test lib` in `apps/editor` 293 pass, 2 fail (both `bundled assets licence notice`, about files not touched here); viewer wall tests 214 pass; `test_render` 6, `test_server` 8, `test_maker` 10 pass; type check of the changed screens and what they import, no errors (the full check runs out of memory here). In a local studio at computer size: an L with a chimney breast and an alcove on a furnished room made before this change, faces painted apart, a picture on the chimney breast, resize, back to a rectangle, undo, save and reopen, prices. The dialog at phone size. Draft 3D rooms of the plain room and the L.
NOT checked: the live site signed in; a real phone; painting the floor by clicking; placing a door with the menu folded; dragging furniture into a chimney breast.
Full quality: the L-shaped room baked locally and looked at. On AWS, from the new image under a separate tag, the kept 10 x 10 m room took 3 min 55 s to bake, as before; page 4.9 MB, opened and looked at. An L-shaped room has not been made on AWS. A piece pushed flat against a wall has a black back when seen from behind that wall.
To go back: in ECR, put the `latest` tag on the image tagged `previous`; in Amplify, redeploy `5c739fff3`. Rooms already given a shape would then open with their walls in place but without the shape's names and sizes.
Not built: painting a whole main wall in one click; a picture that wraps round a corner; prices for Make your own designs.
Next: owner tries it on a real room.

## 2026-12-28 - Lofts: sloping ceilings, roof windows and small dormers

Branch `propertyos/customer-mode`, merged from `claude/room-shapes`. Customer request, step 2 ("Build it all"; reading rooms from an iPhone scan comes next).
"Room shape and size" has a Ceiling choice: Flat, Dormer loft (one slope, then flat to a straight wall), Roof window loft (two facing slopes, with or without a flat strip) and One slope. Each low wall has its height (0 when the roof meets the floor). Roof windows and small dormers go in a slope. A plan and a side view redraw while typing.
How it is built: `shape.slopes` and `shape.openings` on the site; the maths and the plain-words checks are in `lib/room-loft.ts`; `lib/room-parts.ts` turns it into nodes marked `metadata.roomPart`. Each slope, roof window and dormer is a Pascal `block`, whose faces take paint. The flat ceiling is cut back by a `floor-opening` drawn on the ceiling, so Pascal keeps it cut. Walls keep their full height and are trimmed by a new optional field, `wall.topProfile` (`wall-geometry.ts` cuts away what is above it), so rooms, saving and undo work as before.
Prices: walls are charged up to the slope, slopes and dormer ceilings as ceiling, dormer sides as wall. Bare plaster is not charged. Furniture too tall for a place is moved out from under the slope, pictures come down, and a door or window that would go through the roof stops the change with a message. Glass and frames take no paint (`isNodeFieldLocked`).
Seen from over the roof, a slope goes with its windows and dormers (`clear-walls.tsx`). 3D rooms: `walkthrough.py` bakes slopes, puts daylight through roof windows and hangs lamps where there is height; nobody walks where there is under 1.75 m.
Checks: `bun test lib` in `apps/editor` 306 pass, 2 fail (`bundled assets licence notice`, a folder that was removed earlier); core `systems`, `lib` and `store`, viewer walls and nodes `block` and `wall` all pass; `test_render`, `test_server` and `test_maker` pass; type check of the changed screens, no errors. In a local studio at computer size: all of the above on a furnished room, painting a slope, a low wall and a dormer apart, undo and redo, back to flat. Draft 3D rooms of a dormer loft, a two-slope loft, a pointed loft with no low walls or flat ceiling, and a plain room.
NOT checked: a real phone; the live site signed in; Make your own on a gable; placing a new door or window under a slope (nothing stops one being placed too high); a slope in an L-shaped room, by eye.

## 2026-12-29 - Make your own: drag designs on the wall

Branch `propertyos/customer-mode`, merged from `claude/room-shapes`. Customer request, for all four design types.
While designing: a "Move on wall" / "Move picture inside" switch, dragging the area, pulling its corners, a guide line at the wall's middle each way, and "Centre on wall". The number boxes follow. It stays on the wall. `lib/design-area.ts` holds the rules, `components/design-maker.tsx` the screen.
In the room: `components/design-mover.tsx` lets a customer drag a placed design along its wall or on to another it fits. It stops at another design. Each move is one undo step (`moveDesign` in `lib/put-design-on-wall.ts`) and uses none of the daily designs. Where the old or new place touches a door or window nothing moves; a message offers to make it again there, which opens the maker already filled in and does use one daily design. When the new one goes on the wall the old one comes off in the same undo step, also after a page refresh (`remadeFor`, kept in the browser). A place wholly inside a window is refused. Escape puts it back.
Also fixed: on a phone the wall drawing in Make your own had no height, and the 3D room buttons sat over the screen.
Checks: `bun test lib` in `apps/editor` 313 pass, 2 fail (`bundled assets licence notice`, a folder removed earlier); type check of the changed screens, no errors. In a local studio in Chrome: every item above except those listed next; the maker by touch at phone width; one drag in the room by touch at computer width.
NOT checked: a real phone; the live site signed in; the "too big for this wall" message by hand; dragging on a loft's gable (a design is trimmed by the roof there, not stopped); how smooth a drag feels, as the test machine has no graphics card (the drag code itself took a few milliseconds a step).
Older behaviour kept: putting a design up from the catalogue still replaces any design it lands on.
To go back: in Amplify, redeploy `da290f92e`.
Next: Import room from an iPhone scan (approved).

## 2026-12-29 - Import room from an iPhone scan

Branch `propertyos/customer-mode`, merged from `claude/import-room`. Customer request, step 3 of "Build it all".
"Import room" on a property page adds a room to it; on the new property page it makes the property. The customer chooses a USDZ or JSON file from any app built on Apple's RoomPlan, sees the plan, sizes, doors and windows and what was simplified, can leave a door or window out, names the room and makes it. The file is read in the browser and never uploaded.
How it is built: `lib/scan-file.ts` reads the file (three's `USDLoader`, loaded only when needed; parts are found by their names). `lib/room-scan.ts` goes round the walls, turns the room straight, squares it off, and writes it in the existing room shape: missing corner, chimney breasts, alcoves, and up to two slopes fitted to the tops of the walls. No new room format. `lib/room-fittings.ts` holds a new room's doors and windows, which `blankRoom` makes as ordinary Pascal ones. `POST /api/customer/properties/[id]/rooms` is new and is on the customer list in `decoratus-customer-auth.ts`. The plan drawing moved from `room-dimensions.tsx` to `room-plan.tsx` so both screens use it.
Refused, with a plain message: scans of more than one room, photo-style scans with no walls marked, other files, and rooms outside the studio's size limits.
Checks: `bun test lib` in `apps/editor` passes but for the two older `bundled assets licence notice` ones; new tests read back made-up rooms turned and a centimetre out (plain, L, two missing corners, chimney breast and alcove, one and two slopes, doors and windows). Type check of the changed screens, no errors. Public sample scans, kept out of the repo: one room saved both as JSON and USDZ came out the same within 3 cm. In a local studio in Chrome at computer and phone size: import into a property and as a new one, leaving a window out, refusals, and three imported rooms opened in the studio with Room shape and size.
NOT checked: a scan by one of our own customers or on a real iPhone; the live site signed in; a 3D room made from an imported room.
Limits: a wall at an angle is squared off; a ceiling sloping more than one way comes in flat with a warning; furniture in the scan is ignored.
To go back: in Amplify, redeploy `24788de54`. Rooms already imported keep working.
Next: owner tries a real scan.

## 2026-12-29 - Handover: building paused at a working MVP

Branch `propertyos/customer-mode`. Owner asked to wrap up until supplier models and leads arrive. Added "START HERE" at the top of this log and brought `PROPERTYOS_CUSTOMER_MODE.md` up to date; it still described the first day's plan. Documents only: no code change, no deployment.
Checked on AWS: live deployment `wb5tkzs737` SUCCEEDED at `450bec566`; no render tasks running; no test task definitions left; service images are `latest` and `previous` only.
Next: see "START HERE".

## 2027-01-01 - Plan: ready-made designs, auto fit, auto design and catalogue tagging (nothing built)

Branch `propertyos/customer-mode`. Research and planning with the owner. Document only: no app code, database, catalogue or deployment changed.

### What the owner wants
- A third catalogue layer beside finishes and single items: complete designs (TV feature walls, fitted wardrobes, panelling, ceilings, partitions, kitchens, later whole-room packages).
- The customer picks one, it fits their room by itself, they change its finishes from our supplier catalogue, and the basket prices it.
- Auto design: the customer picks a room, style and budget, and the room is filled with a matching set from our catalogue only. Then the same, room by room, for a whole property.

### Decision recommended to the owner
Keep Pascal and build this inside it. Outside SketchUp design libraries were reviewed: they need desktop SketchUp, and an export keeps the shape at one size but loses the resizing. They may still be a source of commissioned designs. No licensed design files go in this repository, which is public.

### Auto fit without stretching
Use Pascal's design recipes (`procedural-item`, `packages/core/src/procedural-items/recipe.ts`): JSON saved inside the room, with sizes, rules, repeated parts and paintable parts. Every design states four kinds of rule:
- Fixed: never changes size (slat section, handle, TV recess).
- Repeated: counted to fit (slats, doors, shelves).
- Trimmed: cut to length (backing board, rails, end fillers).
- Refused: limits outside which the design says it does not fit.

Checked with two trial recipes run through Pascal's own evaluator in a throwaway copy, 2.45 m high. They are not in the repository.

| Design | Width | Result |
|---|---|---|
| Slatted TV wall | 2.40 / 3.00 / 3.65 m | 41 / 51 / 62 slats, each still 40 mm; TV panel unchanged |
| Fitted wardrobe | 1.80 / 2.40 / 3.37 m | 4 / 5 / 7 doors, 447 / 477 / 478 mm wide |

Recipe limits: 16 settings, 8 finish groups, 64 parts, 24 KB. A whole room is a set of designs, not one recipe. Ordinary GLB models are never stretched to fit: another size is another product.

### Auto design and filling a room
1. Customer picks room type, style and budget.
2. AI chooses a matching set from published, tagged products only.
3. Fixed rules, not AI, place everything at real size, clear of doors, windows and walkways.
4. Customer swaps pieces within the same style; the basket follows.

Pascal already has `furnish_room` (`packages/core/src/agent-operations/furnish-room.ts`): layouts for 9 room types that keep clear of doors and other items. It asks for Pascal's own model ids, which the studio removed, so it must choose by product type from Cocoon instead. Pascal can also send a floor-plan picture to an AI for walls and rooms, but it returns no doors or windows. Import room (iPhone scan) stays the better way in. Neither is connected to the customer studio.

### Tagging the catalogue needs
Product type, room types, styles, collection, main colours and materials, price level, placement (against a wall, free-standing, corner, wall-hung, ceiling), space to keep clear, and what it pairs with. Pick-lists, not free typing. Each style also needs a style recipe: its palette and what a finished room of each type should contain. Start with three styles and about 50 products.

### Catalogue today
The public Cocoon list was read on 1 January 2027: 16 models and 10 finishes, no sale price on any of them, 7 models with no tags, and no style, collection or room-type fields.

### Gaps on the studio side (this repository)
1. `lib/basket.ts` lists only `item` nodes, so cabinets, shelves and recipes are not priced.
2. `lib/studio-prices.ts` holds two test prices and placeholder fitting rates. The basket does not read the `salePence` Cocoon already sends.
3. Nothing fits a recipe to a chosen wall, clear of its doors and windows.
4. No material list: parts to packs, waste and fitting time.
5. No Designs tab in the brochure, which was built for paint and items.
6. Wall finish scripts are not usable by customers: `/api/artifacts` is not in `customerPathAllowed`, and the files go to local disk. Recipes avoid both.

### Contract for the Cocoon work
- The studio accepts only `version: 1` of `/api/catalogue/manifest`. New fields are optional additions inside each entry; existing fields and ids do not change.
- Changing a tag must not change a product's id, because saved rooms refer to it.
- Ready-made designs and style recipes come from new addresses, not inside the existing list.
- Trade prices, licence notes and supplier contacts stay private.

Checks: existing tests run in a throwaway copy: core `procedural-items` 250 pass; `geometry-script` 68 pass, 2 skipped; nodes `cabinet`, `procedural-item` and `shelf` 976 pass, 1 skipped; studio basket, cart, brochure and catalogue 31 pass. Two plug-ins that could not be downloaded there were left out.
NOT checked: a recipe in the live studio or a 3D room, on a tablet, or signed in as a customer; real prices.
Next: the Cocoon developer adds the tagging, the upload changes and the file check. Then, on the owner's go, a proof of concept here: one TV feature wall and one fitted wardrobe, using real products.

## 2027-01-01 · claude/auto-design to propertyos/customer-mode · ready-made designs, room filling and real prices · base 1cf3ce15

The owner gave the go to build. This is the studio half; Cocoon's is `propertyos-core` `049b048`, described in its `AUTO_DESIGN_CONTRACT.md`.

### What was built
- **Designs tab** in the catalogue, shown once Cocoon publishes a design. Each wall is listed with the size and price the design would have there, or the reason it does not fit. Designs without a picture are drawn from their own parts.
- **Fitting.** A design is made to the widest clear part of the wall, clear of doors, windows (also round the corner for a deep one), pictures, other designs and furniture. Parts are added or trimmed, never stretched. Outside its allowed sizes it is refused. Changing the room size makes it again, or stops with the reason.
- **Pricing.** Parts are counted, waste added, whole packs bought, VAT added where the price excludes it, then fitting. Anything missing makes it "Price on request". A finish keeps the price only when all the finishes offered cost the same. Products now use Cocoon's price when it is for one and says whether VAT is in it.
- **Design my room.** Room type, style and budget give a plan with prices first; nothing changes until the customer puts it in, and it is one undo step. It uses only products Cocoon marks `fillable`, says what it left out and why, and never goes over the budget. Rules only: no AI service, no running cost.
- **Put right on the way:** the catalogue opened underneath the side panel, and "reset room" would have left designs behind.

### Decisions
- `GET /api/studio-catalogue` carries designs and styles too, so no new customer address was needed. If Cocoon does not publish them yet, the studio is as before.
- A placed design keeps its own drawing and `metadata.readyDesign` `{id, version}`. If Cocoon publishes a newer version, the placed one stays but becomes "Price on request".
- Customers cannot move, resize or repaint a placed design by hand, only make it again.
- A fitting rate by the day is charged as eight hours. Fitting rates are taken as what the customer pays; Cocoon does not say whether VAT is in them.

### To know when drawing a design
Pascal repeats any one part 64 times at most. Slats at 60 mm centres need two per repeat above about 3.9 m; the example does this. Only designs that stand against a wall can be placed so far: ceilings and free-standing partitions say our team places them.

### Checks
- New and changed tests pass: `design-fit`, `auto-room`, `room-finishes`, `studio-catalogue`, `basket`, `brochure-model`, `room-reset`. All of `bun test lib proxy.test.ts`: 361 pass, 7 fail; the same 7 fail without this work in the same test copy.
- Type check clean on this app's own files. Production build completes in a test copy with Google's fonts replaced, because that network blocks them.
- In Chrome against a stand-in Cocoon with five real models: designed a living room, saved and reopened it, put the TV wall up beside a door, changed its finish, changed the room size twice. Quote and basket agreed (2,842.46, then 4,150.46 pounds with the wall at 1,308.00, checked by hand). Desktop and phone sizes looked at.

### Not checked
The live site, a signed-in customer, a real phone, a 3D room of a placed design, the real Cocoon API (its migration is not applied), real products and prices. The example designs and all prices used here are stand-ins. Fitting a finish still uses the placeholder rates in `lib/studio-prices.ts`.

### Next
1. AWS sign-in by the owner and the catalogue migration login; back up, then apply Cocoon's migration and deploy its private preview.
2. In Cocoon: check every file, approve tags, enter prices and fitting rates, publish one TV wall and one wardrobe made from real products.
3. Deploy this branch to `propertyos-studio`, then make one 3D room with a design in it. To go back, redeploy `450bec566`.

## 2027-01-01 · claude/auto-design to propertyos/customer-mode · features, and a feature in every room design · base 1668b2a4

The owner settled the words: a design is a whole room, and one fitted thing is a feature. Renamed now, before any of it is live.

### Renamed
- Ready-made designs are features: files, types, the Features tab, `metadata.feature` on a placed one, and `features` in `/api/studio-catalogue`. They come from Cocoon's `/api/catalogue/features`. What Cocoon says about a product is `roomFacts` (was `design`).
- Customers' picture designs are artwork, in the code and on screen.
- **Kept, because live data or the render service use them:** the address `/api/designs`, ids starting `design-`, the tables `customer_designs` and `customer_design_access`, the cookie, and everything in `services/photo-render`. The list from `GET /api/designs` is now `artworks`; a page left open across the release needs a reload to use Make your own.

### Design my room now includes a feature
- With a style chosen it adds the best matching feature: right room and style, the kind that suits the room most (TV wall for a living room, wardrobe for a bedroom), then the finish the style prefers. It is fitted to the widest wall that works, priced, and the furniture goes round it.
- A TV wall replaces the TV unit and the sofa faces it. A fitted wardrobe replaces a free-standing one.
- It is kept only if all the furniture the room cannot do without still goes in, and inside the budget. Otherwise the furniture stays, and the plan says why the feature was left out.
- One per room, never where there is one already. The customer can untick it. Kitchens, partitions and ceilings are not picked automatically.
- Cocoon has a new kind, `tv_wall`. Rules only, no AI.

### Checks
- `bun test lib proxy.test.ts`: 367 pass, 7 fail; the same 7 fail without this work in the same test copy. New tests cover facing, budget, missing prices, style and room tags, a bedroom, and not adding a second. Type check clean on this app's own files. Production build completes in a test copy with Google's fonts replaced.
- In Chrome against a stand-in Cocoon: designed a living room with a walnut TV wall, sofa facing it. Plan and basket both 4,336.46 pounds. All four walls, the Features tab and the basket looked at.

### Not checked
The live site, a signed-in customer, a real phone, a 3D room with a feature in it, Make your own on screen after its rename (its tests pass), the real Cocoon. Products and prices are stand-ins.

### Next
As in the entry before: Cocoon's database update, its private preview, real products and prices, then this release. To go back, redeploy `450bec566`.

## 2027-01-01 · released: studio 01bfb20c, Cocoon 78ccce1

On the owner's go. The owner ran Cocoon's database update; then Cocoon was deployed to its private preview (`5g9t4nzht6`) and this app to production (`jjukly2cxn`). Both SUCCEEDED.

Checked live: Cocoon's styles and features lists answer, empty as expected, which proves the new tables are there and readable; a product keeps its id and now carries `roomFacts`; Cocoon's private page and API still need the owner's sign-in; the studio address still leads to sign-in; its catalogue API refuses a visitor; no errors in either runtime log just after release.
NOT checked: anything behind a sign-in, on a real phone, or a 3D room with a feature.
To go back: redeploy `450bec566` here and `276a51a` for Cocoon. The database update only added tables, so it can stay.
Next: in Cocoon press "Check every file", approve tags, enter prices and fitting rates, publish a style and a first real feature.

## 2027-01-01 · after the release: decisions and handover · no code change

- Words settled by the owner: style, feature, design, artwork (see START HERE).
- Supplier files need textures, exact sizes and finishes, prices with the VAT basis, and written permission to show them on a customer website. Check size, materials, file weight and rights before publishing any.
- A handover was written for the Cocoon developer. Only one of us edits a repository at a time.
- Open jobs for Cocoon are in its own private log.

## 2027-01-02 · propertyos/customer-mode · no made-up prices

The owner agreed to take the placeholder prices off the live studio. `lib/studio-prices.ts` held invented rates for walls, ceilings and floors and two invented furniture prices. The furniture prices are gone and each rate is now `null`, which reads "Price on request". A total never passes for the whole price: it says "Price on request" when nothing in it has a price, or "£899.00 + 1 on request" when some do. Design my room does the same, and with a budget set it leaves out finishes with no price.

To charge for fitting, put the owner's real rates, VAT included and in pence per m², in `SERVICE_RATES_PENCE_PER_M2`.

Checks: `bun test lib proxy.test.ts`, with only the failures that were there before; Biome clean and no type errors in the changed files. NOT checked: the basket on the live site, signed in.
Live: deployment `qla17pfi9x` of `0812908d` SUCCEEDED and the health check answers. To go back, redeploy `01bfb20c`.

## 2027-01-02 · propertyos/customer-mode · press and drag to move furniture

The owner found moving furniture erratic beside other room planners. Measured here: pressing on a piece and dragging turned the camera and drew a select box, and the piece never moved. It only moved by Pascal's click, carry, click, which let it leave the room and drew a grid, measurements and a warning.

Now, in the customer room only:
- `FurnitureMover` takes the press before the camera or Pascal, as `ArtworkMover` does. The piece follows the pointer or finger, stays in the room, goes flat to a wall within 12 cm and turns red where something stands or a door needs the space. Let go on red, it goes to the last clear place. Small things go on and off tables. The room is written once, as one undo step; Escape cancels. Going on or off a table is written by Pascal's own `createPlacementFamilyGesture`.
- Pointing at or over a wall means the foot of that wall. Without that, pieces jumped about near the horizon.
- `Editor` has a new opt-in prop `plainCanvas`: no placing grid, no room name pill, no drag-to-select box. The professional editor is unchanged.
- The room fills the screen on opening (`roomFillDistance`). The opening view had never been applied: the viewer swaps its camera just after the first render, and the view was set on the old one.
- The Navigation panel folds away while a piece is being dragged.

Checks, in a browser on a local copy: drag to walls, over another piece, above the horizon; on, along and off a table; undo of each; click only selects; reopened after saving; a finger at phone size; empty space still turns the view; placing from the catalogue. 15 new tests; `bun test lib proxy.test.ts` has only the failures it had before; editor component tests, types and Biome clean.
NOT checked: how smooth it is on a real computer or phone (no graphics card here), L-shaped rooms and lofts in the browser (tests only), dragging an artwork again after this change.
Live on the owner's yes: deployment `s0pupi4m2v` of `7967618f` SUCCEEDED and the health check answers. Not yet seen signed in on the live site. To go back, redeploy `0812908d`.

## 2027-01-02 · propertyos/customer-mode · where things can go

Cocoon now lists the places a product may go (`places`, additive). In the customer room:
- `lib/places.ts` turns a product for another of its places (same id, so the same price). When there is a choice, the "Placing" label offers Wall, Ceiling, or Floor or table.
- Our own paints and finishes are refused on a surface they are not for, with a short note. `setPaintSurfaceGuard` in the editor package is the hook; nothing sets it in the professional editor. Erasing, skirting, doors, furniture, sloped ceilings and Pascal's own library are not limited.
- Fill my room tries the usual place, then the others, and stands table lamps and ornaments on tables, one to a table. They are optional extras when a style does not ask for them. An existing table with no top height given is taken to be flat at its full height, except desks, TV units and cabinets.
- Dragging follows Cocoon on what may go on a table; the size rule is only for products that do not say.

Two older faults fixed on the way:
- Items hung from a ceiling by hand were upside down: the surface pose turned them to face down. `itemSurfacePose` now hangs them plumb below the ceiling. Shallow fixtures (15 cm or less) keep Pascal's rule unless `asset.hangs` is set (new, optional), which the studio sets for Cocoon products.
- The Move item buttons did nothing to things placed on a wall or ceiling by hand, as the surface they are fixed to put them back.

Checks: `bun test lib proxy.test.ts` 389 pass, 8 fail (all failing before); core pose, intent and agent-operation tests pass but for 3 that need a model file absent from the test copy; 226 item tests and 2304 editor tests pass; no type errors, Biome clean. In a browser on a local copy: a light on the ceiling and on a wall, moved and spun; a lamp on a table by hand and by Fill my room; wallpaper refused on the floor and taken on a wall; mosaic on both; the label at phone size.
NOT checked: real products with several places (none are published yet), a real graphics card or phone.
NOT included: Make your own artworks still go on walls only. Printing on a floor from a customer's picture is a separate job.
NOT deployed: waiting for the owner. Cocoon first, then the studio; each works without the other.

## 2027-01-02 · propertyos/customer-mode · LATER: fitted pieces that work in most spaces

Live first: `9fa1bde` went out on the owner's yes, deployment `xutpdz9p1f` SUCCEEDED. Not yet seen signed in on the live site. To go back, redeploy `7967618f`.

Owner's decision: park this and come back to it. Notes only, nothing here is built. Today a fitted feature is rebuilt to its wall by its recipe (fixed parts stay, runs grow, repeats are added), and whole products are never stretched. Still needed for it to work without fuss in most rooms:

1. **Collection tagging.** Units that belong together need a shared collection, door style and finish, plus their role (base, drawer, sink, oven, corner, tall, filler, end panel), width, and what they may stand next to. The `collection` tag exists; the roles and the rules between units do not.
2. **Choosing units from a range.** Fill a run from the sizes a supplier makes: must-haves first, then the best fit with the fewest fillers, one worktop and plinth along the run, one door style, one total. The customer can swap a unit and the rest refits.
3. **Pull-outs as gap fillers.** Spice, bottle and tray pull-outs (150, 200, 300 mm) before blank fillers; a pair either side of the oven or hob where there is room; never tight in a corner; a filler only under 150 mm.
4. **Corners, angles and slopes.** Corner unit first with clearance beside it, then outwards along each wall. Angled walls (bays) as separate runs joined by a shaped filler. Units step down under a loft slope and stop where none fits. Curved walls go to a person for a quote.
5. **Order of work.** Wardrobes first (a plain run, no water, gas or ovens), then straight kitchen walls, corners, slopes. Kitchens stay out of Fill my room until then.
6. **Needs from the owner:** a real supplier range with sizes and prices.

Also for later: a style with several colour combinations, and colours that choose furniture as well as walls and ceiling (today only style and materials choose furniture). The "Courtyard at Dusk" TV wall made today is a fixed 3.2 m model; as a recipe its arches would keep their shape while slats, bench and mosaic run to length. It and its coffee table are trial files, in neither Cocoon nor this repository.

## 2027-01-02 · propertyos/customer-mode · change colours, and kitchens in Design my room

- Picking a piece offers **Change colours**: each part its model names (`slot_…`) with our own finishes for furniture, the ones that suit it first, and "change all the same". `lib/item-colours.ts`, `components/item-colours.tsx`.
- Design my room knows an open plan kitchen and living room. The kitchen run goes at one end, the island a metre from it, stools on its far side, and the sofa along a side wall at the other end. A separate kitchen puts its tall units beside the run or across from it.
- Wall lights go one to each side of the sofa or bed.
- Fixed: Design my room never changed the floor. It painted the slab, which Pascal works out again; it now sets the room's own floor finish, as painting by hand does.

Checks: 20 room recipes at 36 room sizes laid out from a real range of 110 products, read back as plans; 390 library tests pass, 1 fails (failed before); no type errors, Biome clean. In a browser on a local copy: living rooms, a bedroom and a kitchen filled, a sofa recoloured.
NOT checked: open plan in a browser (layout tests only), a real phone or graphics card.
NOT deployed: waiting for the owner.
