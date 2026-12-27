-- The production database host gives an owner who may create roles but is not a superuser. The stack
-- uses the same, so a migration that only a superuser could run fails here first.
CREATE ROLE staffhub_owner LOGIN CREATEROLE PASSWORD 'stack-owner-password';
CREATE DATABASE staffhub OWNER staffhub_owner;
