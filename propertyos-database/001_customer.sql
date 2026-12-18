-- PropertyOS Customer Studio v1. PostgreSQL 14+; apply once to an empty database.
-- Migration principal must be separate from the two application roles.
BEGIN;

CREATE ROLE propertyos_customer_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE propertyos_identity_service NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

CREATE SCHEMA propertyos;
REVOKE ALL ON SCHEMA propertyos FROM PUBLIC;
GRANT USAGE ON SCHEMA propertyos TO propertyos_customer_api, propertyos_identity_service;

CREATE TABLE propertyos.organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
    customer_signup_enabled boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE propertyos.accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name text CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
    contact_email text CHECK (length(contact_email) BETWEEN 3 AND 320),
    disabled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The identity provider manages passwords, recovery, MFA and sessions.
-- The verified issuer/subject pair, not an email address, identifies the login.
CREATE TABLE propertyos.auth_identities (
    issuer text NOT NULL CHECK (length(issuer) BETWEEN 1 AND 512),
    subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 512),
    account_id uuid NOT NULL REFERENCES propertyos.accounts(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issuer, subject)
);
CREATE INDEX auth_identities_account_idx ON propertyos.auth_identities(account_id);

CREATE TABLE propertyos.organization_memberships (
    organization_id uuid NOT NULL REFERENCES propertyos.organizations(id) ON DELETE RESTRICT,
    account_id uuid NOT NULL REFERENCES propertyos.accounts(id) ON DELETE RESTRICT,
    role text NOT NULL DEFAULT 'customer' CHECK (role = 'customer'),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, account_id)
);
CREATE INDEX organization_memberships_account_idx ON propertyos.organization_memberships(account_id);

-- Preserve Pascal's existing property-<uuid> and slug-safe scene IDs.
CREATE TABLE propertyos.projects (
    id text PRIMARY KEY DEFAULT ('property-' || gen_random_uuid()::text)
        CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
    organization_id uuid NOT NULL,
    owner_account_id uuid NOT NULL,
    name text NOT NULL DEFAULT 'My property' CHECK (length(btrim(name)) BETWEEN 1 AND 200),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, owner_account_id)
        REFERENCES propertyos.organization_memberships(organization_id, account_id) ON DELETE RESTRICT
);
CREATE INDEX projects_owner_updated_idx
    ON propertyos.projects(organization_id, owner_account_id, updated_at DESC);

-- Room id is the native Pascal scene id; dimensions describe the measured
-- finished interior, not wall axes/storey-plane geometry.
CREATE TABLE propertyos.rooms (
    id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
    project_id text NOT NULL REFERENCES propertyos.projects(id) ON DELETE RESTRICT,
    room_number integer NOT NULL CHECK (room_number BETWEEN 1 AND 100),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
    width_m double precision NOT NULL CHECK (width_m > 0 AND width_m < 'Infinity'::double precision),
    length_m double precision NOT NULL CHECK (length_m > 0 AND length_m < 'Infinity'::double precision),
    clear_height_m double precision NOT NULL CHECK (clear_height_m > 0 AND clear_height_m < 'Infinity'::double precision),
    current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
    thumbnail_object_key text CHECK (length(thumbnail_object_key) BETWEEN 1 AND 1024),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_id, room_number)
);
CREATE INDEX rooms_project_updated_idx ON propertyos.rooms(project_id, updated_at DESC);

-- Use json rather than jsonb to preserve the serialized graph's key order and
-- exact UTF-8 text for Pascal's SHA-256 optimistic concurrency contract.
-- The latest revision is authoritative; rooms contains no duplicate graph.
CREATE TABLE propertyos.room_revisions (
    room_id text NOT NULL REFERENCES propertyos.rooms(id) ON DELETE RESTRICT,
    version integer NOT NULL CHECK (version >= 1),
    graph_json json NOT NULL,
    graph_hash text NOT NULL CHECK (
        graph_hash ~ '^[0-9a-f]{64}$'
        AND graph_hash = encode(sha256(convert_to(graph_json::text, 'UTF8')), 'hex')
    ),
    size_bytes integer GENERATED ALWAYS AS (octet_length(graph_json::text)) STORED,
    node_count integer NOT NULL CHECK (node_count >= 0),
    author_account_id uuid NOT NULL REFERENCES propertyos.accounts(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, version),
    CHECK (size_bytes <= 10485760),
    CHECK ((json_typeof(graph_json) = 'object'
        AND json_typeof(graph_json -> 'nodes') = 'object'
        AND json_typeof(graph_json -> 'rootNodeIds') = 'array') IS TRUE)
);

-- The initial room + its revision must commit together; dangling current
-- versions are prevented even if the application makes a mistake.
ALTER TABLE propertyos.rooms ADD CONSTRAINT room_current_revision_fk
    FOREIGN KEY (id, current_version)
    REFERENCES propertyos.room_revisions(room_id, version)
    DEFERRABLE INITIALLY DEFERRED;

-- Native scene event cursor. Events refer to the exact saved revision instead
-- of storing another full copy of that graph. Adapter verifies graph identity.
CREATE TABLE propertyos.scene_events (
    event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id text NOT NULL,
    version integer NOT NULL,
    kind text NOT NULL CHECK (length(btrim(kind)) BETWEEN 1 AND 100),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (room_id, version)
        REFERENCES propertyos.room_revisions(room_id, version) ON DELETE RESTRICT
);
CREATE INDEX scene_events_room_cursor_idx ON propertyos.scene_events(room_id, event_id);

-- Context is set transaction-locally by the trusted API after verifying a
-- provider session and resolving its identity. It is never a browser input.
CREATE FUNCTION propertyos.request_account_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT NULLIF(current_setting('propertyos.account_id', true), '')::uuid $$;
CREATE FUNCTION propertyos.request_organization_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT NULLIF(current_setting('propertyos.organization_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION propertyos.request_account_id(), propertyos.request_organization_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION propertyos.request_account_id(), propertyos.request_organization_id()
    TO propertyos_customer_api;

ALTER TABLE propertyos.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.auth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.room_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE propertyos.scene_events ENABLE ROW LEVEL SECURITY;

-- The schema/table owner is a dedicated maintenance principal, never the app.
-- Identity-service credentials are separate and only used by the login/enrolment backend.
CREATE POLICY identity_accounts_read ON propertyos.accounts
    FOR SELECT TO propertyos_identity_service USING (true);
CREATE POLICY identity_accounts_create ON propertyos.accounts
    FOR INSERT TO propertyos_identity_service WITH CHECK (disabled_at IS NULL);
CREATE POLICY identity_links_read ON propertyos.auth_identities
    FOR SELECT TO propertyos_identity_service USING (true);
CREATE POLICY identity_links_create ON propertyos.auth_identities
    FOR INSERT TO propertyos_identity_service WITH CHECK (true);
CREATE POLICY identity_orgs_read ON propertyos.organizations
    FOR SELECT TO propertyos_identity_service USING (true);
CREATE POLICY identity_memberships_read ON propertyos.organization_memberships
    FOR SELECT TO propertyos_identity_service USING (true);
CREATE POLICY identity_memberships_create ON propertyos.organization_memberships
    FOR INSERT TO propertyos_identity_service WITH CHECK (
        role = 'customer' AND status = 'active'
        AND EXISTS (SELECT 1 FROM propertyos.organizations AS o
                    WHERE o.id = organization_id AND o.customer_signup_enabled)
        AND EXISTS (SELECT 1 FROM propertyos.accounts AS a
                    WHERE a.id = account_id AND a.disabled_at IS NULL)
    );

CREATE POLICY account_read ON propertyos.accounts FOR SELECT TO propertyos_customer_api
    USING (id = propertyos.request_account_id() AND disabled_at IS NULL);
CREATE POLICY account_update ON propertyos.accounts FOR UPDATE TO propertyos_customer_api
    USING (id = propertyos.request_account_id() AND disabled_at IS NULL)
    WITH CHECK (id = propertyos.request_account_id() AND disabled_at IS NULL);
CREATE POLICY membership_read ON propertyos.organization_memberships FOR SELECT TO propertyos_customer_api
    USING (account_id = propertyos.request_account_id()
        AND organization_id = propertyos.request_organization_id()
        AND role = 'customer' AND status = 'active'
        AND EXISTS (SELECT 1 FROM propertyos.accounts AS a WHERE a.id = account_id));
CREATE POLICY org_read ON propertyos.organizations FOR SELECT TO propertyos_customer_api
    USING (EXISTS (SELECT 1 FROM propertyos.organization_memberships AS m
                    WHERE m.organization_id = organizations.id));
CREATE POLICY projects_owned ON propertyos.projects FOR ALL TO propertyos_customer_api
    USING (organization_id = propertyos.request_organization_id()
        AND owner_account_id = propertyos.request_account_id()
        AND EXISTS (SELECT 1 FROM propertyos.organization_memberships AS m
                    WHERE m.organization_id = projects.organization_id
                      AND m.account_id = projects.owner_account_id))
    WITH CHECK (organization_id = propertyos.request_organization_id()
        AND owner_account_id = propertyos.request_account_id()
        AND EXISTS (SELECT 1 FROM propertyos.organization_memberships AS m
                    WHERE m.organization_id = projects.organization_id
                      AND m.account_id = projects.owner_account_id));

CREATE POLICY rooms_read ON propertyos.rooms FOR SELECT TO propertyos_customer_api
    USING (EXISTS (SELECT 1 FROM propertyos.projects AS p WHERE p.id = project_id));
CREATE POLICY rooms_create ON propertyos.rooms FOR INSERT TO propertyos_customer_api
    WITH CHECK (EXISTS (SELECT 1 FROM propertyos.projects AS p
                        WHERE p.id = project_id AND p.status = 'active'));
CREATE POLICY rooms_update ON propertyos.rooms FOR UPDATE TO propertyos_customer_api
    USING (EXISTS (SELECT 1 FROM propertyos.projects AS p
                   WHERE p.id = project_id AND p.status = 'active'))
    WITH CHECK (EXISTS (SELECT 1 FROM propertyos.projects AS p
                        WHERE p.id = project_id AND p.status = 'active'));

CREATE POLICY revisions_read ON propertyos.room_revisions FOR SELECT TO propertyos_customer_api
    USING (EXISTS (SELECT 1 FROM propertyos.rooms AS r WHERE r.id = room_id));
CREATE POLICY revisions_create ON propertyos.room_revisions FOR INSERT TO propertyos_customer_api
    WITH CHECK (author_account_id = propertyos.request_account_id()
        AND EXISTS (SELECT 1 FROM propertyos.rooms AS r
            JOIN propertyos.projects AS p ON p.id = r.project_id
            WHERE r.id = room_id AND p.status = 'active'));
CREATE POLICY events_read ON propertyos.scene_events FOR SELECT TO propertyos_customer_api
    USING (EXISTS (SELECT 1 FROM propertyos.rooms AS r WHERE r.id = room_id));
CREATE POLICY events_create ON propertyos.scene_events FOR INSERT TO propertyos_customer_api
    WITH CHECK (EXISTS (SELECT 1 FROM propertyos.rooms AS r
        JOIN propertyos.projects AS p ON p.id = r.project_id
        WHERE r.id = room_id AND p.status = 'active'));

-- No public grants; no direct browser access. No hard delete, account
-- reassignment, history mutation or dimension changes for customer runtime.
GRANT SELECT ON propertyos.organizations, propertyos.accounts, propertyos.auth_identities,
    propertyos.organization_memberships TO propertyos_identity_service;
GRANT INSERT (id, display_name, contact_email) ON propertyos.accounts TO propertyos_identity_service;
GRANT INSERT (issuer, subject, account_id) ON propertyos.auth_identities TO propertyos_identity_service;
GRANT INSERT (organization_id, account_id) ON propertyos.organization_memberships TO propertyos_identity_service;

GRANT SELECT ON propertyos.organizations, propertyos.accounts, propertyos.organization_memberships,
    propertyos.projects, propertyos.rooms, propertyos.room_revisions, propertyos.scene_events
    TO propertyos_customer_api;
GRANT UPDATE (display_name, updated_at) ON propertyos.accounts TO propertyos_customer_api;
GRANT INSERT (id, organization_id, owner_account_id, name) ON propertyos.projects TO propertyos_customer_api;
GRANT UPDATE (name, status, updated_at) ON propertyos.projects TO propertyos_customer_api;
GRANT INSERT (id, project_id, room_number, name, width_m, length_m, clear_height_m,
    current_version, thumbnail_object_key) ON propertyos.rooms TO propertyos_customer_api;
GRANT UPDATE (name, current_version, thumbnail_object_key, updated_at)
    ON propertyos.rooms TO propertyos_customer_api;
GRANT INSERT (room_id, version, graph_json, graph_hash, node_count, author_account_id)
    ON propertyos.room_revisions TO propertyos_customer_api;
GRANT INSERT (room_id, version, kind) ON propertyos.scene_events TO propertyos_customer_api;
GRANT USAGE ON SEQUENCE propertyos.scene_events_event_id_seq TO propertyos_customer_api;

COMMIT;
