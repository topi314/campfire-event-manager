-- name: ListUserAccess :many
SELECT
    a.access_discord_user_id,
    a.access_whitelisted,
    a.access_bug_hexe,
    a.access_note,
    a.access_created_at,
    a.access_updated_at,
    u.discord_user_username,
    u.discord_user_display_name,
    u.discord_user_avatar_url
FROM user_access a
LEFT JOIN discord_users u ON u.discord_user_id = a.access_discord_user_id
ORDER BY a.access_created_at, a.access_discord_user_id;

-- name: GetUserAccess :one
SELECT
    access_discord_user_id,
    access_whitelisted,
    access_bug_hexe,
    access_note
FROM user_access
WHERE access_discord_user_id = $1;

-- name: UpsertUserAccess :exec
INSERT INTO user_access (
    access_discord_user_id,
    access_whitelisted,
    access_bug_hexe,
    access_note
) VALUES ($1, $2, $3, $4)
ON CONFLICT (access_discord_user_id) DO UPDATE
SET access_whitelisted = EXCLUDED.access_whitelisted,
    access_bug_hexe    = EXCLUDED.access_bug_hexe,
    access_note        = EXCLUDED.access_note,
    access_updated_at  = now() AT TIME ZONE 'utc';

-- name: DeleteUserAccess :execrows
DELETE FROM user_access
WHERE access_discord_user_id = $1;

-- name: CountUserAccess :one
SELECT count(*) FROM user_access;
