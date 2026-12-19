-- Runs only while an empty volume is initialized by the PostgreSQL image.
-- The station can create its own schema, but cannot create databases or roles.
BEGIN;
DO $bootstrap$
DECLARE
  app_password text := rtrim(pg_read_file('/run/secrets/consors_db'), E'\r\n');
BEGIN
  IF app_password !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Check consors_db format';
  END IF;
  EXECUTE format('CREATE ROLE consors_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', app_password);
END;
$bootstrap$;
REVOKE ALL ON DATABASE consors FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE consors TO consors_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
COMMIT;
