-- Per-user saved meetup locations ("spots") that can be picked in the meetup and template editors.
CREATE TABLE IF NOT EXISTS saved_spots (
    spot_id                     BIGSERIAL PRIMARY KEY,
    spot_discord_user_id        VARCHAR          NOT NULL REFERENCES discord_users (discord_user_id) ON DELETE CASCADE,
    spot_name                   TEXT             NOT NULL,
    spot_latitude               DOUBLE PRECISION NOT NULL,
    spot_longitude              DOUBLE PRECISION NOT NULL,
    spot_address                TEXT             NOT NULL DEFAULT '',
    spot_location_jitter_meters INTEGER          NOT NULL DEFAULT 0,
    spot_created_at             TIMESTAMP        NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
    spot_updated_at             TIMESTAMP        NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);

CREATE INDEX IF NOT EXISTS saved_spots_user_idx ON saved_spots (spot_discord_user_id, spot_name);
