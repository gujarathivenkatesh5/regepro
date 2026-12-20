-- Auto-run on fresh PostgreSQL data dir before GoTrue connects.
-- Prevents GoTrue SQLSTATE 3F000 ("no schema has been selected to create in").
CREATE SCHEMA IF NOT EXISTS auth;
