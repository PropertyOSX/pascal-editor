# PropertyOS development log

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
