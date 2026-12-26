<script setup lang="ts">
import type {
  Club,
  ClubDiscordSettings,
  ClubEvent,
  EditMeetupInput,
  LiveEvent,
  MeetupPayload,
  MeetupDraftItem,
  MeetupTemplate,
  DraftMeetupPayload,
} from "~/types";
import type { LatLngPoint } from "~/components/LocationPicker.vue";
import {
  addMinutesToLocal,
  ensureMinMeetupEnd,
  formatLocalDateTime,
  instantToLocalInput,
  isMeetupStartInPast,
  MAX_MEETUP_DURATION_MINUTES,
  meetupDurationError,
  minMeetupStartInput,
  MIN_MEETUP_DURATION_MINUTES,
  parseLocalDateTime,
} from "~/utils/datetime";
import {
  applyPlaceholders,
  extractPlaceholderKeys,
  humanizePlaceholderKey,
  isBuiltinPlaceholder,
  isEventPokemonNameKey,
  normalizePlaceholderKey,
  resolveBuiltinPlaceholderValues,
  resolveCustomPlaceholderDefs,
  singleLineTitle,
  type PlaceholderDef,
} from "~/utils/placeholders";
import { DEFAULT_LOCATION_JITTER_METERS, parseCampfireLocation } from "~/utils/location";
import { buildMeetupBodyFromDraft, parseDraftPayload } from "~/utils/drafts";
import {
  fetchMeetupSchedule,
  isRecentlyEnded,
  isWithinLiveEventWindow,
  liveEventWindowBounds,
} from "~/utils/meetupSchedule";
import { isCampfireTokenError } from "~/composables/useSessionToken";
import { vGrow } from "~/utils/growTextarea";
import {
  TEMPLATE_LANGUAGES,
  isTemplateLanguageCode,
  type TemplateLanguageCode,
} from "~/utils/languages";

const { matchOrder: categoryMatchOrder, fixedLocalHour: isFixedLocalHourCategory } =
  useEventCategories();

const route = useRoute();
const router = useRouter();
/** True while applying /edit?clubId=&eventId= from the events pencil. */
let editDeepLinkActive = false;
/** Edit opened from a meetup’s pencil — that meetup is already chosen. */
const meetupPickerHidden = ref(false);

const props = defineProps<{
  /** When set, load this club draft into the create form. */
  draftId?: number | null;
  /** Page this flow was opened on. Create and edit are separate routes. */
  flowMode?: "create" | "edit";
}>();

const { user, loaded, ensureAuth } = useAuth();
const { api } = useApi();
const { token, authHeaders, openSettings, invalidateToken } = useSessionToken();
const { me: campfireMe, isCA, validateToken } = useCampfireSession();
const { timeZone, timeFormat, preferredClubId, preferredLanguage } = usePreferences();
const toast = useToast();

type FlowMode = "create" | "edit";

const mode = ref<FlowMode>(props.flowMode === "edit" ? "edit" : "create");
const templates = ref<MeetupTemplate[]>([]);
const clubs = ref<Club[]>([]);
const liveEvents = ref<LiveEvent[]>([]);
const clubEvents = ref<ClubEvent[]>([]);
/** Edit mode only: meetups that ended within the last hour (still editable). */
const recentlyEndedEvents = ref<ClubEvent[]>([]);
/** Meetups the edit picker offers: upcoming/ongoing plus recently ended. */
const editableEvents = computed(() => {
  const ids = new Set(clubEvents.value.map((e) => e.id));
  return [...clubEvents.value, ...recentlyEndedEvents.value.filter((e) => !ids.has(e.id))];
});
const error = ref("");
const success = ref("");
const creating = ref(false);
const confirmCreateOpen = ref(false);
const loadingEvents = ref(false);
const clubEventsInflight = ref<Promise<void> | null>(null);
const clubEventsLoadedFor = ref("");
const drafts = ref<MeetupDraftItem[]>([]);
const draftsBusy = ref(false);
const editingDraftId = ref<number | null>(null);
/** Bumped to drop in-flight hydrate/blank work that would wipe a loaded draft. */
let hydrateGen = 0;

const selectedClubId = ref("");
const selectedLiveEventId = ref("");
/** Live-event id loaded with the meetup being edited. Used to clear the link on save. */
const loadedLiveEventId = ref("");
const selectedTemplateId = ref<number | "">("");
const selectedEventId = ref("");
const originalCoverPhotoUrl = ref("");
const placeholderValues = reactive<Record<string, string>>({});
/** Language for eventPokemon translation; defaults from template / Settings, overridable on create. */
const meetupLanguage = ref<TemplateLanguageCode>(preferredLanguage.value);
const languageDirty = ref(false);

const draft = reactive({
  name: "",
  details: "",
  eventTime: "",
  eventEndTime: "",
  address: "",
  coverPhotoUrl: "",
  commentsPermissions: "ORGANIZERS_ONLY",
  allInvited: true,
  createdByCommunityAmbassador: true,
  discordChannelId: "",
  locationJitterMeters: DEFAULT_LOCATION_JITTER_METERS,
  campfireLiveEventId: "",
});
const draftLocation = ref<LatLngPoint | null>(null);
const lastDiscordSettings = ref<ClubDiscordSettings | null>(null);
const draftReady = ref(false);
const iconAutoToken = ref(0);
/** True once the user changes template or meetup fields after auto-fill. */
const detailsTouched = ref(false);
/** Suppress detailsTouched while applying live-event / template selections. */
let programmaticDepth = 0;
let programmaticUpdate = false;

function beginProgrammaticUpdate() {
  programmaticDepth++;
  programmaticUpdate = true;
}

function endProgrammaticUpdate() {
  nextTick(() => {
    programmaticDepth = Math.max(0, programmaticDepth - 1);
    if (programmaticDepth === 0) programmaticUpdate = false;
  });
}

/**
 * Only for programmatic selectedTemplateId writes that hydrate/load themselves.
 * Must NOT share programmaticUpdate — placeholder autofill sets that flag in the
 * same Vue flush as a user template pick and would skip applying the template.
 */
let suppressTemplateApplyDepth = 0;

function beginSuppressTemplateApply() {
  suppressTemplateApplyDepth++;
}

function endSuppressTemplateApply() {
  nextTick(() => {
    suppressTemplateApplyDepth = Math.max(0, suppressTemplateApplyDepth - 1);
  });
}

function setSelectedTemplateId(id: number | "") {
  beginSuppressTemplateApply();
  selectedTemplateId.value = id;
  endSuppressTemplateApply();
}

function markDetailsTouched() {
  if (!programmaticUpdate) detailsTouched.value = true;
}

onMounted(async () => {
  if (!(await ensureAuth())) {
    await navigateTo("/login");
    return;
  }
  // Claim draft-edit mode before club bootstrap so async hydrate can't clear the pin.
  if (props.draftId != null && Number.isFinite(props.draftId) && props.draftId > 0) {
    editingDraftId.value = props.draftId;
  }
  await Promise.all([loadTemplates(), loadDrafts()]);
  if (token.value) await loadCampfire();
  await applyDraftRoute();
  await applyEditDeepLink();
});

watch(token, async (t) => {
  if (t) {
    await loadCampfire();
    await applyEditDeepLink();
  }
});

watch(
  () => [route.query.clubId, route.query.eventId] as const,
  async () => {
    if (mode.value !== "edit" || !user.value || !token.value) return;
    const clubId = typeof route.query.clubId === "string" ? route.query.clubId.trim() : "";
    const eventId = typeof route.query.eventId === "string" ? route.query.eventId.trim() : "";
    if (!clubId || !eventId) {
      if (!editDeepLinkActive) meetupPickerHidden.value = false;
      return;
    }
    await applyEditDeepLink();
  },
);

watch(
  () => props.draftId,
  async (id, prev) => {
    if (!user.value) return;
    if (id == null) {
      if (editingDraftId.value != null) {
        editingDraftId.value = null;
        resetFormAfterDraft();
      }
      return;
    }
    if (id !== prev) await applyDraftRoute();
  },
);

async function loadTemplates() {
  try {
    templates.value = await api<MeetupTemplate[]>("/api/templates");
  } catch (e: any) {
    error.value = e.message || "Failed to load templates";
  }
}

async function loadDrafts() {
  if (!token.value) {
    drafts.value = [];
    return;
  }
  try {
    drafts.value = await api<MeetupDraftItem[]>("/api/drafts", {
      headers: authHeaders(),
    });
  } catch (e: any) {
    console.warn("drafts:", e.message);
    drafts.value = [];
  }
}


async function loadCampfire() {
  error.value = "";
  try {
    const ok = await validateToken({ openSettingsOnFail: false });
    if (!ok || !campfireMe.value) {
      clubs.value = [];
      liveEvents.value = [];
      error.value = "Campfire token invalid";
      openSettings({ focusToken: true });
      return;
    }
    clubs.value = await api<Club[]>("/api/campfire/clubs", { headers: authHeaders() });
    await loadLiveEvents();
    applyDefaultSelections();
  } catch (e: any) {
    clubs.value = [];
    liveEvents.value = [];
    error.value = e.message || "Campfire token invalid";
    if (isCampfireTokenError(e)) invalidateToken();
  }
}

async function loadLiveEvents() {
  if (!token.value) return;
  try {
    liveEvents.value = await api<LiveEvent[]>("/api/campfire/live-events", {
      headers: authHeaders(),
    });
  } catch (e: any) {
    liveEvents.value = [];
    console.warn("live events:", e.message);
  }
}

function applyDefaultSelections() {
  if (editDeepLinkActive) {
    if (selectedClubId.value) void loadClubEvents();
    return;
  }
  if (clubs.value.length) {
    const clubOk = clubs.value.some((c) => c.id === selectedClubId.value);
    if (!clubOk) {
      const preferred = preferredClubId.value;
      const preferredOk = !!preferred && clubs.value.some((c) => c.id === preferred);
      // Watcher on selectedClubId loads club events.
      selectedClubId.value = preferredOk ? preferred : clubs.value[0].id;
    } else {
      void loadClubEvents();
    }
  } else {
    selectedClubId.value = "";
    clubEvents.value = [];
    recentlyEndedEvents.value = [];
  }
  if (
    selectedLiveEventId.value &&
    !liveEvents.value.some((e) => e.id === selectedLiveEventId.value)
  ) {
    selectedLiveEventId.value = "";
  }
}

/** Open a specific meetup from /edit?clubId=&eventId= (events pencil). */
async function applyEditDeepLink() {
  if (mode.value !== "edit") return;
  const clubId = typeof route.query.clubId === "string" ? route.query.clubId.trim() : "";
  const eventId = typeof route.query.eventId === "string" ? route.query.eventId.trim() : "";
  if (!clubId || !eventId) return;
  if (selectedEventId.value === eventId && selectedClubId.value === clubId && meetupPickerHidden.value) {
    return;
  }
  if (!token.value || !clubs.value.length) return;
  if (!clubs.value.some((c) => c.id === clubId)) {
    error.value = "That club is not in your admin clubs.";
    return;
  }

  editDeepLinkActive = true;
  beginProgrammaticUpdate();
  editingDraftId.value = null;
  selectedClubId.value = clubId;
  selectedEventId.value = "";
  try {
    await loadClubEvents({ force: true });
    if (!editableEvents.value.some((e) => e.id === eventId)) {
      error.value = "That meetup was not found in the club’s upcoming or just-ended meetups.";
      meetupPickerHidden.value = false;
      return;
    }
    selectedEventId.value = eventId;
    meetupPickerHidden.value = true;
  } finally {
    endProgrammaticUpdate();
    editDeepLinkActive = false;
  }
}

function parsePayload(t: MeetupTemplate): MeetupPayload {
  return (typeof t.payload === "string" ? JSON.parse(t.payload) : t.payload) as MeetupPayload;
}

function templateCategory(t: MeetupTemplate): string {
  return (parsePayload(t).category || "").trim();
}

const selectedClub = computed(() =>
  clubs.value.find((c) => c.id === selectedClubId.value) || null,
);

const selectedClubDiscord = computed(
  () => selectedClub.value?.discord ?? null,
);

const selectedLiveEvent = computed(() =>
  liveEvents.value.find((e) => e.id === selectedLiveEventId.value) || null,
);

/** Linked id that is no longer in the marketable live-event list. */
const orphanLiveEventId = computed(() => {
  const id = selectedLiveEventId.value.trim();
  if (!id || liveEvents.value.some((e) => e.id === id)) return "";
  return id;
});

const liveEventCategory = computed(
  () => selectedLiveEvent.value?.category?.trim() || "",
);

/** Templates the user has not hidden, plus the current selection so a draft/edit still shows it. */
const visibleTemplates = computed(() => {
  const selectedId = Number(selectedTemplateId.value);
  return templates.value.filter((t) => !t.hidden || t.id === selectedId);
});

const hiddenTemplateCount = computed(() => templates.value.filter((t) => t.hidden).length);

/** Templates: prefer category match when a live event is selected; always list all visible. */
const filteredTemplates = computed(() => {
  const list = visibleTemplates.value;
  if (!selectedLiveEvent.value) return list;
  const cat = liveEventCategory.value;
  const order = categoryMatchOrder(cat);
  const hasExact = list.some((t) => {
    const tc = templateCategory(t);
    return !!tc && tc === cat;
  });
  const preferred = new Set(
    hasExact ? [cat] : order,
  );
  const matching = list.filter((t) => {
    const tc = templateCategory(t);
    return !tc || preferred.has(tc);
  });
  // Keep full list selectable; matching first for convenience.
  const matchIds = new Set(matching.map((t) => t.id));
  const rest = list.filter((t) => !matchIds.has(t.id));
  return [...matching, ...rest];
});

const selectedTemplate = computed(() => {
  const id = Number(selectedTemplateId.value);
  if (!id) return null;
  return templates.value.find((t) => t.id === id) || null;
});

const rawPayload = computed(() =>
  selectedTemplate.value ? parsePayload(selectedTemplate.value) : null,
);

const placeholderDefs = computed<PlaceholderDef[]>(() => {
  if (rawPayload.value) {
    return resolveCustomPlaceholderDefs(
      rawPayload.value as Record<string, unknown>,
      rawPayload.value.placeholders,
    );
  }
  // No template selected (e.g. draft whose template was deleted): still offer
  // custom tokens found in the current meetup text / saved fills.
  const fromText = resolveCustomPlaceholderDefs({
    name: draft.name,
    details: draft.details,
    address: draft.address,
    coverPhotoUrl: draft.coverPhotoUrl,
  });
  const byNorm = new Map(
    fromText.map((d) => [normalizePlaceholderKey(d.key), d] as const),
  );
  for (const k of Object.keys(placeholderValues)) {
    const norm = normalizePlaceholderKey(k);
    if (!norm || byNorm.has(norm) || isBuiltinPlaceholder(k)) continue;
    byNorm.set(norm, { key: k });
  }
  return [...byNorm.values()];
});

/** Used eventPokemon / eventPokemon[i] name tokens (editable) from template and draft. */
const eventPokemonNameDefs = computed(() => {
  const chunks: string[] = [];
  if (rawPayload.value) {
    chunks.push(
      rawPayload.value.name,
      rawPayload.value.details,
      rawPayload.value.address,
      rawPayload.value.coverPhotoUrl,
    );
  }
  chunks.push(draft.name, draft.details, draft.address, draft.coverPhotoUrl);
  return extractPlaceholderKeys(chunks.filter(Boolean).join("\n")).filter(
    isEventPokemonNameKey,
  );
});

const selectionReady = computed(
  () => placeholderDefs.value.length > 0 || eventPokemonNameDefs.value.length > 0,
);

const MAX_MEETUP_TITLE = 60;
const eventPokemonResolved = ref<Record<string, string>>({});
const eventPokemonDirty = ref<Set<string>>(new Set());
let resolveSeq = 0;
let eventPokemonResolveTimer: ReturnType<typeof setTimeout> | null = null;

/** Edit keeps {{tokens}} visible; preview shows resolved copy. */
const textViewMode = ref<"edit" | "preview">("edit");

function clockFromLocalInput(local: string): string {
  const parts = parseLocalDateTime(local);
  if (!parts) return "";
  return `${String(parts.hours).padStart(2, "0")}:${String(parts.minutes).padStart(2, "0")}`;
}

function draftCalendarDate(): string {
  const parts = parseLocalDateTime(draft.eventTime);
  if (parts) {
    return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  }
  return "";
}

function builtinPlaceholderContext() {
  const p = rawPayload.value;
  const dayParts = parseLocalDateTime(draft.eventTime);
  return {
    clubName: selectedClub.value?.name || "",
    liveEventName: selectedLiveEvent.value?.eventName || "",
    category: liveEventCategory.value || p?.category || "",
    date: dayParts
      ? { year: dayParts.year, month: dayParts.month, day: dayParts.day }
      : undefined,
    startTime: clockFromLocalInput(draft.eventTime) || p?.startTime || "",
    endTime: clockFromLocalInput(draft.eventEndTime) || p?.endTime || "",
    timeZone: timeZone.value,
    language: meetupLanguage.value || "",
    title: draft.name || "",
    address: draft.address || "",
    latitude: draftLocation.value?.lat ?? null,
    longitude: draftLocation.value?.lng ?? null,
    eventPokemonValues: eventPokemonResolved.value,
  };
}

function currentPlaceholderMap(): Record<string, string> {
  const values = resolveBuiltinPlaceholderValues(builtinPlaceholderContext());
  for (const d of placeholderDefs.value) {
    const raw = (placeholderValues[d.key] ?? "").trim();
    if (raw) values[d.key] = raw;
    else if (d.default?.trim()) values[d.key] = d.default.trim();
  }
  for (const key of eventPokemonNameDefs.value) {
    const raw = (placeholderValues[key] ?? "").trim();
    if (raw) values[key] = raw;
  }
  return values;
}

/** Resolve tokens in the editable draft text fields. */
function resolvedDraftText() {
  const map = currentPlaceholderMap();
  return {
    name: singleLineTitle(applyPlaceholders(draft.name, map)),
    details: applyPlaceholders(draft.details, map),
    address: applyPlaceholders(draft.address, map),
    coverPhotoUrl: applyPlaceholders(draft.coverPhotoUrl, map),
  };
}

const previewText = computed(() => resolvedDraftText());

const resolvedNameLen = computed(() => [...previewText.value.name].length);
const resolvedDetailsLen = computed(() => [...previewText.value.details].length);
const postLengthBlocked = computed(() => resolvedNameLen.value > MAX_MEETUP_TITLE);

function collectEventPokemonNameOverrides(): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const key of eventPokemonNameDefs.value) {
    if (!eventPokemonDirty.value.has(normalizePlaceholderKey(key))) continue;
    const raw = (placeholderValues[key] ?? "").trim();
    if (raw) overrides[key] = raw;
  }
  return overrides;
}

function applyMeetupLanguage(code: string | null | undefined, opts?: { force?: boolean }) {
  if (!opts?.force && languageDirty.value) return;
  if (isTemplateLanguageCode(code || "")) {
    meetupLanguage.value = code as TemplateLanguageCode;
    return;
  }
  if (opts?.force || !meetupLanguage.value) {
    meetupLanguage.value = preferredLanguage.value;
  }
}

function onMeetupLanguageInput() {
  languageDirty.value = true;
  markDetailsTouched();
}

function onTitleInput(value: string) {
  if (textViewMode.value === "preview") return;
  draft.name = value;
}

function onDetailsInput(value: string) {
  if (textViewMode.value === "preview") return;
  draft.details = value;
}

function onAddressChange(value: string) {
  if (textViewMode.value === "preview") return;
  draft.address = value;
}

/** Prefs/user load after setup — keep the select in sync until the user overrides it. */
watch(
  preferredLanguage,
  () => {
    if (languageDirty.value) return;
    applyMeetupLanguage(selectedTemplate.value?.language, { force: true });
  },
);

async function refreshEventPokemonResolve() {
  const liveName = selectedLiveEvent.value?.eventName || "";
  const category = liveEventCategory.value || rawPayload.value?.category || "";
  const language = meetupLanguage.value || "";
  const nameOverrides = collectEventPokemonNameOverrides();
  const seq = ++resolveSeq;
  if (!liveName && !category && !Object.keys(nameOverrides).length) {
    eventPokemonResolved.value = {};
    return;
  }
  try {
    const res = await api<{ values: Record<string, string> }>(
      "/api/placeholders/resolve",
      {
        method: "POST",
        body: JSON.stringify({
          liveEventName: liveName,
          category,
          language,
          ...(Object.keys(nameOverrides).length
            ? { eventPokemonValues: nameOverrides }
            : {}),
        }),
      },
    );
    if (seq !== resolveSeq) return;
    eventPokemonResolved.value = res.values || {};
    // Auto-fill must not flip detailsTouched (blocks live-event template re-select).
    beginProgrammaticUpdate();
    try {
      for (const key of eventPokemonNameDefs.value) {
        if (eventPokemonDirty.value.has(normalizePlaceholderKey(key))) continue;
        let fill = "";
        for (const [k, val] of Object.entries(res.values || {})) {
          if (normalizePlaceholderKey(k) === normalizePlaceholderKey(key)) {
            fill = val;
            break;
          }
        }
        placeholderValues[key] = fill;
      }
    } finally {
      endProgrammaticUpdate();
    }
  } catch {
    if (seq !== resolveSeq) return;
    eventPokemonResolved.value = {};
  }
}

function onEventPokemonInput(key: string) {
  eventPokemonDirty.value.add(normalizePlaceholderKey(key));
  if (eventPokemonResolveTimer != null) clearTimeout(eventPokemonResolveTimer);
  eventPokemonResolveTimer = setTimeout(() => {
    eventPokemonResolveTimer = null;
    void refreshEventPokemonResolve();
  }, 250);
}

function placeholderRequired(d: PlaceholderDef): boolean {
  return !(d.default || "").trim();
}

function collectPlaceholderOverrides(): Record<string, string> {
  const customValues: Record<string, string> = {};
  for (const d of placeholderDefs.value) {
    const raw = (placeholderValues[d.key] ?? "").trim();
    const fallback = (d.default || "").trim();
    if (raw || fallback) customValues[d.key] = raw || fallback;
  }
  for (const key of eventPokemonNameDefs.value) {
    const raw = (placeholderValues[key] ?? "").trim();
    if (raw) customValues[key] = raw;
  }
  return customValues;
}

function validatePlaceholdersForPost(): string | null {
  for (const d of placeholderDefs.value) {
    if (!placeholderRequired(d)) continue;
    if (!(placeholderValues[d.key] ?? "").trim()) {
      return `Fill required placeholder: ${d.label || humanizePlaceholderKey(d.key)}`;
    }
  }
  for (const key of eventPokemonNameDefs.value) {
    if (!(placeholderValues[key] ?? "").trim()) {
      return `Fill required placeholder: ${humanizePlaceholderKey(key)}`;
    }
  }
  if (postLengthBlocked.value) {
    return `Title is over ${MAX_MEETUP_TITLE} characters after placeholders`;
  }
  return null;
}

watch(
  () =>
    [
      selectedLiveEvent.value?.eventName || "",
      liveEventCategory.value,
      meetupLanguage.value,
      selectedTemplateId.value,
    ] as const,
  () => {
    void refreshEventPokemonResolve();
  },
);

/** Prefill editable eventPokemon fields when the token is newly typed into the draft. */
watch(
  eventPokemonNameDefs,
  (keys) => {
    const resolved = eventPokemonResolved.value;
    beginProgrammaticUpdate();
    try {
      for (const key of keys) {
        if (eventPokemonDirty.value.has(normalizePlaceholderKey(key))) continue;
        if ((placeholderValues[key] ?? "").trim()) continue;
        let fill = "";
        for (const [k, val] of Object.entries(resolved)) {
          if (normalizePlaceholderKey(k) === normalizePlaceholderKey(key)) {
            fill = val;
            break;
          }
        }
        if (fill) placeholderValues[key] = fill;
      }
    } finally {
      endProgrammaticUpdate();
    }
    if (
      keys.length &&
      !Object.keys(resolved).length &&
      (selectedLiveEvent.value?.eventName || liveEventCategory.value)
    ) {
      void refreshEventPokemonResolve();
    }
  },
  { deep: true },
);

// Sync flush: a draft load sets selectedLiveEventId and then pins its saved
// eventPokemon values as dirty. A deferred reset would run after that and drop
// the pins, so the next resolve would overwrite the saved Pokémon names.
watch(
  selectedLiveEventId,
  () => {
    eventPokemonDirty.value = new Set();
  },
  { flush: "sync" },
);

async function resolveSchedule(opts?: {
  liveEvent?: LiveEvent | null;
  startTime?: string;
  endTime?: string;
  date?: string;
}) {
  return fetchMeetupSchedule(api, {
    timeZone: timeZone.value,
    liveEvent: opts?.liveEvent ?? selectedLiveEvent.value,
    startTime: opts?.startTime,
    endTime: opts?.endTime,
    date: opts?.date,
  });
}

function resetPlaceholders() {
  for (const k of Object.keys(placeholderValues)) delete placeholderValues[k];
  for (const d of placeholderDefs.value) {
    placeholderValues[d.key] = "";
  }
}

type HydrateOpts = { force?: boolean };

function draftEditBlocksBootstrap(opts?: HydrateOpts) {
  // Saved-draft edit owns the form; club/live-event bootstrap must not replace it.
  // User-initiated template changes pass { force: true }.
  return editingDraftId.value != null && !opts?.force;
}

async function blankDraftStandalone(opts?: HydrateOpts) {
  if (draftEditBlocksBootstrap(opts)) return;
  const gen = hydrateGen;
  draft.name = "";
  draft.details = "";
  draft.address = "";
  draft.coverPhotoUrl = "";
  draft.commentsPermissions = "ORGANIZERS_ONLY";
  draft.allInvited = true;
  draft.createdByCommunityAmbassador = true;
  draft.discordChannelId = "";
  const times = await resolveSchedule({ liveEvent: null });
  if (gen !== hydrateGen || draftEditBlocksBootstrap(opts)) return;
  draft.eventTime = times.eventTime;
  draft.eventEndTime = times.eventEndTime;
  draft.locationJitterMeters = DEFAULT_LOCATION_JITTER_METERS;
  draft.campfireLiveEventId = "";
  draftLocation.value = null;
}

async function blankDraftFromLiveEvent(ev: LiveEvent, opts?: HydrateOpts) {
  if (draftEditBlocksBootstrap(opts)) return;
  const gen = hydrateGen;
  draft.name = "";
  draft.details = "";
  draft.address = "";
  draft.coverPhotoUrl = "";
  draft.commentsPermissions = "ORGANIZERS_ONLY";
  draft.allInvited = true;
  draft.createdByCommunityAmbassador = true;
  draft.discordChannelId = "";
  const times = await resolveSchedule({ liveEvent: ev });
  if (gen !== hydrateGen || draftEditBlocksBootstrap(opts)) return;
  draft.eventTime = times.eventTime;
  draft.eventEndTime = times.eventEndTime;
  draft.locationJitterMeters = DEFAULT_LOCATION_JITTER_METERS;
  draft.campfireLiveEventId = ev.id;
  draftLocation.value = null;
}

async function blankDraftForSelection(opts?: HydrateOpts) {
  if (draftEditBlocksBootstrap(opts)) return;
  if (selectedLiveEvent.value) await blankDraftFromLiveEvent(selectedLiveEvent.value, opts);
  else await blankDraftStandalone(opts);
}

function sameTemplateSelection(a: number | "", b: number | "") {
  if (a === "" && b === "") return true;
  return Number(a) === Number(b) && Number(a) > 0;
}

async function hydrateDraft(opts?: HydrateOpts) {
  if (draftEditBlocksBootstrap(opts)) return;

  if (!selectedClub.value) {
    draftReady.value = false;
    draftLocation.value = null;
    return;
  }

  const gen = ++hydrateGen;
  const templateIdAtStart = selectedTemplateId.value;
  const ev = selectedLiveEvent.value;
  const raw = rawPayload.value;
  if (selectedTemplate.value && raw) {
    const times = await resolveSchedule({
      liveEvent: ev,
      startTime: raw.startTime || raw.eventTime,
      endTime: raw.endTime || raw.eventEndTime,
    });
    if (gen !== hydrateGen || draftEditBlocksBootstrap(opts)) return;
    // Template changed while schedule was in flight (often a user pick blocked by
    // programmaticUpdate). Re-apply the current selection instead of stale payload.
    if (!sameTemplateSelection(selectedTemplateId.value, templateIdAtStart)) {
      detailsTouched.value = true;
      void hydrateDraft({ force: true });
      return;
    }
    // Load raw template copy so {{placeholders}} stay visible until Preview / submit.
    draft.name = raw.name || "";
    draft.details = raw.details || "";
    draft.address = raw.address || "";
    draft.coverPhotoUrl = raw.coverPhotoUrl || "";
    iconAutoToken.value += 1;
    draft.commentsPermissions = raw.commentsPermissions || "ORGANIZERS_ONLY";
    draft.allInvited = raw.allInvited ?? true;
    draft.createdByCommunityAmbassador = raw.createdByCommunityAmbassador ?? true;
    draft.discordChannelId = (raw.discordChannelId || "").trim();
    draft.eventTime = times.eventTime;
    draft.eventEndTime = times.eventEndTime;
    draft.campfireLiveEventId = ev?.id || "";
    draft.locationJitterMeters =
      raw.locationJitterMeters != null
        ? raw.locationJitterMeters
        : DEFAULT_LOCATION_JITTER_METERS;

    if (raw.latitude != null && raw.longitude != null) {
      draftLocation.value = { lat: raw.latitude, lng: raw.longitude };
    } else {
      draftLocation.value = null;
    }

    textViewMode.value = "edit";
    draftReady.value = true;
    syncDiscordChannelFromSettings();
    return;
  }

  if (!draftReady.value) {
    await blankDraftForSelection(opts);
    if (gen !== hydrateGen || draftEditBlocksBootstrap(opts)) return;
    if (!sameTemplateSelection(selectedTemplateId.value, templateIdAtStart)) {
      detailsTouched.value = true;
      void hydrateDraft({ force: true });
      return;
    }
    syncDiscordChannelFromSettings();
  } else if (ev) {
    const times = await resolveSchedule({ liveEvent: ev });
    if (gen !== hydrateGen || draftEditBlocksBootstrap(opts)) return;
    if (!sameTemplateSelection(selectedTemplateId.value, templateIdAtStart)) {
      detailsTouched.value = true;
      void hydrateDraft({ force: true });
      return;
    }
    draft.eventTime = times.eventTime;
    draft.eventEndTime = times.eventEndTime;
    draft.campfireLiveEventId = ev.id;
  } else {
    if (!sameTemplateSelection(selectedTemplateId.value, templateIdAtStart)) {
      detailsTouched.value = true;
      void hydrateDraft({ force: true });
      return;
    }
    draft.campfireLiveEventId = "";
  }
  draftReady.value = true;
}

function autoSelectTemplate(force = false) {
  if (selectedTemplateId.value && !force) return;
  const cat = liveEventCategory.value;
  let next: number | "" = "";
  if (cat) {
    for (const want of categoryMatchOrder(cat)) {
      const hit = templates.value.find((t) => !t.hidden && templateCategory(t) === want);
      if (hit) {
        next = hit.id;
        break;
      }
    }
  }
  setSelectedTemplateId(next);
  if (!languageDirty.value) {
    const tpl = next
      ? templates.value.find((t) => t.id === next)
      : null;
    applyMeetupLanguage(tpl?.language, { force: true });
  }
}

/** Apply live-event → template auto-select + hydrate (safe during other programmatic work). */
function syncTemplateForLiveEvent() {
  if (mode.value === "edit" || editingDraftId.value != null) return;
  if (detailsTouched.value) {
    beginProgrammaticUpdate();
    void hydrateDraft().finally(() => endProgrammaticUpdate());
    return;
  }
  beginProgrammaticUpdate();
  languageDirty.value = false;
  if (selectedLiveEvent.value) {
    autoSelectTemplate(true);
  } else {
    setSelectedTemplateId("");
    applyMeetupLanguage(undefined, { force: true });
  }
  // After template id updates so custom placeholder keys match the new payload.
  resetPlaceholders();
  // Re-apply even when the template id is unchanged (new event times / name).
  void hydrateDraft().finally(() => endProgrammaticUpdate());
}

/** Apply selected template onto the meetup being edited (keeps its calendar day). */
async function applyTemplateToEdit() {
  const templateIdAtStart = selectedTemplateId.value;
  const raw = rawPayload.value;
  if (!raw || !selectedEventId.value || !draftReady.value) return;

  const times = await resolveSchedule({
    liveEvent: selectedLiveEvent.value,
    startTime: raw.startTime || raw.eventTime,
    endTime: raw.endTime || raw.eventEndTime,
    date: draftCalendarDate() || undefined,
  });

  if (!sameTemplateSelection(selectedTemplateId.value, templateIdAtStart)) {
    if (selectedTemplateId.value && selectedEventId.value && draftReady.value) {
      void applyTemplateToEdit();
    }
    return;
  }

  draft.name = raw.name || "";
  draft.details = raw.details || "";
  draft.address = raw.address || "";
  draft.coverPhotoUrl = raw.coverPhotoUrl || "";
  iconAutoToken.value += 1;
  draft.commentsPermissions = raw.commentsPermissions || "ORGANIZERS_ONLY";
  draft.allInvited = raw.allInvited ?? true;
  draft.createdByCommunityAmbassador = raw.createdByCommunityAmbassador ?? true;
  draft.discordChannelId = (raw.discordChannelId || "").trim();
  draft.eventTime = times.eventTime;
  draft.eventEndTime = times.eventEndTime;
  if (raw.latitude != null && raw.longitude != null) {
    draftLocation.value = { lat: raw.latitude, lng: raw.longitude };
  }
  textViewMode.value = "edit";
  syncDiscordChannelFromSettings();
}

function onDiscordChannelsLoaded(settings: ClubDiscordSettings) {
  lastDiscordSettings.value = settings;
  const current = (draft.discordChannelId || "").trim();
  const ids = new Set((settings.channels || []).map((c) => c.id));
  if (current && ids.has(current)) return;
  const clubDefault = (settings.discordChannelId || "").trim();
  // Auto channel pick must not flip detailsTouched (blocks live-event template re-select).
  beginProgrammaticUpdate();
  try {
    if (current && !ids.has(current)) {
      // Channel isn't on this club — leave unset rather than guessing another.
      draft.discordChannelId = "";
      return;
    }
    if (!current && clubDefault && ids.has(clubDefault)) {
      draft.discordChannelId = clubDefault;
    }
  } finally {
    endProgrammaticUpdate();
  }
}

function syncDiscordChannelFromSettings() {
  if (lastDiscordSettings.value) onDiscordChannelsLoaded(lastDiscordSettings.value);
}

/** Only send a channel id that belongs to the selected club's Discord integration. */
function resolvedDiscordChannelId(): string {
  const id = (draft.discordChannelId || "").trim();
  if (!id) return "";
  const settings = lastDiscordSettings.value;
  if (!settings?.available) return "";
  if (!(settings.channels || []).some((c) => c.id === id)) return "";
  return id;
}

watch(selectedClubId, () => {
  if (mode.value === "edit") {
    if (!editDeepLinkActive && meetupPickerHidden.value) {
      meetupPickerHidden.value = false;
      if (route.query.eventId) void router.replace({ path: "/edit", query: {} });
    }
    selectedEventId.value = "";
    setSelectedTemplateId("");
    for (const k of Object.keys(placeholderValues)) delete placeholderValues[k];
    clearEditDraft();
    void loadClubEvents();
    return;
  }
  void loadClubEvents();
  if (editingDraftId.value != null) return;
  // Only bootstrap the form on first club pick — changing clubs must not wipe
  // cover photo / details the user already filled in.
  if (!draftReady.value && selectedClub.value) {
    beginProgrammaticUpdate();
    void hydrateDraft().finally(() => endProgrammaticUpdate());
  }
});

watch(preferredClubId, (preferred) => {
  if (!preferred || !clubs.value.length) return;
  if (!clubs.value.some((c) => c.id === preferred)) return;
  if (selectedClubId.value === preferred) return;
  selectedClubId.value = preferred;
});

watch(selectedLiveEventId, (id) => {
  if (mode.value === "edit") {
    // Keep the rest of the meetup. Only the association follows the picker.
    if (draftReady.value && selectedEventId.value) {
      draft.campfireLiveEventId = (id || "").trim();
    }
    return;
  }
  // Don't skip when programmaticUpdate is set — club bootstrap often awaits
  // meetup-schedule with that flag held, and the live-event change must still
  // auto-select/apply a template.
  syncTemplateForLiveEvent();
});

watch(templates, () => {
  if (mode.value === "edit" || editingDraftId.value != null) return;
  if (detailsTouched.value || !selectedLiveEvent.value) return;
  syncTemplateForLiveEvent();
});

watch(selectedTemplateId, (id) => {
  // Programmatic id writes (live-event auto-select, draft restore, mode switch)
  // hydrate/load themselves — don't re-apply here. Do NOT gate on
  // programmaticUpdate: placeholder autofill sets that in the same flush as a
  // user pick and would skip applying when no live event is selected.
  if (suppressTemplateApplyDepth > 0) return;
  markDetailsTouched();
  resetPlaceholders();
  languageDirty.value = false;
  applyMeetupLanguage(selectedTemplate.value?.language, { force: true });
  textViewMode.value = "edit";
  if (mode.value === "edit") {
    if (id && selectedEventId.value && draftReady.value) {
      void applyTemplateToEdit();
    }
    return;
  }
  if (!id) {
    if (selectedClub.value) {
      // force: allow clearing when editing a saved draft
      void blankDraftForSelection({ force: true }).then(() => {
        draftReady.value = true;
      });
    } else {
      draftReady.value = false;
      draftLocation.value = null;
    }
    return;
  }
  // force: user picked a template — apply even while editing a saved draft
  void hydrateDraft({ force: true });
});

watch(
  () => [
    draft.name,
    draft.details,
    draft.address,
    draft.coverPhotoUrl,
    draft.eventTime,
    draft.eventEndTime,
    draft.commentsPermissions,
    draft.allInvited,
    draft.createdByCommunityAmbassador,
    draft.discordChannelId,
    draft.locationJitterMeters,
    draftLocation.value?.lat,
    draftLocation.value?.lng,
    JSON.stringify(placeholderValues),
  ],
  () => markDetailsTouched(),
  { flush: "sync" },
);

watch(selectedEventId, (id) => {
  if (mode.value !== "edit") return;
  setSelectedTemplateId("");
  for (const k of Object.keys(placeholderValues)) delete placeholderValues[k];
  if (!id) {
    clearEditDraft();
    return;
  }
  const ev = editableEvents.value.find((e) => e.id === id);
  if (ev) void loadDraftFromClubEvent(ev);
});

watch(mode, (next, prev) => {
  if (next === prev) return;
  if (next !== "edit") meetupPickerHidden.value = false;
  error.value = "";
  success.value = "";
  editingDraftId.value = null;
  selectedEventId.value = "";
  detailsTouched.value = false;
  beginProgrammaticUpdate();
  setSelectedTemplateId("");
  for (const k of Object.keys(placeholderValues)) delete placeholderValues[k];
  clearEditDraft();
  void loadClubEvents();
  if (next === "create" && selectedClub.value) {
    void hydrateDraft().finally(() => endProgrammaticUpdate());
    return;
  }
  endProgrammaticUpdate();
});

const canCreate = computed(
  () =>
    mode.value === "create" &&
    !!token.value &&
    draftReady.value &&
    !!selectedClubId.value &&
    !!draftLocation.value &&
    !!draft.eventTime &&
    !!draft.eventEndTime &&
    !!draft.name.trim() &&
    !liveEventWindowError.value &&
    !startPastError.value,
);

const canSaveDraft = computed(
  () => canCreate.value && !!selectedClub.value?.amIAdmin,
);

const canSaveEdit = computed(
  () =>
    mode.value === "edit" &&
    !!token.value &&
    draftReady.value &&
    !!selectedEventId.value &&
    !!draftLocation.value &&
    !!draft.eventTime &&
    !!draft.eventEndTime &&
    !!draft.name.trim() &&
    !liveEventWindowError.value,
);

/** Earliest allowed end for `<input type="datetime-local" :min>`. */
const minEndTime = computed(() =>
  draft.eventTime ? ensureMinMeetupEnd(draft.eventTime, null) : "",
);

/** Latest allowed end for `<input type="datetime-local" :max>`. */
const maxEndTime = computed(() =>
  draft.eventTime ? addMinutesToLocal(draft.eventTime, MAX_MEETUP_DURATION_MINUTES) : "",
);

const durationError = computed(() => {
  if (!draft.eventTime || !draft.eventEndTime) return "";
  return meetupDurationError(draft.eventTime, draft.eventEndTime) ?? "";
});

const minStartTime = computed(() =>
  mode.value === "create" ? minMeetupStartInput(timeZone.value) : "",
);

const startPastError = computed(() => {
  if (mode.value !== "create" || !draft.eventTime) return "";
  return isMeetupStartInPast(draft.eventTime, timeZone.value) ? "start time is in the past" : "";
});

const selectedLiveEventWindowLabel = computed(() => {
  const ev = selectedLiveEvent.value;
  const bounds = liveEventWindowBounds(ev?.windowStart, ev?.windowEnd);
  if (!bounds) return "";
  return `${formatLocalDateTime(bounds.start, timeFormat.value)} - ${formatLocalDateTime(bounds.end, timeFormat.value)}`;
});

const liveEventWindowError = computed(() => {
  const ev = selectedLiveEvent.value;
  const label = selectedLiveEventWindowLabel.value;
  if (!ev || !label || !draft.eventTime || !draft.eventEndTime) return "";
  if (isWithinLiveEventWindow(draft.eventTime, draft.eventEndTime, ev.windowStart, ev.windowEnd)) {
    return "";
  }
  return `Outside live event window (${label})`;
});

function validateDraft(): string | null {
  if (!token.value) return "missing-token";
  if (!selectedClubId.value) return "Pick a club";
  if (mode.value === "edit") {
    if (!selectedEventId.value) return "Pick a meetup to edit";
  }
  if (!draftLocation.value) return "Set a location";
  if (!draft.name.trim()) return "Title is required";
  if (!draft.eventTime) return "Start time is required";
  if (!draft.eventEndTime) return "End time is required";
  if (mode.value === "create" && isMeetupStartInPast(draft.eventTime, timeZone.value)) {
    return "start time is in the past";
  }
  draft.eventEndTime = ensureMinMeetupEnd(draft.eventTime, draft.eventEndTime);
  const durationIssue = meetupDurationError(draft.eventTime, draft.eventEndTime);
  if (durationIssue) return durationIssue;
  if (liveEventWindowError.value) return liveEventWindowError.value;
  return null;
}

watch(
  () => user.value?.timeZone,
  (next, prev) => {
    if (!prev || !next || prev === next) return;
    void loadLiveEvents();
  },
);

watch(
  () => draft.eventTime,
  (start) => {
    if (!start || programmaticUpdate) return;
    draft.eventEndTime = ensureMinMeetupEnd(start, draft.eventEndTime);
  },
);

watch(
  () => draft.eventEndTime,
  (end) => {
    if (!draft.eventTime || programmaticUpdate) return;
    const next = ensureMinMeetupEnd(draft.eventTime, end);
    if (next !== (end || "")) draft.eventEndTime = next;
  },
);

function isoToLocalInput(iso: string | undefined | null): string {
  return instantToLocalInput(iso, timeZone.value);
}

function clearEditDraft() {
  draftReady.value = false;
  draftLocation.value = null;
  originalCoverPhotoUrl.value = "";
  draft.name = "";
  draft.details = "";
  draft.eventTime = "";
  draft.eventEndTime = "";
  draft.address = "";
  draft.coverPhotoUrl = "";
  draft.commentsPermissions = "ORGANIZERS_ONLY";
  draft.allInvited = true;
  draft.createdByCommunityAmbassador = true;
  draft.discordChannelId = "";
  draft.campfireLiveEventId = "";
  draft.locationJitterMeters = 0;
  loadedLiveEventId.value = "";
  selectedLiveEventId.value = "";
}

function onPlaceSelected(place: { lat: number; lng: number; label?: string }) {
  if (place.label) draft.address = place.label;
}

async function loadRecentlyEndedEvents(clubId: string): Promise<ClubEvent[]> {
  try {
    const res = await api<{ events: ClubEvent[] }>(
      `/api/campfire/clubs/${encodeURIComponent(clubId)}/events?first=25&feed=past`,
      { headers: authHeaders() },
    );
    const now = Date.now();
    return (res.events || []).filter((ev) => isRecentlyEnded(ev, now));
  } catch (e: any) {
    console.warn("recently ended club events:", e.message);
    return [];
  }
}

async function loadClubEvents(opts?: { force?: boolean }) {
  const clubId = selectedClubId.value;
  const withPast = mode.value === "edit";
  // The edit picker also needs the past feed, so the cache is per mode.
  const key = `${clubId}:${withPast ? "edit" : "create"}`;
  if (!token.value || !clubId) {
    clubEvents.value = [];
    recentlyEndedEvents.value = [];
    clubEventsLoadedFor.value = "";
    return;
  }
  if (!opts?.force && clubEventsLoadedFor.value === key && !loadingEvents.value) {
    return;
  }
  if (clubEventsInflight.value && clubEventsLoadedFor.value === key) {
    return clubEventsInflight.value;
  }

  loadingEvents.value = true;
  clubEventsLoadedFor.value = key;
  const run = (async () => {
    try {
      const [res, ended] = await Promise.all([
        api<{ events: ClubEvent[] }>(
          `/api/campfire/clubs/${encodeURIComponent(clubId)}/events?first=100`,
          { headers: authHeaders() },
        ),
        withPast ? loadRecentlyEndedEvents(clubId) : Promise.resolve([]),
      ]);
      if (selectedClubId.value !== clubId) return;
      clubEvents.value = res.events || [];
      recentlyEndedEvents.value = ended;
    } catch (e: any) {
      if (selectedClubId.value !== clubId) return;
      if (mode.value === "edit") {
        error.value = e.message || "Failed to load club meetups";
      } else {
        console.warn("club events:", e.message);
      }
      if (isCampfireTokenError(e)) invalidateToken();
      clubEvents.value = [];
      recentlyEndedEvents.value = [];
      clubEventsLoadedFor.value = "";
    } finally {
      if (selectedClubId.value === clubId) loadingEvents.value = false;
      clubEventsInflight.value = null;
    }
  })();
  clubEventsInflight.value = run;
  return run;
}

/** Live event IDs that already have an upcoming meetup in the selected club. */
const liveEventIdsWithMeetup = computed(() => {
  const ids = new Set<string>();
  for (const ev of clubEvents.value) {
    const id = (ev.campfireLiveEventId || "").trim();
    if (id) ids.add(id);
  }
  return ids;
});

/** Live event IDs that already have a draft in the selected club. */
const liveEventIdsWithDraft = computed(() => {
  const clubId = selectedClubId.value;
  const ids = new Set<string>();
  if (!clubId) return ids;
  for (const item of drafts.value) {
    if (item.clubId !== clubId) continue;
    const id = (parseDraftPayload(item).liveEventId || "").trim();
    if (id) ids.add(id);
  }
  return ids;
});

function liveEventOptionLabel(ev: LiveEvent) {
  const hasMeetup = liveEventIdsWithMeetup.value.has(ev.id);
  const hasDraft = liveEventIdsWithDraft.value.has(ev.id);
  if (hasMeetup && hasDraft) return `${ev.eventName} (has meetup) (has draft)`;
  if (hasMeetup) return `${ev.eventName} (has meetup)`;
  if (hasDraft) return `${ev.eventName} (has draft)`;
  return ev.eventName;
}

async function loadDraftFromClubEvent(ev: ClubEvent) {
  draft.name = ev.name || "";
  draft.details = ev.details || "";
  draft.address = ev.address || "";
  draft.coverPhotoUrl = ev.coverPhotoUrl || "";
  originalCoverPhotoUrl.value = ev.coverPhotoUrl || "";
  draft.commentsPermissions = ev.commentsPermissions || "ORGANIZERS_ONLY";
  draft.allInvited = ev.allInvited ?? true;
  draft.createdByCommunityAmbassador = ev.createdByCommunityAmbassador ?? true;
  draft.discordChannelId = (ev.discordChannelId || "").trim();
  const liveId = (ev.campfireLiveEventId || "").trim();
  draft.campfireLiveEventId = liveId;
  loadedLiveEventId.value = liveId;
  draft.locationJitterMeters = 0;
  draftLocation.value = parseCampfireLocation(ev.location);
  if (selectedLiveEventId.value !== liveId) {
    selectedLiveEventId.value = liveId;
  }

  const start = isoToLocalInput(ev.eventTime);
  const end = isoToLocalInput(ev.eventEndTime);
  const live =
    liveEvents.value.find((e) => e.id === (ev.campfireLiveEventId || "")) || null;
  const fixedHour =
    live?.fixedLocalHour === true ||
    isFixedLocalHourCategory(live?.category || "");
  // Raid Hour / Spotlight / Max Monday are always 18:00–19:00 local. Campfire
  // may store the worldwide UTC window instead — keep the calendar day, fix clocks.
  if (fixedHour) {
    const times = await resolveSchedule({
      liveEvent: live,
      date: start ? start.slice(0, 10) : undefined,
      startTime: "18:00",
      endTime: "19:00",
    });
    draft.eventTime = times.eventTime;
    draft.eventEndTime = times.eventEndTime;
  } else {
    draft.eventTime = start;
    draft.eventEndTime = end;
  }
  draftReady.value = true;
  syncDiscordChannelFromSettings();
}

function clubEventOptionLabel(ev: ClubEvent) {
  let local = isoToLocalInput(ev.eventTime);
  const live = liveEvents.value.find((e) => e.id === (ev.campfireLiveEventId || ""));
  const fixedHour =
    live?.fixedLocalHour === true ||
    isFixedLocalHourCategory(live?.category || "");
  if (live && fixedHour && local) {
    // Show the real meetup hour, not Campfire's worldwide window.
    local = `${local.slice(0, 10)}T18:00`;
  }
  const when = local ? formatLocalDateTime(local, timeFormat.value) : "";
  const label = when && when !== "—" ? `${ev.name} · ${when}` : ev.name;
  return isRecentlyEnded(ev) ? `${label} · ended` : label;
}

function editLiveEventFields(): Pick<
  EditMeetupInput,
  "campfireLiveEventId" | "clearCampfireLiveEvent"
> {
  const liveId = (
    mode.value === "edit"
      ? selectedLiveEventId.value
      : draft.campfireLiveEventId || selectedLiveEventId.value
  ).trim();
  if (liveId) return { campfireLiveEventId: liveId };
  if (mode.value === "edit" && loadedLiveEventId.value.trim()) {
    return { clearCampfireLiveEvent: true };
  }
  return {};
}

function buildEditBody(): EditMeetupInput {
  const cover = draft.coverPhotoUrl || "";
  const photoChanged = cover !== (originalCoverPhotoUrl.value || "");
  const customValues = collectPlaceholderOverrides();
  return {
    name: draft.name.trim(),
    details: draft.details,
    eventTime: draft.eventTime,
    eventEndTime: draft.eventEndTime || undefined,
    latitude: draftLocation.value!.lat,
    longitude: draftLocation.value!.lng,
    address: draft.address || undefined,
    coverPhotoUrl: photoChanged ? cover || undefined : undefined,
    commentsPermissions: draft.commentsPermissions || undefined,
    ...editLiveEventFields(),
    allInvited: draft.allInvited,
    // Only CAs may set the flag; the server drops it for anyone else.
    ...(isCA.value ? { createdByCommunityAmbassador: draft.createdByCommunityAmbassador } : {}),
    ...(resolvedDiscordChannelId()
      ? { discordChannelId: resolvedDiscordChannelId() }
      : {}),
    hasEventPhotoChanged: photoChanged,
    clubName: selectedClub.value?.name || undefined,
    liveEventName: selectedLiveEvent.value?.eventName || undefined,
    category: liveEventCategory.value || rawPayload.value?.category || undefined,
    timeZone: timeZone.value,
    language: meetupLanguage.value || undefined,
    ...(Object.keys(customValues).length ? { placeholderValues: customValues } : {}),
  };
}

function buildDraftPayload(): DraftMeetupPayload {
  const customValues = collectPlaceholderOverrides();
  return {
    templateName: selectedTemplate.value?.name || "Custom",
    ...(selectedTemplate.value ? { templateId: selectedTemplate.value.id } : {}),
    clubId: selectedClubId.value,
    clubName: selectedClub.value?.name || "",
    liveEventId: selectedLiveEventId.value,
    liveEventName: selectedLiveEvent.value?.eventName || "",
    category: liveEventCategory.value || rawPayload.value?.category || "",
    // Keep {{tokens}} in stored draft text; filled only when posting.
    name: draft.name.trim(),
    details: draft.details,
    eventTime: draft.eventTime,
    eventEndTime: draft.eventEndTime,
    address: draft.address,
    coverPhotoUrl: draft.coverPhotoUrl,
    commentsPermissions: draft.commentsPermissions,
    allInvited: draft.allInvited,
    createdByCommunityAmbassador: draft.createdByCommunityAmbassador,
    ...(resolvedDiscordChannelId()
      ? { discordChannelId: resolvedDiscordChannelId() }
      : {}),
    locationJitterMeters: draft.locationJitterMeters,
    location: { ...draftLocation.value! },
    language: meetupLanguage.value || undefined,
    ...(Object.keys(customValues).length ? { placeholderValues: customValues } : {}),
  };
}


function resetFormAfterDraft() {
  detailsTouched.value = false;
  languageDirty.value = false;
  beginProgrammaticUpdate();
  selectedLiveEventId.value = "";
  setSelectedTemplateId("");
  if (selectedClub.value) {
    void blankDraftForSelection().then(() => {
      draftReady.value = true;
      nextTick(() => {
        autoSelectTemplate();
        endProgrammaticUpdate();
      });
    });
  } else {
    draftReady.value = false;
    nextTick(() => {
      autoSelectTemplate();
      endProgrammaticUpdate();
    });
  }
}

function resolveDraftTemplateId(p: DraftMeetupPayload): number | "" {
  if (p.templateId != null && Number.isFinite(p.templateId) && p.templateId > 0) {
    const byId = templates.value.find((t) => t.id === p.templateId);
    if (byId) return byId.id;
  }
  const name = (p.templateName || "").trim();
  if (name && name !== "Custom") {
    const byName = templates.value.find((t) => t.name === name);
    if (byName) return byName.id;
  }
  return "";
}

function loadDraftFromPayload(p: DraftMeetupPayload) {
  if (mode.value !== "create") mode.value = "create";
  detailsTouched.value = true;
  beginProgrammaticUpdate();
  hydrateGen++;
  draft.name = p.name;
  draft.details = p.details;
  draft.eventTime = p.eventTime;
  draft.eventEndTime = p.eventEndTime;
  draft.address = p.address;
  draft.coverPhotoUrl = p.coverPhotoUrl;
  draft.commentsPermissions = p.commentsPermissions;
  draft.allInvited = p.allInvited;
  draft.createdByCommunityAmbassador = p.createdByCommunityAmbassador ?? true;
  draft.discordChannelId = (p.discordChannelId || "").trim();
  draft.locationJitterMeters = p.locationJitterMeters;
  draft.campfireLiveEventId = p.liveEventId || "";
  const loc = p.location;
  draftLocation.value =
    loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)
      ? { lat: loc.lat, lng: loc.lng }
      : null;
  if (p.clubId) selectedClubId.value = p.clubId;
  selectedLiveEventId.value = p.liveEventId || "";
  setSelectedTemplateId(resolveDraftTemplateId(p));
  languageDirty.value = false;
  if (isTemplateLanguageCode(p.language || "")) {
    meetupLanguage.value = p.language as TemplateLanguageCode;
    languageDirty.value = true;
  } else {
    applyMeetupLanguage(selectedTemplate.value?.language, { force: true });
  }
  for (const k of Object.keys(placeholderValues)) delete placeholderValues[k];
  eventPokemonDirty.value = new Set();
  for (const d of placeholderDefs.value) {
    placeholderValues[d.key] = "";
  }
  for (const key of eventPokemonNameDefs.value) {
    placeholderValues[key] = "";
  }
  for (const [k, v] of Object.entries(p.placeholderValues || {})) {
    if (typeof v !== "string") continue;
    const match = placeholderDefs.value.find(
      (d) => normalizePlaceholderKey(d.key) === normalizePlaceholderKey(k),
    );
    const key = match?.key || k;
    placeholderValues[key] = v;
    if (isEventPokemonNameKey(key) && v.trim()) {
      eventPokemonDirty.value.add(normalizePlaceholderKey(key));
    }
  }
  draftReady.value = true;
  syncDiscordChannelFromSettings();
  endProgrammaticUpdate();
  void refreshEventPokemonResolve();
}

async function applyDraftRoute() {
  const id = props.draftId;
  if (id == null || !Number.isFinite(id) || id <= 0) return;
  editingDraftId.value = id;
  hydrateGen++;
  let item = drafts.value.find((d) => d.id === id);
  if (!item) {
    await loadDrafts();
    item = drafts.value.find((d) => d.id === id);
  }
  if (!item) {
    error.value = "Draft not found";
    editingDraftId.value = null;
    await navigateTo("/create/drafts");
    return;
  }
  error.value = "";
  success.value = "";
  mode.value = "create";
  loadDraftFromPayload(parseDraftPayload(item));
}

function cancelEditDraftItem() {
  editingDraftId.value = null;
  resetFormAfterDraft();
  if (props.draftId != null) navigateTo("/create");
}

async function saveDraft() {
  const issue = validateDraft();
  if (issue === "missing-token") {
    openSettings({ focusToken: true });
    return;
  }
  if (issue) {
    error.value = issue;
    return;
  }
  if (!selectedClub.value?.amIAdmin) {
    error.value = "Only club admins can save shared club drafts";
    return;
  }

  draftsBusy.value = true;
  error.value = "";
  success.value = "";
  const payload = buildDraftPayload();

  try {
    if (editingDraftId.value != null) {
      await api(`/api/drafts/${editingDraftId.value}`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ payload }),
      });
      editingDraftId.value = null;
    } else {
      await api("/api/drafts", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ payload }),
      });
    }
    resetFormAfterDraft();
    await loadDrafts();
    toast.success("Draft saved", payload.name || undefined);
    await navigateTo("/create/drafts");
  } catch (e: any) {
    error.value = e.message || "Failed to save draft";
    if (isCampfireTokenError(e)) invalidateToken();
  } finally {
    draftsBusy.value = false;
  }
}

async function askCreateMeetup() {
  const issue = validateDraft();
  if (issue === "missing-token") {
    openSettings({ focusToken: true });
    return;
  }
  if (issue) {
    error.value = issue;
    return;
  }
  const phIssue = validatePlaceholdersForPost();
  if (phIssue) {
    error.value = phIssue;
    return;
  }
  confirmCreateOpen.value = true;
}

async function createMeetup() {
  confirmCreateOpen.value = false;
  const phIssue = validatePlaceholdersForPost();
  if (phIssue) {
    error.value = phIssue;
    return;
  }
  creating.value = true;
  error.value = "";
  success.value = "";
  try {
    const body = {
      ...buildMeetupBodyFromDraft(
        buildDraftPayload(),
        timeZone.value,
        meetupLanguage.value || undefined,
      ),
      ...(editingDraftId.value != null ? { draftId: editingDraftId.value } : {}),
    };
    if (!isCA.value) delete body.createdByCommunityAmbassador;
    const event = await api<{ id: string; name: string }>("/api/campfire/meetups", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(body),
    });
    toast.success("Meetup posted", event.name || undefined);
    if (editingDraftId.value != null) {
      editingDraftId.value = null;
      try {
        await loadDrafts();
      } catch {
        /* list refresh is best-effort */
      }
    }
    resetFormAfterDraft();
    if (props.draftId != null) await navigateTo("/create");
    await nextTick();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (e: any) {
    error.value = e.message || "Failed to create meetup";
    if (isCampfireTokenError(e)) invalidateToken();
  } finally {
    creating.value = false;
  }
}

async function saveEditedMeetup() {
  const issue = validateDraft();
  if (issue === "missing-token") {
    openSettings({ focusToken: true });
    return;
  }
  if (issue) {
    error.value = issue;
    return;
  }
  const phIssue = validatePlaceholdersForPost();
  if (phIssue) {
    error.value = phIssue;
    return;
  }

  creating.value = true;
  error.value = "";
  success.value = "";
  try {
    const body = buildEditBody();
    const event = await api<{ id: string; name: string }>(
      `/api/campfire/meetups/${encodeURIComponent(selectedEventId.value)}`,
      {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify(body),
      },
    );
    toast.success("Meetup updated", event.name || undefined);
    originalCoverPhotoUrl.value = draft.coverPhotoUrl || "";
    await loadClubEvents();
  } catch (e: any) {
    error.value = e.message || "Failed to update meetup";
    if (isCampfireTokenError(e)) invalidateToken();
  } finally {
    creating.value = false;
  }
}

async function deleteEditedMeetup() {
  if (!token.value) {
    openSettings({ focusToken: true });
    return;
  }
  const id = selectedEventId.value;
  if (!id) {
    error.value = "Pick a meetup to delete";
    return;
  }
  const name = draft.name.trim() || "this meetup";
  if (!confirm(`Delete “${name}” from Campfire? This cannot be undone.`)) return;

  creating.value = true;
  error.value = "";
  success.value = "";
  try {
    await api(`/api/campfire/meetups/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    toast.success("Meetup deleted", name);
    selectedEventId.value = "";
    clearEditDraft();
    await loadClubEvents();
  } catch (e: any) {
    error.value = e.message || "Failed to delete meetup";
    if (isCampfireTokenError(e)) invalidateToken();
  } finally {
    creating.value = false;
  }
}

/** True while the template select is being browsed, so every option shows its live event type. */
const templateSelectOpen = ref(false);

/** Keys that open the native list. Plain arrows change a closed select's value directly. */
function onTemplateSelectKeydown(e: KeyboardEvent) {
  const opens =
    e.key === " " ||
    e.key === "F4" ||
    (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp"));
  if (opens) templateSelectOpen.value = true;
}

/** The closed select shows just the template name; the open list adds the live event type. */
function templateOptionLabel(t: MeetupTemplate) {
  const cat = templateCategory(t);
  if (!cat) return t.name;
  if (!templateSelectOpen.value && t.id === selectedTemplateId.value) return t.name;
  return `${t.name} (${cat})`;
}
</script>

<template>
  <AppShell>
    <div v-if="loaded && user" class="panel create-flow">
      <div class="flow-title">
        <h2>
          {{ mode === "edit" ? "Edit meetup" : "Create meetup" }}
        </h2>
        <CampfireIdentity />
      </div>

      <p class="muted steps-hint">
        <template v-if="mode === 'create'">
          Pick a club (live event optional) → fill details → create now or
          <NuxtLink to="/create/drafts">save a draft</NuxtLink>
          to post later
        </template>
        <template v-else-if="meetupPickerHidden">
          Change the live event or apply a template → save
        </template>
        <template v-else>
          Pick a meetup → change the live event or apply a template → save
        </template>
      </p>

      <p v-if="error" class="error">{{ error }}</p>
      <p v-if="success" class="success">{{ success }}</p>
      <div
        class="setup-grid"
        :class="{ 'setup-grid-wide': mode === 'edit' && !meetupPickerHidden }"
      >
        <div class="field setup-club">
          <label for="club">Club</label>
          <select id="club" v-model="selectedClubId">
            <option value="" disabled>
              {{ clubs.length ? "Select a club…" : "No clubs where you are an admin" }}
            </option>
            <option v-for="c in clubs" :key="c.id" :value="c.id">
              {{ c.name }}
            </option>
          </select>
        </div>

        <div v-if="mode === 'edit' && !meetupPickerHidden" class="field">
          <label for="meetup">Meetup</label>
          <select id="meetup" v-model="selectedEventId" :disabled="!selectedClubId || loadingEvents">
            <option value="" disabled>
              {{
                loadingEvents
                  ? "Loading meetups…"
                  : !selectedClubId
                    ? "Select a club first…"
                    : editableEvents.length
                      ? "Select a meetup…"
                      : "No upcoming meetups in this club"
              }}
            </option>
            <option v-for="ev in editableEvents" :key="ev.id" :value="ev.id">
              {{ clubEventOptionLabel(ev) }}
            </option>
          </select>
        </div>

        <div class="field setup-live">
          <label for="live">Live event</label>
          <select
            id="live"
            v-model="selectedLiveEventId"
            :disabled="mode === 'edit' && !selectedEventId"
          >
            <option value="">None (no linked live event)</option>
            <option v-if="orphanLiveEventId" :value="orphanLiveEventId">
              Current live event
            </option>
            <option v-for="ev in liveEvents" :key="ev.id" :value="ev.id">
              {{ liveEventOptionLabel(ev) }}
            </option>
          </select>
        </div>

        <div class="field setup-template">
          <div class="tpl-label-row">
            <label for="tpl">Template</label>
            <NuxtLink
              v-if="hiddenTemplateCount"
              to="/templates"
              class="tpl-hidden-link muted"
              title="Manage which templates are listed here"
            >
              {{ hiddenTemplateCount }} hidden
            </NuxtLink>
          </div>
          <select
            id="tpl"
            v-model="selectedTemplateId"
            :disabled="mode === 'edit' && !selectedEventId"
            @mousedown="templateSelectOpen = true"
            @keydown="onTemplateSelectKeydown"
            @change="templateSelectOpen = false"
            @blur="templateSelectOpen = false"
          >
            <option value="">{{ mode === "edit" ? "Keep current details" : "No template" }}</option>
            <option v-for="t in filteredTemplates" :key="t.id" :value="t.id">
              {{ templateOptionLabel(t) }}
            </option>
          </select>
        </div>
        <div class="field setup-language">
          <label for="meetup-language">Language</label>
          <select
            id="meetup-language"
            v-model="meetupLanguage"
            title="Pokémon name translation; defaults from template or Settings"
            @change="onMeetupLanguageInput"
          >
            <option v-for="l in TEMPLATE_LANGUAGES" :key="l.code" :value="l.code">
              {{ l.label }}
            </option>
          </select>
        </div>
      </div>

      <div v-if="selectionReady" class="field">
        <label>Placeholders</label>
        <div class="placeholder-fill placeholder-grid">
          <template v-if="eventPokemonNameDefs.length">
            <p class="hint muted" style="grid-column: 1 / -1; margin: 0">
              Event Pokémon
            </p>
            <div
              v-for="key in eventPokemonNameDefs"
              :key="`ep-${key}`"
              class="field ph-item"
            >
              <label :for="`ph-${key}`">
                {{ humanizePlaceholderKey(key) }}
                <span class="req">*</span>
              </label>
              <PokemonNameInput
                :id="`ph-${key}`"
                v-model="placeholderValues[key]"
                :language="meetupLanguage"
                :multiple="!key.includes('[')"
                required
                @input="onEventPokemonInput(key)"
              />
            </div>
          </template>
          <template v-if="placeholderDefs.length">
            <p class="hint muted" style="grid-column: 1 / -1; margin: 0">
              Custom
            </p>
            <div v-for="d in placeholderDefs" :key="d.key" class="field ph-item">
              <label :for="`ph-${d.key}`">
                {{ d.label || humanizePlaceholderKey(d.key) }}
                <span v-if="placeholderRequired(d)" class="req">*</span>
              </label>
              <textarea
                :id="`ph-${d.key}`"
                v-model="placeholderValues[d.key]"
                v-grow
                rows="1"
                :required="placeholderRequired(d)"
                :placeholder="d.default || d.label || humanizePlaceholderKey(d.key)"
              />
            </div>
          </template>
        </div>
      </div>

      <div v-if="draftReady" class="editor">
        <div class="editor-main">
          <div class="details-head">
            <h3>Meetup details</h3>
            <div
              class="mode-toggle text-view-toggle"
              role="tablist"
              aria-label="Meetup text view"
            >
              <button
                type="button"
                role="tab"
                :aria-selected="textViewMode === 'edit'"
                :class="{ active: textViewMode === 'edit' }"
                @click="textViewMode = 'edit'"
              >
                Edit
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="textViewMode === 'preview'"
                :class="{ active: textViewMode === 'preview' }"
                @click="textViewMode = 'preview'"
              >
                Preview
              </button>
            </div>
          </div>

          <div class="field">
            <label for="name">Title</label>
            <PlaceholderTextField
              id="name"
              :model-value="textViewMode === 'edit' ? draft.name : previewText.name"
              :required="textViewMode === 'edit'"
              :readonly="textViewMode === 'preview'"
              :extra-placeholders="placeholderDefs"
              :event-pokemon-values="eventPokemonResolved"
              :count="resolvedNameLen"
              :max="MAX_MEETUP_TITLE"
              @update:model-value="onTitleInput"
            />
          </div>

          <div class="field field-details">
            <label for="details">Description</label>
            <PlaceholderTextField
              id="details"
              :model-value="textViewMode === 'edit' ? draft.details : previewText.details"
              multiline
              :rows="10"
              :readonly="textViewMode === 'preview'"
              :extra-placeholders="placeholderDefs"
              :event-pokemon-values="eventPokemonResolved"
              :count="resolvedDetailsLen"
              @update:model-value="onDetailsInput"
            />
            <PlaceholderHelp compact />
            <p v-if="postLengthBlocked" class="error" style="margin-top: 0.35rem">
              Title is over {{ MAX_MEETUP_TITLE }} characters after placeholders
            </p>
          </div>

          <div class="row-2">
            <div class="field">
              <label for="start">Start</label>
              <input
                id="start"
                v-model="draft.eventTime"
                type="datetime-local"
                required
                :min="mode === 'create' ? minStartTime : undefined"
              />
            </div>
            <div class="field">
              <label for="end">End</label>
              <input
                id="end"
                v-model="draft.eventEndTime"
                type="datetime-local"
                required
                :min="minEndTime"
                :max="maxEndTime"
              />
            </div>
          </div>
          <p class="hint muted" style="margin-top: -0.35rem">
            {{ timeZone }}; min {{ MIN_MEETUP_DURATION_MINUTES }} min · max
            {{ MAX_MEETUP_DURATION_MINUTES / 60 }} h
            <template v-if="selectedLiveEvent && selectedLiveEventWindowLabel">
              · must be within {{ selectedLiveEventWindowLabel }}
            </template>
          </p>
          <p v-if="startPastError || durationError" class="error" style="margin-top: 0.35rem">
            {{ startPastError || durationError }}
          </p>
          <p v-if="liveEventWindowError" class="error" style="margin-top: 0.35rem">
            {{ liveEventWindowError }}
          </p>

          <div class="field">
            <label>Who to invite</label>
            <InvitePicker
              :all-invited="draft.allInvited"
              @update:all-invited="draft.allInvited = $event"
            />
          </div>

          <div class="field">
            <label>Who can comment</label>
            <CommentsPermissionsPicker v-model="draft.commentsPermissions" />
          </div>

          <div class="field">
            <label>Discord channel</label>
            <DiscordChannelPicker
              v-model="draft.discordChannelId"
              :club-id="selectedClubId"
              :preloaded="selectedClubDiscord"
              @loaded="onDiscordChannelsLoaded"
            />
          </div>

          <div v-if="isCA" class="field">
            <label class="check">
              <input v-model="draft.createdByCommunityAmbassador" type="checkbox" />
              Mark as Community Ambassador event
            </label>
            <p class="hint muted">Shows the CA badge on the meetup in Campfire.</p>
          </div>
        </div>

        <div class="editor-side">
          <div class="field">
            <label>Cover photo (optional)</label>
            <CoverPhotoField v-model="draft.coverPhotoUrl" />
            <IconMeetupPicker
              v-model="draft.coverPhotoUrl"
              :fallback="rawPayload?.coverPhotoUrl || ''"
              :library-id="rawPayload?.iconLibraryId || 0"
              :category="liveEventCategory || rawPayload?.category || ''"
              :event-name="selectedLiveEvent?.eventName || ''"
              :auto-token="iconAutoToken"
            />
          </div>
          <div class="field" style="margin-bottom: 0">
            <MeetupLocationInput
              v-model:location="draftLocation"
              v-model:jitter-meters="draft.locationJitterMeters"
              :address="draft.address"
              :address-display="textViewMode === 'preview' ? previewText.address : undefined"
              :address-readonly="textViewMode === 'preview'"
              :show-jitter="mode === 'create'"
              id-prefix="meetup-loc"
              @update:address="onAddressChange"
              @place="onPlaceSelected"
            />
          </div>
        </div>
      </div>

      <div v-if="draftReady" style="margin-top: 1.25rem; display: flex; flex-wrap: wrap; gap: 0.5rem">
        <template v-if="mode === 'create'">
          <button
            v-if="editingDraftId != null"
            type="button"
            :disabled="creating || draftsBusy"
            @click="cancelEditDraftItem"
          >
            Cancel edit
          </button>
          <button
            type="button"
            :class="{ primary: editingDraftId != null }"
            :disabled="creating || draftsBusy || !canSaveDraft"
            @click="saveDraft"
          >
            <Icon name="save" />
            {{ editingDraftId != null ? "Save changes" : "Save draft" }}
          </button>
          <button
            v-if="editingDraftId == null"
            type="button"
            class="primary"
            :disabled="creating || !canCreate || postLengthBlocked"
            @click="askCreateMeetup"
          >
            <Icon name="post" />
            {{ creating ? "Creating…" : "Create now" }}
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            class="primary"
            :disabled="creating || !canSaveEdit || postLengthBlocked"
            @click="saveEditedMeetup"
          >
            <Icon name="save" />
            {{ creating ? "Saving…" : "Save changes" }}
          </button>
          <button
            type="button"
            class="danger"
            :disabled="creating || !selectedEventId"
            @click="deleteEditedMeetup"
          >
            <Icon name="trash" />
            Delete meetup
          </button>
        </template>
      </div>

    </div>

    <ConfirmDialog
      :open="confirmCreateOpen"
      title="Create meetup?"
      :message="`Post “${previewText.name || draft.name || 'this meetup'}” to Campfire now?`"
      confirm-label="Create"
      :busy="creating"
      @cancel="confirmCreateOpen = false"
      @confirm="createMeetup"
    />
  </AppShell>
</template>

<style scoped>
.tpl-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}
.tpl-hidden-link {
  font-size: 0.78rem;
  white-space: nowrap;
}
.hint {
  margin: 0.35rem 0 0;
  font-size: 0.85rem;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: fit-content;
  max-width: 100%;
  margin: 0;
  color: var(--text);
  font-size: 0.9rem;
  cursor: pointer;
}
.check input {
  flex: 0 0 auto;
}
.create-flow {
  max-width: none;
}
.create-flow :deep(.field) {
  margin-bottom: 0.7rem;
}
.create-flow :deep(label) {
  margin-bottom: 0.2rem;
}
.create-flow :deep(input:not([type="radio"]):not([type="checkbox"])),
.create-flow :deep(textarea),
.create-flow :deep(select) {
  padding: 0.45rem 0.6rem;
}
.flow-title {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  align-items: center;
  flex-wrap: wrap;
}
.flow-title h2 {
  margin: 0;
  font-size: 1.1rem;
}
.steps-hint {
  margin: 0.65rem 0 0.85rem;
  font-size: 0.85rem;
}
.mode-toggle {
  display: inline-flex;
  margin: 0;
  padding: 0.2rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-input);
  gap: 0.15rem;
}
.mode-toggle button {
  margin: 0;
  padding: 0.35rem 0.85rem;
  border: none;
  border-radius: calc(var(--radius) - 2px);
  background: transparent;
  color: var(--muted);
  font-size: 0.85rem;
  cursor: pointer;
}
.mode-toggle button.active {
  background: var(--bg);
  color: var(--text);
  box-shadow: 0 0 0 1px var(--border);
}
.details-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.35rem;
}
.details-head h3 {
  margin: 0;
}
.text-view-toggle {
  flex: 0 0 auto;
}
.preview-field {
  cursor: default;
  background: color-mix(in srgb, var(--panel) 70%, transparent);
}
.create-flow h3 {
  margin: 0 0 0.65rem;
  font-size: 0.95rem;
}
.setup-grid {
  display: grid;
  grid-template-columns: minmax(0, 11rem) minmax(0, 2fr) minmax(0, 1.35fr) minmax(6.5rem, 8.5rem);
  gap: 0.75rem 1rem;
  margin-bottom: 0.35rem;
  align-items: end;
}
.setup-grid-wide {
  grid-template-columns: minmax(0, 10rem) minmax(0, 1.25fr) minmax(0, 1.8fr) minmax(0, 1.15fr) minmax(6.5rem, 8rem);
}
.setup-grid > .field {
  margin-bottom: 0 !important;
  min-width: 0;
}
.field-hint {
  margin: 0.25rem 0 0;
  font-size: 0.8rem;
}
.editor {
  margin-top: 0.75rem;
  padding: 0.9rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-input);
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(280px, 0.9fr);
  gap: 1rem 1.25rem;
  align-items: stretch;
}
.editor-main,
.editor-side {
  min-width: 0;
}
.editor-main {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.field-details {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 14rem;
  margin-bottom: 0.7rem !important;
}
.field-details :deep(.ph-field.multiline) {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 12rem;
}
.field-details :deep(.ph-field.multiline .ph-input),
.field-details textarea {
  flex: 1 1 auto;
  min-height: 12rem;
  height: 100%;
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  resize: vertical;
}
.editor-side :deep(.cover-photo .tile) {
  width: 128px;
  height: 128px;
}
.editor-side :deep(.location-map) {
  height: 260px;
}
.editor-side :deep(.location-meta) {
  margin-top: 0.35rem;
}
.jitter-inline {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin-left: auto;
}
.jitter-inline label {
  margin: 0;
  white-space: nowrap;
}
.jitter-inline input,
.editor-side #jitter {
  width: 5.5rem;
  max-width: 5.5rem;
}
.placeholder-fill {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.65rem;
  background: var(--bg-input);
}
.placeholder-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.5rem 0.75rem;
}
.ph-item {
  margin-bottom: 0 !important;
}
.ph-item textarea {
  resize: none;
  overflow: hidden;
  line-height: 1.45;
  white-space: pre-wrap;
}
.req {
  color: var(--danger, #b91c1c);
  font-weight: 700;
}
@media (max-width: 900px) {
  .setup-grid,
  .setup-grid-wide {
    grid-template-columns: 1fr;
  }
  .editor {
    grid-template-columns: 1fr;
  }
  .placeholder-grid {
    grid-template-columns: 1fr;
  }
  .field-details {
    min-height: 16rem;
  }
  .field-details :deep(.ph-field.multiline) {
    min-height: 14rem;
  }
  .field-details :deep(.ph-field.multiline .ph-input),
  .field-details textarea {
    min-height: 14rem;
  }
  .editor-side :deep(.location-map) {
    height: 220px;
  }
}
</style>
