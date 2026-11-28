-- name: ListSavedSpots :many
SELECT * FROM saved_spots
WHERE spot_discord_user_id = $1
ORDER BY lower(spot_name), spot_id;

-- name: CountSavedSpots :one
SELECT count(*) FROM saved_spots WHERE spot_discord_user_id = $1;

-- name: CreateSavedSpot :one
INSERT INTO saved_spots (spot_discord_user_id, spot_name, spot_latitude, spot_longitude, spot_address, spot_location_jitter_meters)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: UpdateSavedSpot :one
UPDATE saved_spots
SET spot_name = $1,
    spot_latitude = $2,
    spot_longitude = $3,
    spot_address = $4,
    spot_location_jitter_meters = $5,
    spot_updated_at = (now() AT TIME ZONE 'utc')
WHERE spot_id = $6 AND spot_discord_user_id = $7
RETURNING *;

-- name: DeleteSavedSpot :execrows
DELETE FROM saved_spots WHERE spot_id = $1 AND spot_discord_user_id = $2;
