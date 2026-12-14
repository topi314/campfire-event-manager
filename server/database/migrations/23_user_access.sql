-- Per-user access managed on the admin page (admins themselves stay in config).
-- Whitelisted users may log in without being in a configured Discord guild;
-- bug hexe users get the Bug Hexe easter egg. Users may not have logged in yet,
-- so this does not reference discord_users.
CREATE TABLE IF NOT EXISTS user_access (
    access_discord_user_id VARCHAR   PRIMARY KEY,
    access_whitelisted     BOOLEAN   NOT NULL DEFAULT FALSE,
    access_bug_hexe        BOOLEAN   NOT NULL DEFAULT FALSE,
    access_note            TEXT      NOT NULL DEFAULT '',
    access_created_at      TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
    access_updated_at      TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);
