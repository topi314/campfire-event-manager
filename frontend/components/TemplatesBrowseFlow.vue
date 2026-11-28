<script setup lang="ts">
import type { MeetupTemplate } from "~/types";
import { templateLanguageLabel } from "~/utils/languages";
import { formatInstantDate } from "~/utils/datetime";
import { coverImageSrc } from "~/utils/covers";
import { templateCategory, templatePayload } from "~/composables/useTemplateFilters";

const props = defineProps<{
  /** Open this published template in the preview when present. */
  highlightId?: number | null;
}>();

const { user, loaded, ensureAuth } = useAuth();
const { api } = useApi();
const { timeZone, timeFormat } = usePreferences();
const { apiBase } = useRuntimeConfig().public;

const templates = ref<MeetupTemplate[]>([]);
const error = ref("");
const success = ref("");
const listLoaded = ref(false);
const preview = ref<MeetupTemplate | null>(null);

// The whole published list is loaded once; filtering and sorting happen in memory.
const filters = useTemplateFilters(templates, {
  variant: "browse",
  selfId: computed(() => user.value?.id),
});

onMounted(async () => {
  // Start the list request alongside the session check instead of after it.
  const listing = load();
  if (!(await ensureAuth())) {
    await navigateTo("/login");
    return;
  }
  await listing;
  openHighlight();
});

watch(
  () => props.highlightId,
  () => openHighlight(),
);

function openHighlight() {
  const id = props.highlightId;
  if (id == null || id <= 0) {
    preview.value = null;
    return;
  }
  const t = templates.value.find((x) => x.id === id);
  if (t) preview.value = t;
}

function goTo(path: string) {
  void navigateTo({ path, query: filters.filtersQuery() }, { replace: true });
}

function openPreview(t: MeetupTemplate) {
  preview.value = t;
  goTo(`/templates/browse/${t.id}`);
}

function closePreview() {
  preview.value = null;
  goTo("/templates/browse");
}

async function load() {
  error.value = "";
  try {
    templates.value = await api<MeetupTemplate[]>("/api/templates/shared");
    openHighlight();
  } catch (e: any) {
    error.value = e.message || "Failed to load templates";
    templates.value = [];
  } finally {
    listLoaded.value = true;
  }
}

function categoryOf(t: MeetupTemplate) {
  return templateCategory(t);
}

function coverOf(t: MeetupTemplate) {
  return coverImageSrc(templatePayload(t).coverPhotoUrl, apiBase as string, { width: 112 });
}

const selection = useListSelection(computed(() => filters.filtered));
const actions = usePublishedTemplateActions({ templates, preview, error });
const { busyId, likeBusyId, shareBusyId, bulkBusy } = actions;

async function addToMine(t: MeetupTemplate) {
  if (await actions.addToMine(t)) closePreview();
}

async function bulkAdd() {
  if (await actions.bulkAddToMine(selection.selected.value)) selection.clear();
}

function isHighlight(t: MeetupTemplate) {
  return props.highlightId != null && t.id === props.highlightId;
}
</script>

<template>
  <AppShell>
    <div v-if="loaded && user" class="panel">
      <div class="page-head">
        <h2>Browse templates</h2>
        <p class="muted">
          Published templates from other Community Ambassadors. Add a copy to
          <NuxtLink to="/templates">My templates</NuxtLink>
          — it stays synced with the original until you change fields (or unlink).
          Filters stay in the URL so you can share them.
        </p>
      </div>

      <TemplateFilters :filters="filters" />

      <p v-if="error" class="error">{{ error }}</p>
      <p v-if="success" class="success">{{ success }}</p>
      <p v-if="!listLoaded" class="muted">Loading…</p>

      <ListBulkBar
        v-if="listLoaded && filters.filtered.length"
        :selected-count="selection.selected.value.length"
        :all-selected="selection.allSelected.value"
        :disabled="bulkBusy"
        @toggle-all="selection.toggleAll"
        @clear="selection.clear"
      >
        <button type="button" class="btn" :disabled="bulkBusy" @click="bulkAdd">
          <Icon name="add" />
          Add to my templates
        </button>
        <button
          type="button"
          class="btn"
          :disabled="bulkBusy || !selection.selected.value.some((t) => !t.likedByMe)"
          @click="actions.bulkSetLiked(selection.selected.value, true)"
        >
          Like
        </button>
        <button
          type="button"
          class="btn"
          :disabled="bulkBusy || !selection.selected.value.some((t) => t.likedByMe)"
          @click="actions.bulkSetLiked(selection.selected.value, false)"
        >
          Unlike
        </button>
      </ListBulkBar>

      <ul v-if="listLoaded && filters.filtered.length" class="item-list">
        <li
          v-for="t in filters.filtered"
          :id="`tpl-${t.id}`"
          :key="t.id"
          class="item-row has-check"
          :class="{ 'is-highlight': isHighlight(t), 'is-selected': selection.isSelected(t) }"
          role="button"
          tabindex="0"
          @click="openPreview(t)"
          @keydown.enter.prevent="openPreview(t)"
        >
          <label class="item-check" @click.stop @keydown.enter.stop>
            <input
              type="checkbox"
              :checked="selection.isSelected(t)"
              :aria-label="`Select ${t.name}`"
              @change="selection.toggle(t)"
            />
          </label>
          <div class="item-cover" aria-hidden="true">
            <img v-if="coverOf(t)" :src="coverOf(t)" alt="" loading="lazy" decoding="async" />
            <span v-else>{{ (t.name || "?").slice(0, 1).toUpperCase() }}</span>
          </div>
          <div class="item-body">
            <div class="item-title">
              <strong class="item-name">{{ t.name }}</strong>
              <span v-if="categoryOf(t)" class="cat-badge">{{ categoryOf(t) }}</span>
              <span v-if="t.language" class="cat-badge">{{ templateLanguageLabel(t.language) }}</span>
            </div>
            <p v-if="t.publishDescription" class="item-desc muted">{{ t.publishDescription }}</p>
            <div class="item-meta muted">
              <span v-if="t.publisher" class="meta-person">
                by
                <NuxtLink :to="`/profiles/${t.publisher.id}`" @click.stop>
                  <img v-if="t.publisher.avatarUrl" :src="t.publisher.avatarUrl" alt="" class="meta-avatar" />
                  <span>{{ t.publisher.displayName || t.publisher.username }}</span>
                </NuxtLink>
              </span>
              <span v-if="t.publishedAt" class="meta-sep">
                {{ formatInstantDate(t.publishedAt, timeZone, timeFormat) }}
              </span>
            </div>
          </div>
          <div class="item-actions" @click.stop>
            <button
              type="button"
              class="icon-btn"
              title="Copy link"
              aria-label="Copy link"
              :disabled="shareBusyId === t.id"
              @click="actions.copyShareLink(t)"
            >
              <Icon name="share" />
            </button>
            <TemplateLikes
              compact
              :show-likers="false"
              :template="t"
              :creator-id="t.publisher?.id || t.discordUserId"
              :busy="likeBusyId === t.id"
              @toggle="actions.toggleLike(t)"
            />
            <button
              type="button"
              class="icon-btn icon-btn-accent"
              title="Add to my templates"
              aria-label="Add to my templates"
              :disabled="busyId === t.id"
              @click="addToMine(t)"
            >
              <Icon name="add" />
            </button>
          </div>
        </li>
      </ul>
      <p v-else-if="listLoaded && templates.length" class="muted">
        No published templates match these filters.
      </p>
      <p v-else-if="listLoaded && !error" class="muted">No published templates yet.</p>

      <TemplatePreview
        v-if="preview"
        :template="preview"
        :busy="busyId === preview.id"
        :like-busy="likeBusyId === preview.id"
        @close="closePreview"
        @add="addToMine(preview)"
        @toggle-like="actions.toggleLike(preview)"
      />
    </div>
  </AppShell>
</template>

<style scoped>
.page-head h2 {
  margin: 0 0 0.35rem;
  font-size: 1.15rem;
}
.page-head .muted {
  margin: 0;
}
</style>
