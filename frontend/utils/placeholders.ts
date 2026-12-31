import calendarNames from "../../server/placeholders/calendar_names.json";
import { layoutPieces } from "~/utils/datetime";
import {
  normalizeTemplateLanguage,
  POKEMON_NAME_LANGUAGES,
  TEMPLATE_LANGUAGES,
  templateLanguageLabel,
} from "~/utils/languages";
import { applyLetterStyle, findStyledTokens } from "~/utils/unicodeStyle";
import { isTimeFormatId, TIME_FORMAT_IDS, type TimeFormatId } from "~/utils/timeFormats";

type CalendarNameRow = { months: string[]; weekdays: string[] };

const calendarNameTable = calendarNames as Record<string, CalendarNameRow>;

export type PlaceholderDef = {
  key: string;
  label?: string;
  default?: string;
};

/** Built-in tokens filled automatically when creating a meetup from a template. */
export type BuiltinPlaceholder = {
  key: string;
  label: string;
  description: string;
  example: string;
  /** Help section grouping. */
  group?: "core" | "eventPokemon";
};

export type BuiltinPlaceholderContext = {
  clubName?: string;
  liveEventName?: string;
  category?: string;
  /** Meetup calendar day (from live event or today). */
  date?: { year: number; month: number; day: number };
  /** Meetup or template clock times (HH:mm). */
  startTime?: string;
  endTime?: string;
  timeZone?: string;
  /** Meetup language for monthName and weekday. */
  language?: string;
  /** Meetup title / name field. */
  title?: string;
  /** Free-text address field. */
  address?: string;
  /** Map pin coordinates. */
  latitude?: number | null;
  longitude?: number | null;
  /** Extra values from backend event-pokemon resolve. */
  eventPokemonValues?: Record<string, string>;
};

export const EVENT_POKEMON_BASE_KEYS = [
  "eventPokemon",
  "eventPokemonCeilingResearch",
  "eventPokemonFloorResearch",
  "eventPokemonCeilingEgg",
  "eventPokemonFloorEgg",
  "eventPokemonCeilingRaid",
  "eventPokemonFloorRaid",
  "eventPokemonCeilingRaidWeather",
  "eventPokemonFloorRaidWeather",
  "eventPokemonFloorSuperMegaRaid",
  "eventPokemonFloorSuperMegaRaidWeather",
  "eventPokemonFloorShadowRaid",
  "eventPokemonFloorShadowRaidWeather",
  "eventPokemonResearchWP",
  "eventPokemonEggWP",
  "eventPokemonRaidWP",
  "eventPokemonSuperMegaRaidWP",
  "eventPokemonShadowRaidWP",
  "eventPokemonMaxBattleWP",
  "eventPokemonMegaBoost",
  "eventPokemonTypes",
] as const;

export const BUILTIN_PLACEHOLDERS: BuiltinPlaceholder[] = [
  {
    key: "club",
    label: "Club",
    description: "Name of the Campfire club you selected.",
    example: "PoGo Offenbach",
    group: "core",
  },
  {
    key: "liveEvent",
    label: "Live event",
    description: "Campfire live event title, or empty if none is linked.",
    example: "Community Day",
    group: "core",
  },
  {
    key: "category",
    label: "Category",
    description: "Inferred live-event category (e.g. Community Day, Raid Hour).",
    example: "Community Day",
    group: "core",
  },
  {
    key: "title",
    label: "Title",
    description: "Meetup title from the create form (useful in the description).",
    example: "Community Day — Downtown",
    group: "core",
  },
  {
    key: "address",
    label: "Address",
    description: "Address field from the create form.",
    example: "Main Station, Platform 3",
    group: "core",
  },
  {
    key: "lat",
    label: "Latitude",
    description: "Map pin latitude (before jitter).",
    example: "50.110922",
    group: "core",
  },
  {
    key: "lng",
    label: "Longitude",
    description: "Map pin longitude (before jitter).",
    example: "8.682127",
    group: "core",
  },
  {
    key: "date",
    label: "Date",
    description: "Meetup calendar day as a readable date (from the live event, or today).",
    example: "Sep 30, 2026",
    group: "core",
  },
  {
    key: "dateShort",
    label: "Date (short)",
    description: "Meetup calendar day as YYYY-MM-DD.",
    example: "2026-09-30",
    group: "core",
  },
  {
    key: "year",
    label: "Year",
    description: "Meetup calendar year as a number.",
    example: "2026",
    group: "core",
  },
  {
    key: "month",
    label: "Month",
    description: "Meetup calendar month as a number (01–12).",
    example: "09",
    group: "core",
  },
  {
    key: "monthShort",
    label: "Month (short)",
    description: "Meetup calendar month as a number without a leading zero (1–12).",
    example: "9",
    group: "core",
  },
  {
    key: "monthName",
    label: "Month name",
    description: "Meetup calendar month as a name in the meetup language.",
    example: "October",
    group: "core",
  },
  {
    key: "day",
    label: "Day",
    description: "Meetup calendar day of the month as a number (01–31).",
    example: "30",
    group: "core",
  },
  {
    key: "dayShort",
    label: "Day (short)",
    description: "Meetup calendar day of the month without a leading zero (1–31).",
    example: "7",
    group: "core",
  },
  {
    key: "weekday",
    label: "Weekday",
    description: "Weekday name for the meetup day, in the meetup language.",
    example: "Wednesday",
    group: "core",
  },
  {
    key: "startTime",
    label: "Start time",
    description: "Meetup start clock time (HH:mm).",
    example: "14:00",
    group: "core",
  },
  {
    key: "endTime",
    label: "End time",
    description: "Meetup end clock time (HH:mm).",
    example: "17:00",
    group: "core",
  },
  {
    key: "timezone",
    label: "Timezone",
    description: "Your Settings timezone used for wall-clock times.",
    example: "Europe/Berlin",
    group: "core",
  },
  {
    key: "eventPokemon",
    label: "Event Pokémon",
    description:
      "Featured species extracted from the live event title (translated to the meetup language). Editable on create when used. Multiple names joined with commas.",
    example: "Squirtle, Wartortle",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonCeilingResearch",
    label: "Ceiling IV research CP",
    description: "Ceiling IV (15/15/15) Combat Power at research level 15.",
    example: "1199",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorResearch",
    label: "Floor IV research CP",
    description: "Floor IV (10/10/10) at research level 15.",
    example: "1142",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonCeilingEgg",
    label: "Ceiling IV egg CP",
    description: "Ceiling IV at egg hatch level 20 (same number as raid).",
    example: "1598",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorEgg",
    label: "Floor IV egg CP",
    description: "Floor IV (10/10/10) at egg level 20.",
    example: "1522",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonCeilingRaid",
    label: "Ceiling IV raid CP",
    description: "Ceiling IV at raid catch level 20.",
    example: "1598",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorRaid",
    label: "Floor IV raid CP",
    description: "Floor IV (10/10/10) at raid level 20.",
    example: "1522",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonCeilingRaidWeather",
    label: "Ceiling IV raid weather CP",
    description: "Ceiling IV at weather-boosted raid level 25.",
    example: "1998",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorRaidWeather",
    label: "Floor IV raid weather CP",
    description: "Floor IV (10/10/10) at weather-boosted raid level 25.",
    example: "1903",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorSuperMegaRaid",
    label: "Floor IV super mega raid CP",
    description: "Floor IV (11/11/11) at super mega raid level 20.",
    example: "1537",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorSuperMegaRaidWeather",
    label: "Floor IV super mega raid weather CP",
    description: "Floor IV (11/11/11) at weather-boosted super mega raid level 25.",
    example: "1922",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorShadowRaid",
    label: "Floor IV shadow raid CP",
    description: "Floor IV (6/6/6) at shadow raid level 20.",
    example: "1463",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonFloorShadowRaidWeather",
    label: "Floor IV shadow raid weather CP",
    description: "Floor IV (6/6/6) at weather-boosted shadow raid level 25.",
    example: "1829",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonRaidWP",
    label: "Raid CP summary",
    description:
      "One line per Pokémon: raid CP range (10/10/10 to 15/15/15, level 20) and the weather-boosted range (level 25), marked with the weather that boosts it (☀️ 🌧️ ⛅ ☁️ 🪁 ❄️ 🌫️; two icons for dual types). Unit follows the meetup language (WP, CP, PC, PL).",
    example: "Gogoat: 1522–1598 WP | ☀️ 1903–1998 WP",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonSuperMegaRaidWP",
    label: "Super mega raid CP summary",
    description: "Like the raid summary, with the 11/11/11 super mega raid floor.",
    example: "Gogoat: 1537–1598 WP | ☀️ 1922–1998 WP",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonShadowRaidWP",
    label: "Shadow raid CP summary",
    description: "Like the raid summary, with the 6/6/6 shadow raid floor.",
    example: "Gogoat: 1463–1598 WP | ☀️ 1829–1998 WP",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonMaxBattleWP",
    label: "Max Battle CP summary",
    description:
      "Dynamax / Gigantamax Max Battle catch CP range (10/10/10 to 15/15/15, level 20). No weather boost.",
    example: "Gogoat: 1522–1598 WP",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonMegaBoost",
    label: "Mega candy boost",
    description:
      "One line per Pokémon: its types in the meetup language, each with an emoji. Any active Mega (or Primal) of one of these types gives bonus candy for catching it.",
    example: "Bulbasaur: 🌿 Grass, ☠️ Poison",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonTypes",
    label: "Event Pokémon types",
    description:
      "Types in the meetup language, without names. [i] gives one Pokémon's types; unindexed lists every event Pokémon's types once.",
    example: "🌿 Grass, ☠️ Poison",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonEggWP",
    label: "Egg CP summary",
    description: "Egg hatch CP range (10/10/10 to 15/15/15, level 20). No weather boost.",
    example: "Gogoat: 1522–1598 WP",
    group: "eventPokemon",
  },
  {
    key: "eventPokemonResearchWP",
    label: "Research CP summary",
    description: "Research encounter CP range (10/10/10 to 15/15/15, level 15). No weather boost.",
    example: "Gogoat: 1142–1199 WP",
    group: "eventPokemon",
  },
];

/** Case-insensitive identity for placeholder keys. */
export function normalizePlaceholderKey(key: string): string {
  return key.trim().toLowerCase();
}

const INDEX_SUFFIX_RE = /\[([0-9]+)\]$/;
const LANG_SUFFIX_RE = /:([a-zA-Z]{2}(?:-[a-zA-Z0-9]+)?)$/;
const ANY_SUFFIX_RE = /:([a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*)$/;

const TIME_LAYOUT_KEYS = new Set(["date", "starttime", "endtime"]);

/** Split a trailing :lang (eventPokemon[2]:de → rest eventPokemon[2], lang de). */
export function splitPlaceholderLang(key: string): { rest: string; lang: string | null } {
  const trimmed = key.trim();
  const m = LANG_SUFFIX_RE.exec(trimmed);
  if (!m) return { rest: trimmed, lang: null };
  return { rest: trimmed.slice(0, m.index), lang: m[1].toLowerCase() };
}

/** Split eventPokemon[2] or eventPokemon[2]:de → { base: "eventPokemon", index: 2 }. */
export function splitPlaceholderIndex(key: string): {
  base: string;
  index: number | null;
} {
  const { rest } = splitPlaceholderLang(key.trim());
  const m = INDEX_SUFFIX_RE.exec(rest);
  if (!m) return { base: rest, index: null };
  return { base: rest.slice(0, m.index), index: Number(m[1]) };
}

const builtinByNorm = new Map(
  BUILTIN_PLACEHOLDERS.map((b) => [normalizePlaceholderKey(b.key), b.key]),
);

/**
 * Prefer the documented built-in spelling; otherwise keep the given casing.
 * Matching itself is always case-insensitive.
 */
function isEventPokemonNameBase(base: string): boolean {
  return normalizePlaceholderKey(base) === "eventpokemon";
}

/** Language-pinnable derived values: WP summaries, eventPokemonMegaBoost, eventPokemonTypes. */
const WP_SUMMARY_KEYS = new Set(
  EVENT_POKEMON_BASE_KEYS.filter((k) => /(WP|MegaBoost|Types)$/.test(k)).map((k) => normalizePlaceholderKey(k)),
);

/** Bases that accept a :lang pin: event Pokémon names and the WP summaries. */
function isEventPokemonPinnableBase(base: string): boolean {
  return isEventPokemonNameBase(base) || WP_SUMMARY_KEYS.has(normalizePlaceholderKey(base));
}

function isTimeLayoutBase(base: string): boolean {
  return TIME_LAYOUT_KEYS.has(normalizePlaceholderKey(base));
}

function isCalendarNameBase(base: string): boolean {
  const n = normalizePlaceholderKey(base);
  return n === "monthname" || n === "weekday";
}

function recognizedSuffixBase(base: string): boolean {
  return isEventPokemonPinnableBase(base) || isTimeLayoutBase(base) || isCalendarNameBase(base);
}

function calendarLanguagePin(suffix: string | null): string | null {
  if (!suffix) return null;
  return normalizeTemplateLanguage(suffix) || null;
}

/** Split any trailing :suffix, including time-format ids such as dmy-dot-24. */
export function splitPlaceholderSuffix(key: string): { rest: string; suffix: string | null } {
  const trimmed = key.trim();
  const m = ANY_SUFFIX_RE.exec(trimmed);
  if (!m) return { rest: trimmed, suffix: null };
  return { rest: trimmed.slice(0, m.index), suffix: m[1].toLowerCase() };
}

function keptSuffix(base: string, suffix: string | null): string | null {
  if (!suffix) return null;
  if (isEventPokemonPinnableBase(base) && LANG_SUFFIX_RE.test(`:${suffix}`)) return suffix;
  if (isCalendarNameBase(base)) return calendarLanguagePin(suffix);
  if (isTimeLayoutBase(base) && isTimeFormatId(suffix)) return suffix;
  return null;
}

export function canonicalPlaceholderKey(key: string): string {
  const trimmed = key.trim();
  const { rest, suffix } = splitPlaceholderSuffix(trimmed);
  const { base, index } = splitPlaceholderIndex(rest);
  const canonBase = builtinByNorm.get(normalizePlaceholderKey(base));
  if (!canonBase) return trimmed;
  const pin = keptSuffix(canonBase, suffix);
  if (suffix && !pin) {
    if (recognizedSuffixBase(canonBase)) {
      return index != null ? `${canonBase}[${index}]` : canonBase;
    }
    return trimmed;
  }
  let out = index != null ? `${canonBase}[${index}]` : canonBase;
  if (pin) out += `:${pin}`;
  return out;
}

export function isBuiltinPlaceholder(key: string): boolean {
  const { rest, suffix } = splitPlaceholderSuffix(key);
  const { base } = splitPlaceholderIndex(rest);
  if (suffix && !keptSuffix(base, suffix) && !recognizedSuffixBase(base)) {
    return false;
  }
  return builtinByNorm.has(normalizePlaceholderKey(base));
}

/** True for eventPokemon / eventPokemon[i] (editable name builtins). Language pins are derived. */
export function isEventPokemonNameKey(key: string): boolean {
  const { lang } = splitPlaceholderLang(key);
  if (lang) return false;
  const { base } = splitPlaceholderIndex(key);
  return isEventPokemonNameBase(base);
}

export function isEventPokemonBaseKey(key: string): boolean {
  const { rest, lang } = splitPlaceholderLang(key);
  const { base } = splitPlaceholderIndex(rest);
  if (lang) return isEventPokemonPinnableBase(base);
  const n = normalizePlaceholderKey(base);
  return EVENT_POKEMON_BASE_KEYS.some((k) => normalizePlaceholderKey(k) === n);
}

/** Look up a value by key, ignoring differences in letter case. */
export function lookupPlaceholderValue(
  values: Record<string, string>,
  key: string,
): string | undefined {
  if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
  const norm = normalizePlaceholderKey(key);
  for (const [k, v] of Object.entries(values)) {
    if (normalizePlaceholderKey(k) === norm) return v;
  }
  return undefined;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function formatReadableDate(day: { year: number; month: number; day: number }): string {
  try {
    const d = new Date(Date.UTC(day.year, day.month - 1, day.day, 12));
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(d);
  } catch {
    return `${day.year}-${pad(day.month)}-${pad(day.day)}`;
  }
}

function weekdayIndex(day: { year: number; month: number; day: number }): number {
  return new Date(Date.UTC(day.year, day.month - 1, day.day, 12)).getUTCDay();
}

function calendarName(code: string | undefined, month: number, weekday: number): {
  monthName: string;
  weekday: string;
} {
  const lang = normalizeTemplateLanguage(code || "") || "en";
  const set = calendarNameTable[lang] || calendarNameTable.en;
  return {
    monthName: set?.months[month - 1] || "",
    weekday: set?.weekdays[weekday] || "",
  };
}

function fillCalendarNames(
  out: Record<string, string>,
  date: { year: number; month: number; day: number } | undefined,
  language: string | undefined,
) {
  const codes = Object.keys(calendarNameTable);
  if (!date) {
    out.monthName = "";
    out.weekday = "";
    for (const code of codes) {
      out[`monthName:${code}`] = "";
      out[`weekday:${code}`] = "";
    }
    return;
  }
  const weekday = weekdayIndex(date);
  const own = calendarName(language, date.month, weekday);
  out.monthName = own.monthName;
  out.weekday = own.weekday;
  for (const code of codes) {
    const named = calendarName(code, date.month, weekday);
    out[`monthName:${code}`] = named.monthName;
    out[`weekday:${code}`] = named.weekday;
  }
}

/** Resolve built-in placeholder values from create-flow context. */
export function resolveBuiltinPlaceholderValues(
  ctx: BuiltinPlaceholderContext,
): Record<string, string> {
  const lat =
    ctx.latitude != null && Number.isFinite(ctx.latitude) ? String(ctx.latitude) : "";
  const lng =
    ctx.longitude != null && Number.isFinite(ctx.longitude) ? String(ctx.longitude) : "";

  const byCanonical: Record<string, string> = {
    club: (ctx.clubName || "").trim(),
    liveEvent: (ctx.liveEventName || "").trim(),
    category: (ctx.category || "").trim(),
    title: (ctx.title || "").trim(),
    address: (ctx.address || "").trim(),
    lat,
    lng,
    startTime: (ctx.startTime || "").trim(),
    endTime: (ctx.endTime || "").trim(),
    timezone: (ctx.timeZone || "").trim(),
  };
  if (ctx.date) {
    byCanonical.date = formatReadableDate(ctx.date);
    byCanonical.dateShort = `${ctx.date.year}-${pad(ctx.date.month)}-${pad(ctx.date.day)}`;
    byCanonical.year = String(ctx.date.year);
    byCanonical.month = pad(ctx.date.month);
    byCanonical.monthShort = String(ctx.date.month);
    byCanonical.day = pad(ctx.date.day);
    byCanonical.dayShort = String(ctx.date.day);
  } else {
    byCanonical.date = "";
    byCanonical.dateShort = "";
    byCanonical.year = "";
    byCanonical.month = "";
    byCanonical.monthShort = "";
    byCanonical.day = "";
    byCanonical.dayShort = "";
  }

  const out: Record<string, string> = {};
  for (const b of BUILTIN_PLACEHOLDERS) {
    out[b.key] = byCanonical[b.key] ?? "";
  }
  fillCalendarNames(out, ctx.date, ctx.language);
  const clock = (raw: string | undefined) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec((raw || "").trim());
    if (!m) return null;
    const hours = Number(m[1]);
    const minutes = Number(m[2]);
    if (hours > 23 || minutes > 59) return null;
    return { hours, minutes };
  };
  const startClock = clock(byCanonical.startTime);
  const endClock = clock(byCanonical.endTime);
  for (const id of TIME_FORMAT_IDS) {
    if (ctx.date) {
      out[`date:${id}`] = layoutPieces(id as TimeFormatId, {
        year: ctx.date.year,
        month: ctx.date.month,
        day: ctx.date.day,
        hours: 0,
        minutes: 0,
      }).date;
    } else {
      out[`date:${id}`] = "";
    }
    out[`startTime:${id}`] = startClock
      ? layoutPieces(id, { year: 2000, month: 1, day: 1, ...startClock }).time
      : "";
    out[`endTime:${id}`] = endClock
      ? layoutPieces(id, { year: 2000, month: 1, day: 1, ...endClock }).time
      : "";
  }
  // Event-pokemon values (and indexes) come from the backend resolve API.
  if (ctx.eventPokemonValues) {
    for (const [k, v] of Object.entries(ctx.eventPokemonValues)) {
      out[canonicalPlaceholderKey(k)] = v;
    }
  }
  return out;
}

/** Collect unique placeholder keys from a string, in order of first appearance. */
export function extractPlaceholderKeys(text: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const tok of findStyledTokens(text)) {
    const key = canonicalPlaceholderKey(tok.key);
    const norm = normalizePlaceholderKey(key);
    if (!seen.has(norm)) {
      seen.add(norm);
      keys.push(key);
    }
  }
  return keys;
}

/** Walk a JSON-like value and collect placeholder keys from all strings. */
export function extractPlaceholdersFromValue(value: unknown): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();

  function walk(v: unknown, skipKeys: Set<string>) {
    if (typeof v === "string") {
      for (const k of extractPlaceholderKeys(v)) {
        const norm = normalizePlaceholderKey(k);
        if (!seen.has(norm)) {
          seen.add(norm);
          keys.push(k);
        }
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) walk(item, skipKeys);
      return;
    }
    if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        if (skipKeys.has(k)) continue;
        walk(child, skipKeys);
      }
    }
  }

  walk(value, new Set(["placeholders"]));
  return keys;
}

/** Merge explicit defs with keys found in the payload strings. */
export function resolvePlaceholderDefs(
  payload: Record<string, unknown>,
  explicit?: PlaceholderDef[],
): PlaceholderDef[] {
  const found = extractPlaceholdersFromValue(payload);
  const byNorm = new Map<string, PlaceholderDef>();
  for (const d of explicit || []) {
    if (!d?.key) continue;
    const key = canonicalPlaceholderKey(d.key);
    byNorm.set(normalizePlaceholderKey(key), {
      key,
      label: d.label,
      default: d.default ?? "",
    });
  }
  const ordered: PlaceholderDef[] = [];
  const used = new Set<string>();
  for (const d of explicit || []) {
    if (!d?.key) continue;
    const key = canonicalPlaceholderKey(d.key);
    const norm = normalizePlaceholderKey(key);
    if (used.has(norm)) continue;
    if (!found.some((f) => normalizePlaceholderKey(f) === norm)) continue;
    ordered.push(byNorm.get(norm)!);
    used.add(norm);
  }
  for (const key of found) {
    const norm = normalizePlaceholderKey(key);
    if (used.has(norm)) continue;
    ordered.push(byNorm.get(norm) || { key });
    used.add(norm);
  }
  return ordered;
}

/** Custom (user-filled) placeholders only — excludes built-ins. */
export function resolveCustomPlaceholderDefs(
  payload: Record<string, unknown>,
  explicit?: PlaceholderDef[],
): PlaceholderDef[] {
  return resolvePlaceholderDefs(payload, explicit).filter((d) => !isBuiltinPlaceholder(d.key));
}

function lookupPinnedLang(
  values: Record<string, string>,
  key: string,
): string | undefined {
  const { rest, lang } = splitPlaceholderLang(key);
  if (!lang) return undefined;
  const { base } = splitPlaceholderIndex(rest);
  if (!isEventPokemonPinnableBase(base)) return undefined;
  const hyphen = lang.indexOf("-");
  if (hyphen > 0) {
    const regional = lookupPlaceholderValue(values, `${rest}:${lang.slice(0, hyphen)}`);
    if (regional != null) return regional;
  }
  return lookupPlaceholderValue(values, `${rest}:en`);
}

function resolvePlaceholderValue(key: string, values: Record<string, string>): string | null {
  const canon = canonicalPlaceholderKey(key);
  const v = lookupPlaceholderValue(values, canon);
  if (v != null) return v;
  const pinned = lookupPinnedLang(values, canon);
  if (pinned != null) return pinned;
  const { rest, suffix } = splitPlaceholderSuffix(canon);
  if (suffix) {
    const { base } = splitPlaceholderIndex(rest);
    if (recognizedSuffixBase(base)) {
      const unscoped = lookupPlaceholderValue(values, rest);
      if (unscoped != null) return unscoped;
    }
  }
  if (isEventPokemonBaseKey(key)) return "";
  return null;
}

export function singleLineTitle(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ").trim();
}

export function applyPlaceholders(text: string, values: Record<string, string>): string {
  const tokens = findStyledTokens(text);
  if (!tokens.length) return text;
  let out = "";
  let last = 0;
  for (const tok of tokens) {
    out += text.slice(last, tok.start);
    const resolved = resolvePlaceholderValue(tok.key, values);
    if (resolved == null) {
      out += text.slice(tok.start, tok.end);
    } else {
      out += applyLetterStyle(resolved, tok.style, tok.underline, tok.strike);
    }
    last = tok.end;
  }
  out += text.slice(last);
  return out;
}

/** Deep-clone payload and substitute placeholders in every string field. */
export function applyPlaceholdersToPayload<T>(payload: T, values: Record<string, string>): T {
  function walk(v: unknown): unknown {
    if (typeof v === "string") return applyPlaceholders(v, values);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        if (k === "placeholders") {
          out[k] = child;
          continue;
        }
        out[k] = walk(child);
      }
      return out;
    }
    return v;
  }
  return walk(payload) as T;
}

type PlaceholderSuggestion = { key: string; label: string };

type EventPokemonIndex = { index: number; name: string };

type SuggestionQuery =
  | { kind: "prefix"; text: string }
  | { kind: "name-lang"; base: string; langPrefix: string }
  | {
      kind: "indexed";
      base: string;
      indexDigits: string;
      closed: boolean;
      langPrefix: string | null;
    };

const LANG_PREFIX_RE = /^[a-z0-9-]*$/;
const INDEX_DIGITS_RE = /^[1-9][0-9]*$/;

const POKEMON_LANG_OPTIONS = POKEMON_NAME_LANGUAGES.map((code) => ({
  code,
  label: templateLanguageLabel(code),
})).sort((a, b) => a.label.localeCompare(b.label, "en"));

const CALENDAR_LANG_OPTIONS = [...TEMPLATE_LANGUAGES].sort((a, b) =>
  a.label.localeCompare(b.label, "en"),
);

/**
 * Indexes that resolve to a value, keyed by normalized event-Pokémon base.
 * Empty slots are omitted. An unpinned name wins over a language-pinned one.
 */
function eventPokemonIndexesFromValues(
  values: Record<string, string>,
): Record<string, EventPokemonIndex[]> {
  const byBase = new Map<string, Map<number, { name: string; pinned: boolean }>>();
  for (const [key, raw] of Object.entries(values)) {
    const name = raw.trim();
    if (!name) continue;
    const { rest, lang } = splitPlaceholderLang(key);
    const { base, index } = splitPlaceholderIndex(rest);
    if (index == null || index < 1 || !isEventPokemonBaseKey(base)) continue;
    const norm = normalizePlaceholderKey(base);
    let slots = byBase.get(norm);
    if (!slots) {
      slots = new Map();
      byBase.set(norm, slots);
    }
    const pinned = lang != null;
    const prev = slots.get(index);
    if (!prev || (prev.pinned && !pinned)) slots.set(index, { name, pinned });
  }
  const out: Record<string, EventPokemonIndex[]> = {};
  for (const [base, slots] of byBase) {
    out[base] = [...slots.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, slot]) => ({ index, name: slot.name }));
  }
  return out;
}

function parseSuggestionQuery(query: string): SuggestionQuery | null {
  const q = query.trim().toLowerCase();
  const bracket = q.indexOf("[");
  if (bracket < 0) {
    const colon = q.indexOf(":");
    if (colon < 0) return { kind: "prefix", text: q };
    const head = q.slice(0, colon);
    const langPrefix = q.slice(colon + 1);
    if (!LANG_PREFIX_RE.test(langPrefix)) return null;
    if (isEventPokemonPinnableBase(head) || head === "monthname" || head === "weekday") {
      return { kind: "name-lang", base: head, langPrefix };
    }
    return null;
  }

  const after = q.slice(bracket + 1);
  const close = after.indexOf("]");
  const indexPart = close >= 0 ? after.slice(0, close) : after;
  const langPrefix = close >= 0 && after[close + 1] === ":" ? after.slice(close + 2) : null;
  if (langPrefix != null && !LANG_PREFIX_RE.test(langPrefix)) return null;
  return {
    kind: "indexed",
    base: q.slice(0, bracket),
    indexDigits: /^[0-9]*/.exec(indexPart)?.[0] ?? "",
    closed: close >= 0,
    langPrefix,
  };
}

function languageSuggestions(
  head: string,
  label: string,
  langPrefix: string,
  values: Record<string, string> | null | undefined,
  langs: readonly { code: string; label: string }[],
): PlaceholderSuggestion[] {
  const prefix = langPrefix.toLowerCase();
  const out: PlaceholderSuggestion[] = [];
  for (const lang of langs) {
    if (prefix && !lang.code.startsWith(prefix) && !lang.label.toLowerCase().startsWith(prefix)) {
      continue;
    }
    const key = `${head}:${lang.code}`;
    const full = values ? lookupPlaceholderValue(values, key)?.trim() ?? "" : "";
    // WP summaries span one line per Pokémon; the menu shows the first.
    const [firstLine, ...more] = full.split("\n");
    const resolved = more.length ? `${firstLine} …` : firstLine;
    out.push({
      key,
      label: resolved ? `${label} · ${lang.label} · ${resolved}` : `${label} · ${lang.label}`,
    });
  }
  return out;
}

/** Null when this index is not a name slot on the current event. */
function languagePin(
  item: PlaceholderSuggestion,
  indexDigits: string,
  indexes: readonly EventPokemonIndex[],
  indexesKnown: boolean,
): { head: string; label: string } | null {
  if (!isEventPokemonPinnableBase(item.key) || !INDEX_DIGITS_RE.test(indexDigits)) return null;
  const n = Number(indexDigits);
  if (indexesKnown && !indexes.some((slot) => slot.index === n)) return null;
  return { head: `${item.key}[${n}]`, label: `${item.label || item.key} (${n})` };
}

function indexSuggestions(
  item: PlaceholderSuggestion,
  indexDigits: string,
  indexes: readonly EventPokemonIndex[],
): PlaceholderSuggestion[] {
  const label = item.label || item.key;
  return indexes
    .filter((slot) => !indexDigits || String(slot.index).startsWith(indexDigits))
    .map((slot) => ({
      key: `${item.key}[${slot.index}]`,
      label: slot.name ? `${label} (${slot.index}) · ${slot.name}` : `${label} (${slot.index})`,
    }));
}

function catalogItem(
  catalog: readonly PlaceholderSuggestion[],
  base: string,
  accept: (key: string) => boolean,
): PlaceholderSuggestion | undefined {
  return catalog.find((item) => accept(item.key) && item.key.toLowerCase() === base);
}

/**
 * Suggestions for the placeholder menu.
 * Pass resolved event-Pokémon values so indexes follow slots that exist.
 * `null` means no event is selected yet: language pins are still offered, indexes are not.
 */
export function filterPlaceholderSuggestions(
  catalog: readonly PlaceholderSuggestion[],
  query: string,
  eventPokemonValues?: Record<string, string> | null,
): PlaceholderSuggestion[] {
  const parsed = parseSuggestionQuery(query);
  if (!parsed) return [];
  const indexesKnown = eventPokemonValues != null;
  const indexesByBase = indexesKnown ? eventPokemonIndexesFromValues(eventPokemonValues) : null;
  const indexesFor = (key: string) => indexesByBase?.[normalizePlaceholderKey(key)] ?? [];

  if (parsed.kind === "name-lang") {
    const item = catalog.find((entry) => entry.key.toLowerCase() === parsed.base);
    if (!item) return [];
    const label = item.label || item.key;
    if (isCalendarNameBase(item.key)) {
      return languageSuggestions(item.key, label, parsed.langPrefix, eventPokemonValues, CALENDAR_LANG_OPTIONS);
    }
    if (!isEventPokemonPinnableBase(item.key)) return [];
    return languageSuggestions(item.key, label, parsed.langPrefix, eventPokemonValues, POKEMON_LANG_OPTIONS);
  }

  if (parsed.kind === "prefix") {
    const out: PlaceholderSuggestion[] = [];
    for (const item of catalog) {
      const key = item.key.toLowerCase();
      if (parsed.text && !key.startsWith(parsed.text)) continue;
      out.push(item);
      if (!parsed.text || key !== parsed.text) continue;
      if (isEventPokemonBaseKey(item.key)) {
        out.push(...indexSuggestions(item, "", indexesFor(item.key)));
      }
      if (isEventPokemonPinnableBase(item.key)) {
        out.push(...languageSuggestions(item.key, item.label || item.key, "", eventPokemonValues, POKEMON_LANG_OPTIONS));
      }
      if (isCalendarNameBase(item.key)) {
        out.push(...languageSuggestions(item.key, item.label || item.key, "", eventPokemonValues, CALENDAR_LANG_OPTIONS));
      }
    }
    return out;
  }

  const item = catalogItem(catalog, parsed.base, isEventPokemonBaseKey);
  if (!item) return [];
  const indexes = indexesFor(item.key);
  if (parsed.langPrefix != null) {
    const pin = languagePin(item, parsed.indexDigits, indexes, indexesKnown);
    return pin
      ? languageSuggestions(pin.head, pin.label, parsed.langPrefix, eventPokemonValues, POKEMON_LANG_OPTIONS)
      : [];
  }
  const out = indexSuggestions(item, parsed.indexDigits, indexes);
  if (!parsed.closed) return out;
  const pin = languagePin(item, parsed.indexDigits, indexes, indexesKnown);
  if (pin) out.push(...languageSuggestions(pin.head, pin.label, "", eventPokemonValues, POKEMON_LANG_OPTIONS));
  return out;
}

export function humanizePlaceholderKey(key: string): string {
  return key
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
