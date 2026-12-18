-- Run against a freshly migrated disposable database as the schema owner.
-- All fixtures are rolled back. Never run against a database with live data.
BEGIN;

INSERT INTO propertyos.organizations(id, slug, name, customer_signup_enabled) VALUES
 ('00000000-0000-4000-8000-000000000001', 'test-brand-a', 'Test brand A', true),
 ('00000000-0000-4000-8000-000000000002', 'test-brand-b', 'Test brand B', true),
 ('00000000-0000-4000-8000-000000000003', 'test-invite-only', 'Invite only', false);

SET LOCAL ROLE propertyos_identity_service;
INSERT INTO propertyos.accounts(id, display_name, contact_email) VALUES
 ('00000000-0000-4000-8000-000000000011', 'Customer A', 'a@example.invalid'),
 ('00000000-0000-4000-8000-000000000012', 'Customer B', 'b@example.invalid');
INSERT INTO propertyos.auth_identities(issuer, subject, account_id) VALUES
 ('https://identity.example.invalid', 'subject-a', '00000000-0000-4000-8000-000000000011'),
 ('https://identity.example.invalid', 'subject-b', '00000000-0000-4000-8000-000000000012');
INSERT INTO propertyos.organization_memberships(organization_id, account_id) VALUES
 ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000012'),
 ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000011');

DO $$
BEGIN
    BEGIN
        INSERT INTO propertyos.organization_memberships(organization_id, account_id)
        VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000011');
        RAISE EXCEPTION 'Identity service enrolled an invite-only organization';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM * FROM propertyos.projects;
        RAISE EXCEPTION 'Identity service unexpectedly read customer projects';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;

RESET ROLE;
SET LOCAL ROLE propertyos_customer_api;
-- No authenticated context -> deny by default.
DO $$ BEGIN
    IF (SELECT count(*) FROM propertyos.accounts) <> 0 OR
       (SELECT count(*) FROM propertyos.projects) <> 0 THEN
        RAISE EXCEPTION 'Unauthenticated access was not denied';
    END IF;
END $$;

SELECT set_config('propertyos.account_id', '00000000-0000-4000-8000-000000000011', true);
SELECT set_config('propertyos.organization_id', '00000000-0000-4000-8000-000000000001', true);

INSERT INTO propertyos.projects(id, organization_id, owner_account_id, name) VALUES
    ('property-test-a', '00000000-0000-4000-8000-000000000001',
     '00000000-0000-4000-8000-000000000011', 'My property');
INSERT INTO propertyos.rooms(id, project_id, room_number, name, width_m, length_m, clear_height_m) VALUES
    ('room-test-one', 'property-test-a', 1, 'Room 1', 4, 5, 2.6),
    ('room-test-two', 'property-test-a', 2, 'Room 2', 3, 4, 2.6);

INSERT INTO propertyos.room_revisions(room_id, version, graph_json, graph_hash, node_count, author_account_id)
SELECT id, 1, graph, encode(sha256(convert_to(graph::text, 'UTF8')), 'hex'), 1,
    '00000000-0000-4000-8000-000000000011'
FROM (VALUES
    ('room-test-one', '{"nodes":{"site":{"type":"site"}},"rootNodeIds":["site"]}'::json),
    ('room-test-two', '{"nodes":{"site":{"type":"site"}},"rootNodeIds":["site"]}'::json)
) AS input(id, graph);

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

-- A new room can neither commit a dangling current version nor accept invalid dimensions.
DO $$ BEGIN
    BEGIN
        INSERT INTO propertyos.rooms(id, project_id, room_number, name, width_m,length_m,clear_height_m)
        VALUES ('room-dangling', 'property-test-a', 3, 'No scene', 1, 1, 1);
        SET CONSTRAINTS ALL IMMEDIATE;
        RAISE EXCEPTION 'Dangling current revision accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO propertyos.rooms(id, project_id, room_number, name, width_m,length_m,clear_height_m)
        VALUES ('room-invalid', 'property-test-a', 3, 'Invalid', 'NaN'::double precision, 2, 2);
        RAISE EXCEPTION 'Non-finite dimensions accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO propertyos.room_revisions(room_id, version, graph_json, graph_hash,node_count, author_account_id)
        VALUES ('room-test-one',2,'{"nodes":{},"rootNodeIds":[]}',repeat('0',64),0,'00000000-0000-4000-8000-000000000011');
        RAISE EXCEPTION 'Incorrect graph hash accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END $$;

-- Save one room only; preserve the original revision and native room ID.
INSERT INTO propertyos.room_revisions(room_id, version, graph_json, graph_hash, node_count, author_account_id)
SELECT 'room-test-one', 2, graph, encode(sha256(convert_to(graph::text, 'UTF8')), 'hex'), 1,
    '00000000-0000-4000-8000-000000000011'
FROM (VALUES ('{"nodes":{"site":{"type":"site","metadata":{"finish":"paint"}}},"rootNodeIds":["site"],"materials":{}}'::json)) AS input(graph);
UPDATE propertyos.rooms SET name = 'Living room', current_version = 2, updated_at = now()
    WHERE id = 'room-test-one' AND current_version = 1;
INSERT INTO propertyos.scene_events(room_id, version, kind) VALUES ('room-test-one', 2, 'save');

DO $$ DECLARE affected integer;
BEGIN
    IF (SELECT count(*) FROM propertyos.rooms) <> 2 OR
        (SELECT current_version FROM propertyos.rooms WHERE id = 'room-test-one') <> 2 OR
        (SELECT current_version FROM propertyos.rooms WHERE id = 'room-test-two') <> 1 OR
        (SELECT count(*) FROM propertyos.room_revisions WHERE room_id = 'room-test-one') <> 2 OR
        (SELECT count(*) FROM propertyos.scene_events) <> 1 THEN
        RAISE EXCEPTION 'Room save/history/isolation failed';
    END IF;
    IF (SELECT graph_json::text FROM propertyos.room_revisions
        WHERE room_id = 'room-test-one' AND version = 2)
        <> '{"nodes":{"site":{"type":"site","metadata":{"finish":"paint"}}},"rootNodeIds":["site"],"materials":{}}' THEN
        RAISE EXCEPTION 'Native graph serialization changed';
    END IF;
    UPDATE propertyos.rooms SET name = 'Stale update' WHERE id = 'room-test-one' AND current_version = 1;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 0 THEN RAISE EXCEPTION 'Stale save modified room'; END IF;
    BEGIN
        UPDATE propertyos.rooms SET width_m = 3 WHERE id = 'room-test-one';
        RAISE EXCEPTION 'Customer changed structural dimensions';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM propertyos.room_revisions WHERE room_id = 'room-test-one';
        RAISE EXCEPTION 'Customer deleted revision history';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM * FROM propertyos.auth_identities;
        RAISE EXCEPTION 'Customer read login identities';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO propertyos.organization_memberships(organization_id, account_id)
        VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000011');
        RAISE EXCEPTION 'Customer self-granted membership';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;

-- Another customer in the same organization may not read or modify A's records.
SELECT set_config('propertyos.account_id', '00000000-0000-4000-8000-000000000012', true);
DO $$ DECLARE affected integer;
BEGIN
    IF (SELECT count(*) FROM propertyos.projects) <> 0 OR
       (SELECT count(*) FROM propertyos.rooms) <> 0 OR
       (SELECT count(*) FROM propertyos.room_revisions) <> 0 OR
       (SELECT count(*) FROM propertyos.scene_events) <> 0 THEN
        RAISE EXCEPTION 'Cross-customer read leak';
    END IF;
    UPDATE propertyos.rooms SET name = 'Unauthorized' WHERE id = 'room-test-one';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 0 THEN RAISE EXCEPTION 'Cross-customer update'; END IF;
    BEGIN
        INSERT INTO propertyos.projects(id, organization_id, owner_account_id)
        VALUES ('property-spoof','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011');
        RAISE EXCEPTION 'Forged owner accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;

-- The same user has membership in both brands; active organization still scopes records.
SELECT set_config('propertyos.account_id', '00000000-0000-4000-8000-000000000011', true);
SELECT set_config('propertyos.organization_id', '00000000-0000-4000-8000-000000000002', true);
DO $$ BEGIN
    IF (SELECT count(*) FROM propertyos.projects) <> 0 OR
       (SELECT count(*) FROM propertyos.room_revisions) <> 0 THEN
        RAISE EXCEPTION 'Cross-organization read leak';
    END IF;
END $$;

-- Suspending membership immediately removes access.
RESET ROLE;
UPDATE propertyos.organization_memberships SET status = 'suspended'
    WHERE account_id = '00000000-0000-4000-8000-000000000011'
    AND organization_id = '00000000-0000-4000-8000-000000000001';
SET LOCAL ROLE propertyos_customer_api;
SELECT set_config('propertyos.organization_id', '00000000-0000-4000-8000-000000000001', true);
DO $$ BEGIN
    IF (SELECT count(*) FROM propertyos.projects) <> 0 OR (SELECT count(*) FROM propertyos.rooms) <> 0 THEN
        RAISE EXCEPTION 'Suspended member retained access';
    END IF;
END $$;

-- Re-enable membership, then disable account; account-level revocation is independent.
RESET ROLE;
UPDATE propertyos.organization_memberships SET status = 'active'
    WHERE account_id = '00000000-0000-4000-8000-000000000011'
    AND organization_id = '00000000-0000-4000-8000-000000000001';
UPDATE propertyos.accounts SET disabled_at = now()
    WHERE id = '00000000-0000-4000-8000-000000000011';
SET LOCAL ROLE propertyos_customer_api;
DO $$ BEGIN
    IF (SELECT count(*) FROM propertyos.accounts) <> 0 OR
       (SELECT count(*) FROM propertyos.projects) <> 0 OR
       (SELECT count(*) FROM propertyos.room_revisions) <> 0 THEN
        RAISE EXCEPTION 'Disabled account retained access';
    END IF;
END $$;

-- Re-enable account and remove the transaction identity context.
RESET ROLE;
UPDATE propertyos.accounts SET disabled_at = NULL
    WHERE id = '00000000-0000-4000-8000-000000000011';
SET LOCAL ROLE propertyos_customer_api;
SELECT set_config('propertyos.account_id', '', true);
SELECT set_config('propertyos.organization_id', '', true);
DO $$ BEGIN
    IF (SELECT count(*) FROM propertyos.projects) <> 0 OR
       (SELECT count(*) FROM propertyos.rooms) <> 0 OR
       (SELECT count(*) FROM propertyos.scene_events) <> 0 THEN
        RAISE EXCEPTION 'Missing context leaked saved project records';
    END IF;
END $$;

RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
