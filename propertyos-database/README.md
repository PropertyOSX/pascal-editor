# PropertyOS customer database — v1

Status: proposed initial PostgreSQL migration, tested locally against an isolated
PostgreSQL runtime; not deployed to AWS and not wired to the current editor.

## Scope

One durable database for customer registration/sign-in linkage, branded project
access, room onboarding, configurator saves, rename, reopen, version history and
native scene events. No payment, supplier, contractor, quoting or management
tables yet. No password, token, card number, CVV, or private key is stored here.

Target the full PostgreSQL dialect (e.g. RDS for PostgreSQL or Aurora PostgreSQL),
not an assumed-compatible subset. Confirm the specific AWS database product,
engine version, cost, region, network access and backup policy before provisioning.
Schema v1 requires PostgreSQL 14+ syntax/features; validate on the exact chosen
engine/version before deploying. AWS resource creation is not part of this change.

## Data model

| Table | Purpose |
| --- | --- |
| organizations | Individual brand / organizational scope |
| accounts | Stable PropertyOS account and minimal customer profile |
| auth_identities | Verified external identity provider issuer + subject -> account |
| organization_memberships | Explicit active/suspended customer access to a brand |
| projects | One property project, owned by one account inside one organization |
| rooms | One row per room: stable Pascal scene ID, numbered position, dimensions, label, current revision |
| room_revisions | Immutable full native scene JSON, version, author, byte count, node count and graph hash |
| scene_events | Ordered native event stream pointing at stored scene revisions |

```mermaid
erDiagram
  ACCOUNTS ||--o{ AUTH_IDENTITIES : identifies
  ACCOUNTS ||--o{ ORGANIZATION_MEMBERSHIPS : joins
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERSHIPS : contains
  ORGANIZATION_MEMBERSHIPS ||--o{ PROJECTS : owns
  PROJECTS ||--o{ ROOMS : contains
  ROOMS ||--|{ ROOM_REVISIONS : versions
  ROOM_REVISIONS ||--o{ SCENE_EVENTS : emits
```

A single account may belong to multiple brands, but requests are restricted to
one authorized organization and the customer's own projects. Two customers
within the same brand cannot see each other's rooms. No sharing/invitations or
staff access is implied by this customer policy. Those need explicit future
roles and policies. A project can contain up to 100 numbered rooms. Store the
measured **clear** width, length and height in metres. The common onboarding
height is an input copied to each room, not a second independent dimension source.
The native scene is the authority for geometry; the relational dimensions are the
immutable initial customer footprint/camera bounds for v1.

The room ID is the native Pascal scene ID. Room name changes must not replace
the ID. The current revision pointer references an existing stored revision and
is transactionally checked. Revisions are append-only through the runtime role.
Materials, wall-face slots, floor/ceiling finishes, furniture, fixtures,
openings, transforms, collections, plugins and scene node IDs belong in the
full Pascal graph — do not introduce another competing configuration format.
Use a private object store for textures, GLB models, thumbnails and future
rendered stills; store object keys, not expiring signed links or binary blobs.
Only a server-verified room/project/organization match permits access to an
object key. Provider credentials never go in scenes.

## Login and request boundary

The existing single-owner staging password/Decoratus verification path is not
a customer authentication system. Use an actual managed identity provider
(either the existing Amplify auth integration after multi-user verification, or
a separately configured customer identity provider). The provider handles
registration, password hashing, recovery, MFA, token expiry and sign-out.
This schema stores a durable account mapping, not authentication secrets.

1. Backend verifies the provider session/token signature, trusted issuer,
   audience/client, expiry and relevant verification claims. Resolve the
   immutable (issuer, subject) pair to an account. Never identify or link
   accounts solely by email. New identity and membership enrolment is a single
   transaction using the identity-service role. A repeated sign-in uses the
   same identity mapping; handle unique collisions and retry safely.
2. Verify the account is enabled and the active organization's customer
   membership is active. The organization is determined from a trusted brand
   configuration plus verified membership, not accepted solely from a client
   parameter. Seed/approve organizations separately.
3. The trusted API starts a transaction via its customer-runtime connection,
   setting both contexts with parameterized values before any customer query:

   ```sql
   BEGIN;
   SELECT set_config('propertyos.account_id', $1::text, true);
   SELECT set_config('propertyos.organization_id', $2::text, true);
   -- application queries here
   COMMIT;
   ```

   Bind parameters using the PostgreSQL driver, validate UUIDs, use only
   parameterized queries, and commit/rollback on the same checked-out
   connection. With transaction pooling the connection must remain assigned
   through commit. Never use session-scoped settings, never let a request
   specify SQL or set these values, and never expose DB credentials to the
   browser. Missing context denies access; RLS is a second line of defence
   for the already authenticated API, not a token verifier or sandbox for
   arbitrary SQL.
4. RLS limits organizations/memberships, projects, rooms, history and events.
   Suspended membership or disabled account removes project access. No
   runtime account reassignment, hard deletion, identity linking, structure
   dimension updates, or revision/event edits.

The migration creates two NOLOGIN PostgreSQL group roles, not IAM roles or
passwords. Use distinct least-privilege server principals for
`propertyos_customer_api` and `propertyos_identity_service`; grant each
principal only its respective role. Do not grant either role the other's
membership, schema ownership, privileges to create roles, or BYPASSRLS.
Use separate migration credentials (table owner); owners intentionally bypass
RLS for organization seeds, controlled maintenance, account suspension and
future retention/deletion work. Do not run the app as the migration/table
owner or a superuser. Keep DB network access private and transport encrypted.
The identity-service role can enrol eligible organizations and read account
identity metadata, but cannot read or write rooms or projects. It is a trusted
backend only. Database role membership, secret delivery and AWS networking
remain deployment tasks, not implied by creation of this schema.

## Native Pascal adapter work

The existing `SceneStore` in packages/mcp/src/storage/types.ts declares
`sqlite | supabase`; the factory currently creates the SQLite implementation.
This migration does not change either. Implement a PostgreSQL adapter that
extends that backend union and satisfies the relevant native save/load/list/
rename/version/event/status contracts. Route customer APIs through the
authenticated per-request transaction (do not use a global admin store to
read a customer's scene just because the route contains its ID).

| Existing contract | Adapter mapping |
| --- | --- |
| SceneMeta.id | rooms.id |
| SceneMeta.projectId | rooms.project_id |
| SceneMeta.name | rooms.name |
| SceneMeta.ownerId | projects.owner_account_id as a UUID string |
| SceneMeta.version | rooms.current_version |
| SceneMeta.graphHash / sizeBytes / nodeCount | current room_revisions row |
| SceneWithGraph.graph | room_revisions.graph_json, parsed with native graph validator |
| SceneEvent.eventId | scene_events.event_id (verify safe integer conversion at JS boundary) |
| SceneEvent.graph | joined room_revisions.graph_json for exact saved version |
| SceneMeta.thumbnailUrl | access-checked short-lived URL from rooms.thumbnail_object_key |

- **Onboard:** validate the existing propertyInput (1–100 rooms, positive finite
  dimensions). Within one transaction, insert a project, one room per native
  blankRoom graph, and initial version 1 for each. Roll back the entire
  property if any room fails. Use native schema/reconciliation tests; database
  checks do not replace graph and physical dimension validation in code.
- **List and reopen:** list the caller's projects and rooms via RLS, fetch the
  current revision by (room ID, version), validate/parse it. Never use a
  user-supplied owner ID as authorization. Lists should omit graph JSON until
  a specific room is opened.
- **Save:** lock only the requested room row (SELECT ... FOR UPDATE) under
  authenticated context in a transaction. Require the expected current
  version and, when provided, exact graph hash to match; return the native
  version-conflict error otherwise. Validate using the native graph schema,
  permitted customer operations, clear dimensions, maximum size, existing
  wipe guard and asset allowlist. Serialize using JSON.stringify exactly once,
  compute SHA-256 of those UTF-8 bytes; send the serialized text as a parameter
  cast to json (not a driver-reserialized object). Insert version N+1, update
  the current pointer and timestamp guarded by current_version = N, and append
  any event in the same transaction. Update the parent project's updated_at
  when appropriate. Roll back on mismatch, never silently overwrite.
  The full native graph is retained; json rather than jsonb preserves hash
  stability across save/load. node_count is validated by the adapter.
- **Rename:** preserve scene ID, insert a new revision using the prior graph
  (consistent with the existing SQLite store's version increment), update
  room name/current pointer atomically. A stale rename is a conflict.
- **Event stream:** use the room/event cursor index; join immutable revision
  data to supply the native graph. Validate that the append event graph
  exactly matches the stored version. Confirm all native browser/MCP event
  paths satisfy this invariant; if not, preserve native event payloads
  via a separately migrated column rather than silently changing semantics.
  Do not rely on a connection-local or process-local stream for durability.
- **Drafts:** v1 follows the current SQLite behaviour (each successful
  graph save increments the version). Native in-place draft semantics aren't
  implemented by this SQL. If required, implement a separate draft record and
  explicit graph-hash comparison before changing version semantics. Do not
  mutate historical checkpoints or reuse versions.
- **Deletion/sharing:** hard deletion and public share routes are deliberately
  excluded from customer runtime. Customer projects can be archived. Preserve
  existing standalone professional mode separately; authorize every raw
  scene/event/share/artifact endpoint before public release. Implement a
  controlled retention/DSAR deletion path (including object cleanup) later.
  No demo SQLite ownerless records should be imported by default; import only
  after mapping them to confirmed accounts, brands and authorized projects.

## Growth without rebuilding the core

Add tables in later migrations; use current IDs and explicit foreign keys.
These are planned extension points, **not implemented tables**:

| Future domain | Links |
| --- | --- |
| Catalogue and pricing | organizations; stable product/SKU and versioned material/asset references in the room graph |
| Quotes / estimate line items | project ID, immutable room revision, catalogue item/price snapshot |
| Orders and invoices | project ID, accepted quote/version, currency and integer minor units |
| Payments and refunds | invoice/order ID, provider references, amount/currency/status, unique idempotency key and verified webhook event IDs; no card data |
| Project documents / render gallery | project ID, optional room/revision, object-store key, upload owner, media metadata |
| Contractor/designer access | explicit assignments, role-specific grants and policies; not implicit membership |
| Notifications and audit trail | account ID, organization ID, project ID, event type and timestamps |

Commercial quotes and payments must remain independent of an editable room;
changing a finish after a quote or payment must not retroactively alter the
historical financial record. Use separate price snapshots and an append-only
transaction/event-ledger approach when that functionality is added. Never
store PAN/CVV or payment credentials; use a payment provider's hosted/tokenized
flow and verify webhook signatures and idempotency.

## Applying and validating

Use a disposable PostgreSQL database on the chosen target version first. The
migration principal must be able to create the application group roles.
Migration is one-time and transactional; the test database and role names
must be unused. Do not run this against an existing production database.

```sh
psql -X -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" -f 001_customer.sql
psql -X -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" -f 001_customer.test.sql
```

The integration SQL seeds fake accounts and brands, checks login-role isolation,
owner/brand access, scene hash, revision FK, room independence, stale-version
update guard, structural write denial, history immutability, and member suspension;
it rolls back every fixture. Run it as the migration owner (able to SET ROLE
to both group roles on that disposable instance). Tests validate SQL behaviour,
not live identity integration, native editor round-trip or AWS connection
pooling. Record target engine/version results, test simultaneous updates on
separate connections, real provider sessions, actual native scene fixtures,
revocation, object authorization, backup/restore and full end-to-end
customer isolation before opening Studio to customers.

The migration, with test fixtures, was executed successfully on a disposable
PGlite 0.6.3 PostgreSQL 19 WASM runtime. Full managed-target validation, AWS
deployment, adapter implementation and actual user sign-ins are still pending.
