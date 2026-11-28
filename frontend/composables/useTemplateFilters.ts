import type { Ref } from "vue";
import type { MeetupPayload, MeetupTemplate } from "~/types";
import { templateLanguageLabel } from "~/utils/languages";

/**
 * One filter/sort implementation for "My templates" and "Browse templates".
 * Filtering happens in memory on the loaded list; the filter state is mirrored
 * into the URL query so views can be shared and survive reloads.
 */

export type TemplateFilterVariant = "mine" | "browse" | "profile";
export type TemplateSort =
  | "updated_desc"
  | "created_desc"
  | "published_desc"
  | "name_asc"
  | "likes_desc"
  /** Keep the order the server returned (the profile "Liked" view: most recently liked first). */
  | "liked_desc";
export type TemplateStatus = "all" | "published" | "private" | "shown" | "hidden";

export type FacetOption = { value: string; label: string; count: number };

const SORT_LABELS: Record<TemplateSort, string> = {
  updated_desc: "Recently updated",
  created_desc: "Newest created",
  published_desc: "Newest published",
  name_asc: "Name A–Z",
  likes_desc: "Most liked",
  liked_desc: "Recently liked",
};

const STATUS_LABELS: Record<TemplateStatus, string> = {
  all: "All",
  published: "Published",
  private: "Private",
  shown: "Visible",
  hidden: "Hidden",
};

const SORTS_BY_VARIANT: Record<TemplateFilterVariant, TemplateSort[]> = {
  mine: ["updated_desc", "created_desc", "published_desc", "name_asc"],
  browse: ["published_desc", "updated_desc", "created_desc", "likes_desc", "name_asc"],
  profile: ["published_desc", "updated_desc", "created_desc", "likes_desc", "name_asc"],
};

const DEFAULT_SORT: Record<TemplateFilterVariant, TemplateSort> = {
  mine: "updated_desc",
  browse: "published_desc",
  profile: "published_desc",
};

type FilterKey = "q" | "category" | "language" | "creator" | "status";

const payloadCache = new WeakMap<object, MeetupPayload>();

/** Parsed template payload, memoized per template object. */
export function templatePayload(t: MeetupTemplate): MeetupPayload {
  const hit = payloadCache.get(t);
  if (hit) return hit;
  let parsed: MeetupPayload;
  try {
    const raw = typeof t.payload === "string" ? JSON.parse(t.payload) : t.payload;
    parsed = (raw && typeof raw === "object" ? raw : {}) as MeetupPayload;
  } catch {
    parsed = {} as MeetupPayload;
  }
  payloadCache.set(t, parsed);
  return parsed;
}

export function templateCategory(t: MeetupTemplate): string {
  return (templatePayload(t).category || "").trim();
}

function queryStr(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return "";
}

export function useTemplateFilters(
  templates: Ref<MeetupTemplate[]>,
  opts: {
    variant: TemplateFilterVariant;
    selfId?: Ref<string | undefined | null>;
    /** Profile "Liked" view: adds the "Recently liked" sort and makes it the default. */
    likedView?: Ref<boolean>;
  },
) {
  const { variant } = opts;
  const route = useRoute();
  const { options: categoryPresets } = useEventCategories();
  const liked = computed(() => !!opts.likedView?.value);
  const sortOptions = computed<TemplateSort[]>(() =>
    liked.value ? ["liked_desc", ...SORTS_BY_VARIANT[variant]] : SORTS_BY_VARIANT[variant],
  );
  const defaultSortRef = computed<TemplateSort>(() => (liked.value ? "liked_desc" : DEFAULT_SORT[variant]));

  const q = ref("");
  const category = ref("");
  const language = ref("");
  const creator = ref("");
  const status = ref<TemplateStatus>("all");
  const sort = ref<TemplateSort>(defaultSortRef.value);

  /** Who made the template: the original's publisher for linked copies, else the owner/publisher. */
  function creatorOf(t: MeetupTemplate): { id: string; label: string; username: string } {
    const self = opts.selfId?.value || "";
    let id = "";
    let label = "";
    let username = "";
    if (variant !== "mine") {
      const p = t.publisher;
      id = p?.id || t.discordUserId || "";
      label = (p?.displayName || p?.username || "").trim();
      username = p?.username || "";
    } else if (t.origin) {
      const p = t.origin.publisher;
      id = p?.id || "";
      label = (p?.displayName || p?.username || "").trim();
      username = p?.username || "";
    } else {
      id = t.discordUserId || self;
    }
    if (id && id === self) label = "You";
    return { id, label: label || id, username };
  }

  function haystack(t: MeetupTemplate): string {
    const c = creatorOf(t);
    return [
      t.name,
      t.publishDescription || "",
      templateCategory(t),
      templateLanguageLabel(t.language),
      t.language || "",
      c.label,
      c.username,
    ]
      .join(" ")
      .toLowerCase();
  }

  const terms = computed(() =>
    q.value
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean),
  );

  function matches(t: MeetupTemplate, skip?: FilterKey): boolean {
    if (skip !== "status" && variant === "mine") {
      if (status.value === "published" && !t.publishedAt) return false;
      if (status.value === "private" && t.publishedAt) return false;
      if (status.value === "shown" && t.hidden) return false;
      if (status.value === "hidden" && !t.hidden) return false;
    }
    if (skip !== "category" && category.value) {
      if (templateCategory(t).toLowerCase() !== category.value.toLowerCase()) return false;
    }
    if (skip !== "language" && language.value) {
      if ((t.language || "").toLowerCase() !== language.value.toLowerCase()) return false;
    }
    if (skip !== "creator" && creator.value) {
      const c = creatorOf(t);
      // Older shared links carry a name instead of an id.
      const want = creator.value.toLowerCase();
      if (c.id !== creator.value && c.label.toLowerCase() !== want && c.username.toLowerCase() !== want) {
        return false;
      }
    }
    if (skip !== "q" && terms.value.length) {
      const hay = haystack(t);
      if (!terms.value.every((term) => hay.includes(term))) return false;
    }
    return true;
  }

  function compare(a: MeetupTemplate, b: MeetupTemplate): number {
    const byUpdated = (b.updatedAt || "").localeCompare(a.updatedAt || "") || b.id - a.id;
    switch (sort.value) {
      case "name_asc":
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || b.id - a.id;
      case "created_desc":
        return (b.createdAt || "").localeCompare(a.createdAt || "") || b.id - a.id;
      case "likes_desc":
        return (b.likeCount || 0) - (a.likeCount || 0) || byUpdated;
      case "published_desc": {
        const ap = a.publishedAt || "";
        const bp = b.publishedAt || "";
        if (ap && bp) return bp.localeCompare(ap) || b.id - a.id;
        if (ap) return -1;
        if (bp) return 1;
        return byUpdated;
      }
      case "updated_desc":
      default:
        return byUpdated;
    }
  }

  const filtered = computed(() => {
    const list = templates.value.filter((t) => matches(t));
    return sort.value === "liked_desc" ? list : list.sort(compare);
  });

  function countBy(skip: FilterKey, keyOf: (t: MeetupTemplate) => { value: string; label: string }) {
    const counts = new Map<string, FacetOption>();
    for (const t of templates.value) {
      if (!matches(t, skip)) continue;
      const { value, label } = keyOf(t);
      if (!value) continue;
      const key = value.toLowerCase();
      const hit = counts.get(key);
      if (hit) hit.count++;
      else counts.set(key, { value, label, count: 1 });
    }
    return counts;
  }

  /** Keep the selected value listed even when nothing matches it (e.g. from a shared URL). */
  function withSelected(list: FacetOption[], selected: string, label: (v: string) => string) {
    if (!selected || list.some((o) => o.value.toLowerCase() === selected.toLowerCase())) return list;
    return [{ value: selected, label: label(selected), count: 0 }, ...list];
  }

  const categoryFacets = computed(() => {
    const counts = countBy("category", (t) => {
      const c = templateCategory(t);
      return { value: c, label: c };
    });
    const order = new Map(categoryPresets.value.map((name, i) => [name.toLowerCase(), i]));
    const list = [...counts.values()].sort((a, b) => {
      const ai = order.get(a.value.toLowerCase()) ?? Infinity;
      const bi = order.get(b.value.toLowerCase()) ?? Infinity;
      return ai - bi || a.label.localeCompare(b.label);
    });
    return withSelected(list, category.value, (v) => v);
  });

  const languageFacets = computed(() => {
    const counts = countBy("language", (t) => {
      const code = (t.language || "").toLowerCase();
      return { value: code, label: templateLanguageLabel(code) };
    });
    const list = [...counts.values()].sort((a, b) => a.label.localeCompare(b.label));
    return withSelected(list, language.value, (v) => templateLanguageLabel(v));
  });

  const creatorFacets = computed(() => {
    const counts = countBy("creator", (t) => {
      const c = creatorOf(t);
      return { value: c.id, label: c.label };
    });
    const list = [...counts.values()].sort((a, b) => {
      if (a.label === "You") return -1;
      if (b.label === "You") return 1;
      return a.label.localeCompare(b.label);
    });
    return withSelected(list, creator.value, (v) => v);
  });

  const statusFacets = computed(() => {
    if (variant !== "mine") return [];
    const base = templates.value.filter((t) => matches(t, "status"));
    const count: Record<TemplateStatus, number> = {
      all: base.length,
      published: base.filter((t) => t.publishedAt).length,
      private: base.filter((t) => !t.publishedAt).length,
      shown: base.filter((t) => !t.hidden).length,
      hidden: base.filter((t) => t.hidden).length,
    };
    return (Object.keys(STATUS_LABELS) as TemplateStatus[]).map((value) => ({
      value,
      label: STATUS_LABELS[value],
      count: count[value],
    }));
  });

  const activeCount = computed(
    () =>
      [q.value.trim(), category.value, language.value, creator.value].filter(Boolean).length +
      (status.value !== "all" ? 1 : 0),
  );

  function reset() {
    q.value = "";
    category.value = "";
    language.value = "";
    creator.value = "";
    status.value = "all";
  }

  // ---- URL sync ----

  function filtersQuery(): Record<string, string> {
    const out: Record<string, string> = {};
    if (q.value.trim()) out.q = q.value.trim();
    if (category.value) out.category = category.value;
    if (language.value) out.language = language.value;
    if (creator.value) out.creator = creator.value;
    if (variant === "mine" && status.value !== "all") out.status = status.value;
    if (sort.value !== defaultSortRef.value) out.sort = sort.value;
    return out;
  }

  const FILTER_QUERY_KEYS = ["q", "category", "language", "creator", "status", "sort"];

  function readFromRoute() {
    q.value = queryStr(route.query.q);
    category.value = queryStr(route.query.category);
    language.value = queryStr(route.query.language).toLowerCase();
    creator.value = queryStr(route.query.creator);
    const st = queryStr(route.query.status) as TemplateStatus;
    status.value = variant === "mine" && st in STATUS_LABELS ? st : "all";
    const s = queryStr(route.query.sort) as TemplateSort;
    sort.value = sortOptions.value.includes(s) ? s : defaultSortRef.value;
  }

  function routeMatchesState(): boolean {
    const want = filtersQuery();
    return FILTER_QUERY_KEYS.every((k) => queryStr(route.query[k]) === (want[k] || ""));
  }

  /** Only touch the URL while this page owns it (not mid-navigation to another page). */
  function onOwnPage(): boolean {
    const p = route.path.replace(/\/+$/, "");
    if (variant === "browse") return p === "/templates/browse" || p.startsWith("/templates/browse/");
    if (variant === "profile") return p.startsWith("/profiles/");
    return p === "/templates";
  }

  function writeToRoute() {
    if (!onOwnPage() || routeMatchesState()) return;
    const rest: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(route.query)) {
      if (!FILTER_QUERY_KEYS.includes(k)) rest[k] = v;
    }
    void navigateTo({ path: route.path, query: { ...rest, ...filtersQuery() } }, { replace: true });
  }

  readFromRoute();

  watch(liked, () => {
    if (!sortOptions.value.includes(sort.value) || sort.value === "published_desc" || sort.value === "liked_desc") {
      sort.value = defaultSortRef.value;
    }
  });

  let qTimer: ReturnType<typeof setTimeout> | null = null;
  watch(q, () => {
    if (qTimer) clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      qTimer = null;
      writeToRoute();
    }, 300);
  });
  watch([category, language, creator, status, sort], () => writeToRoute());

  // Back/forward or a link to the same page with other filters.
  watch(
    () => FILTER_QUERY_KEYS.map((k) => queryStr(route.query[k])).join("\0"),
    () => {
      if (!onOwnPage() || qTimer || routeMatchesState()) return;
      readFromRoute();
    },
  );

  onBeforeUnmount(() => {
    if (qTimer) clearTimeout(qTimer);
  });

  return reactive({
    q,
    category,
    language,
    creator,
    status,
    sort,
    variant,
    filtered,
    total: computed(() => templates.value.length),
    activeCount,
    categoryFacets,
    languageFacets,
    creatorFacets,
    statusFacets,
    sortOptions: computed(() => sortOptions.value.map((value) => ({ value, label: SORT_LABELS[value] }))),
    reset,
    filtersQuery,
    creatorOf,
  });
}

export type TemplateFilters = ReturnType<typeof useTemplateFilters>;
