-- Least-privilege non-owner application role (AGENTS.md §7/§8).
-- Created at first database initialisation; migrations (owner) GRANT to it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_app') THEN
    CREATE ROLE markethub_app
      LOGIN PASSWORD 'markethub_app_dev'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
