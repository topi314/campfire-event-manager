<script setup lang="ts">
import type { LatLngPoint, PlaceSelection } from "~/components/LocationPicker.vue";
import type { SavedSpot } from "~/types";

/**
 * Location block for the meetup and template editors: either pick one of the
 * user's saved spots, or fill in a custom pin, radius and address (and
 * optionally save it as a new spot).
 */
const props = withDefaults(
  defineProps<{
    location: LatLngPoint | null;
    address: string;
    jitterMeters: number;
    /** Show the radius input and circle (hidden when editing a live meetup). */
    showJitter?: boolean;
    /** Text shown instead of `address` (e.g. placeholder preview). */
    addressDisplay?: string;
    addressReadonly?: boolean;
    /** Prefix for input ids so several instances can coexist. */
    idPrefix?: string;
  }>(),
  {
    showJitter: true,
    addressDisplay: undefined,
    addressReadonly: false,
    idPrefix: "loc",
  },
);

const emit = defineEmits<{
  "update:location": [LatLngPoint | null];
  "update:address": [string];
  "update:jitterMeters": [number];
  place: [PlaceSelection];
  /** Any user-driven change to the location group. */
  changed: [];
}>();

const { spots, load, create, update, remove } = useSavedSpots();
const toast = useToast();

type Mode = "spot" | "custom";
const mode = ref<Mode>("custom");
const busy = ref(false);
const naming = ref<"" | "create" | "rename">("");
const nameDraft = ref("");

/** ~5 m tolerance so float round-trips still count as the same spot. */
const MATCH_METERS = 5;

function distanceMeters(a: LatLngPoint, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.lng) * rad * Math.cos(((a.lat + b.latitude) / 2) * rad);
  const y = (b.latitude - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

const matchedSpot = computed<SavedSpot | null>(() => {
  const loc = props.location;
  if (!loc) return null;
  let best: SavedSpot | null = null;
  let bestDist = MATCH_METERS;
  for (const s of spots.value) {
    const d = distanceMeters(loc, s);
    if (d <= bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
});

/** Follow external changes (template applied, draft loaded, spot saved). */
watch(
  () => matchedSpot.value?.id ?? null,
  (id) => {
    if (naming.value === "rename") naming.value = "";
    mode.value = id != null ? "spot" : "custom";
  },
  { immediate: true },
);

onMounted(() => {
  load().catch(() => {
    /* not signed in or offline: custom only */
  });
});

function setMode(m: Mode) {
  mode.value = m;
  naming.value = "";
}

function applySpot(spot: SavedSpot) {
  emit("update:location", { lat: spot.latitude, lng: spot.longitude });
  emit("update:address", spot.address);
  if (props.showJitter) emit("update:jitterMeters", spot.locationJitterMeters);
  emit("changed");
}

function onSpotSelect(e: Event) {
  const id = Number((e.target as HTMLSelectElement).value);
  const spot = spots.value.find((s) => s.id === id);
  if (spot) applySpot(spot);
}

function onLocationUpdate(v: LatLngPoint | null) {
  emit("update:location", v);
  emit("changed");
}

function onPlace(p: PlaceSelection) {
  emit("place", p);
  emit("changed");
}

function onJitterInput(e: Event) {
  const n = Number((e.target as HTMLInputElement).value);
  emit("update:jitterMeters", Number.isFinite(n) ? n : 0);
  emit("changed");
}

function onAddressInput(e: Event) {
  if (props.addressReadonly) return;
  emit("update:address", (e.target as HTMLInputElement).value);
  emit("changed");
}

function startCreate() {
  nameDraft.value = props.address.trim().slice(0, 80);
  naming.value = "create";
}

function startRename() {
  if (!matchedSpot.value) return;
  nameDraft.value = matchedSpot.value.name;
  naming.value = "rename";
}

async function submitName() {
  const name = nameDraft.value.trim();
  if (!name || busy.value) return;
  busy.value = true;
  try {
    if (naming.value === "create") {
      if (!props.location) return;
      await create({
        name,
        latitude: props.location.lat,
        longitude: props.location.lng,
        address: props.address.trim(),
        locationJitterMeters: props.showJitter ? props.jitterMeters || 0 : 0,
      });
      toast.success("Spot saved", name);
    } else if (naming.value === "rename" && matchedSpot.value) {
      const s = matchedSpot.value;
      await update(s.id, {
        name,
        latitude: s.latitude,
        longitude: s.longitude,
        address: s.address,
        locationJitterMeters: s.locationJitterMeters,
      });
    }
    naming.value = "";
  } catch (err) {
    toast.error("Could not save spot", (err as Error).message);
  } finally {
    busy.value = false;
  }
}

async function deleteSpot() {
  const s = matchedSpot.value;
  if (!s || busy.value) return;
  if (!confirm(`Delete saved spot “${s.name}”?`)) return;
  busy.value = true;
  try {
    await remove(s.id);
    // Location itself stays; mode falls back to custom via the watcher.
  } catch (err) {
    toast.error("Could not delete spot", (err as Error).message);
  } finally {
    busy.value = false;
  }
}

const spotPoint = computed<LatLngPoint | null>(() =>
  matchedSpot.value
    ? { lat: matchedSpot.value.latitude, lng: matchedSpot.value.longitude }
    : null,
);
const shownAddress = computed(() => props.addressDisplay ?? props.address);
</script>

<template>
  <div class="meetup-location">
    <div class="loc-head">
      <div class="loc-title">
        <label>Location</label>
        <slot name="label-extra" />
      </div>
      <div class="loc-toggle" role="tablist" aria-label="Location source">
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'spot'"
          :class="{ active: mode === 'spot' }"
          @click="setMode('spot')"
        >
          Saved spot
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'custom'"
          :class="{ active: mode === 'custom' }"
          @click="setMode('custom')"
        >
          Custom
        </button>
      </div>
    </div>

    <!-- Saved spot -->
    <template v-if="mode === 'spot'">
      <p v-if="!spots.length" class="hint muted">
        No saved spots yet. Switch to Custom, set a location and use “Save as spot”.
      </p>
      <template v-else>
        <div v-if="naming === 'rename'" class="name-row">
          <input
            :id="`${idPrefix}-spot-name`"
            v-model="nameDraft"
            type="text"
            maxlength="80"
            placeholder="Spot name"
            @keydown.enter.prevent="submitName"
            @keydown.esc.prevent="naming = ''"
          />
          <button type="button" class="primary" :disabled="busy || !nameDraft.trim()" @click="submitName">
            Save
          </button>
          <button type="button" :disabled="busy" @click="naming = ''">Cancel</button>
        </div>
        <div v-else class="spot-row">
          <select
            :id="`${idPrefix}-spot`"
            :value="matchedSpot?.id ?? ''"
            aria-label="Saved spot"
            @change="onSpotSelect"
          >
            <option value="" disabled>Choose a spot…</option>
            <option v-for="s in spots" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
          <template v-if="matchedSpot">
            <button type="button" class="linkish" :disabled="busy" @click="startRename">Rename</button>
            <button type="button" class="linkish danger-link" :disabled="busy" @click="deleteSpot">
              Delete
            </button>
          </template>
        </div>
        <template v-if="matchedSpot">
          <ClientOnly>
            <LocationPicker
              :key="`spot-${matchedSpot.id}`"
              :model-value="spotPoint"
              :initial-center="spotPoint || undefined"
              :jitter-meters="showJitter ? matchedSpot.locationJitterMeters : 0"
              readonly
            />
          </ClientOnly>
          <dl class="spot-meta">
            <template v-if="showJitter">
              <dt>Radius</dt>
              <dd>{{ matchedSpot.locationJitterMeters }} m</dd>
            </template>
            <dt>Address</dt>
            <dd>{{ shownAddress || "—" }}</dd>
          </dl>
        </template>
        <p v-else class="hint muted">
          The current location isn’t one of your saved spots. Pick one, or switch to Custom.
        </p>
      </template>
    </template>

    <!-- Custom -->
    <template v-else>
      <ClientOnly>
        <LocationPicker
          :model-value="location"
          :initial-center="location || undefined"
          :jitter-meters="showJitter ? jitterMeters : 0"
          @update:model-value="onLocationUpdate"
          @place="onPlace"
        >
          <template v-if="showJitter" #meta>
            <div class="jitter-inline">
              <label
                :for="`${idPrefix}-jitter`"
                title="Random offset so repeated meetup pins don’t stack"
              >
                Radius (m)
              </label>
              <input
                :id="`${idPrefix}-jitter`"
                :value="jitterMeters"
                type="number"
                min="0"
                max="500"
                step="5"
                title="Random radius in meters around the pin. 0 keeps the exact coordinates."
                @input="onJitterInput"
              />
            </div>
          </template>
        </LocationPicker>
      </ClientOnly>
      <p v-if="showJitter" class="hint muted">
        Radius: random offset so pins don’t stack (0 = exact)
      </p>
      <div class="field" style="margin-top: 0.75rem; margin-bottom: 0">
        <label :for="`${idPrefix}-address`">Address</label>
        <input
          :id="`${idPrefix}-address`"
          :value="shownAddress"
          type="text"
          :readonly="addressReadonly"
          :class="{ 'preview-field': addressReadonly }"
          placeholder="Optional — from place search"
          @input="onAddressInput"
        />
      </div>
      <div v-if="naming === 'create'" class="name-row">
        <input
          :id="`${idPrefix}-new-spot-name`"
          v-model="nameDraft"
          type="text"
          maxlength="80"
          placeholder="Spot name, e.g. City centre"
          @keydown.enter.prevent="submitName"
          @keydown.esc.prevent="naming = ''"
        />
        <button type="button" class="primary" :disabled="busy || !nameDraft.trim()" @click="submitName">
          Save
        </button>
        <button type="button" :disabled="busy" @click="naming = ''">Cancel</button>
      </div>
      <div v-else class="save-row">
        <button
          type="button"
          class="linkish"
          :disabled="!location || busy"
          :title="location ? 'Save this pin, radius and address for reuse' : 'Set a location first'"
          @click="startCreate"
        >
          Save as spot
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.loc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.4rem;
}
.loc-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.loc-title label {
  margin: 0;
}
.loc-toggle {
  display: inline-flex;
  padding: 0.15rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-input);
  gap: 0.15rem;
}
.loc-toggle button {
  margin: 0;
  padding: 0.25rem 0.7rem;
  border: none;
  border-radius: calc(var(--radius) - 2px);
  background: transparent;
  color: var(--muted);
  font-size: 0.8rem;
  cursor: pointer;
}
.loc-toggle button.active {
  background: var(--bg);
  color: var(--text);
  box-shadow: 0 0 0 1px var(--border);
}
.spot-row,
.name-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 0.5rem;
}
.spot-row select,
.name-row input {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}
.name-row {
  margin-top: 0.6rem;
}
.name-row button {
  margin: 0;
  flex: 0 0 auto;
}
.save-row {
  margin-top: 0.5rem;
  font-size: 0.85rem;
}
.linkish {
  border: 0;
  background: none;
  padding: 0;
  margin: 0;
  color: var(--accent, #3d7eff);
  cursor: pointer;
  font: inherit;
  font-size: 0.85rem;
  text-decoration: underline;
  white-space: nowrap;
}
.linkish:disabled {
  color: var(--muted);
  cursor: default;
  text-decoration: none;
}
.danger-link {
  color: var(--danger);
}
.spot-meta {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.2rem 0.75rem;
  margin: 0.5rem 0 0;
  font-size: 0.85rem;
}
.spot-meta dt {
  color: var(--muted);
}
.spot-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.meetup-location :deep(.location-map) {
  height: 260px;
}
.meetup-location :deep(.location-meta) {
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
.jitter-inline input {
  width: 5.5rem;
  max-width: 5.5rem;
}
@media (max-width: 720px) {
  .meetup-location :deep(.location-map) {
    height: 220px;
  }
}
</style>
