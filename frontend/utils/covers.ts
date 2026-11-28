/**
 * Absolute URL for img/src of a stored cover or external https cover.
 * `width` asks the server for a scaled-down JPEG of a stored cover (external URLs are left alone).
 */
export function coverImageSrc(
  url: string | null | undefined,
  apiBase = "",
  opts?: { width?: number },
): string {
  const raw = (url || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/api/")) {
    const sized =
      opts?.width && /^\/api\/covers\/\d+$/.test(raw) ? `${raw}?w=${Math.round(opts.width)}` : raw;
    return `${apiBase || ""}${sized}`;
  }
  return raw;
}

/** Numeric id from `/api/covers/{id}` (relative or absolute). */
export function parseCoverImageId(url: string | null | undefined): number | null {
  const raw = (url || "").trim();
  const m = raw.match(/\/api\/covers\/(\d+)(?:[/?#]|$)/);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isFinite(id) && id > 0 ? id : null;
}
