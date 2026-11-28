<script setup lang="ts">
import type { MeetupTemplate, TemplatePublisher } from "~/types";
import { templateLanguageLabel } from "~/utils/languages";
import { formatInstantDate } from "~/utils/datetime";
import { coverImageSrc } from "~/utils/covers";
import { templateCategory, templatePayload } from "~/composables/useTemplateFilters";

const { user, loaded, ensureAuth } = useAuth();
const { api } = useApi();
const { timeZone, timeFormat } = usePreferences();
const route = useRoute();
const { apiBase } = useRuntimeConfig().public;

const profile = ref<TemplatePublisher | null>(null);
const templates = ref<MeetupTemplate[]>([]);
const error = ref("");
const success = ref("");
const listLoaded = ref(false);
const view = ref<"published" | "liked">("published");
const preview = ref<MeetupTemplate | null>(null);

const userId = computed(() => String(route.params.id || ""));
const isOwnProfile = computed(() => !!user.value && user.value.id === userId.value);

// The profile's list is loaded once per view; filtering and sorting happen in memory.
const filters = useTemplateFilters(templates, {
  variant: "profile",
  selfId: computed(() => user.value?.id),
  likedView: computed(() => view.value === "liked"),
});
const selection = useListSelection(computed(() => filters.filtered));
const actions = usePublishedTemplateActions({
  templates,
  preview,
  error,
  onUnliked: (id) => {
    if (view.value !== "liked" || !isOwnProfile.value) return;
    templates.value = templates.value.filter((x) => x.id !== id);
    if (preview.value?.id === id) closePreview();
  },
});
const { busyId, likeBusyId, shareBusyId, bulkBusy } = actions;

onMounted(async () => {
  if (!(await ensureAuth())) {
    await navigateTo("/login");
    return;
  }
  readViewFromRoute();
  await load();
});

watch(
  () => route.query.view,
  () => {
    const before = view.value;
    readViewFromRoute();
    if (view.value !== before) void load();
  },
);

watch(userId, () => {
  if (userId.value) void load();
});

function readViewFromRoute() {
  const v = typeof route.query.view === "string" ? route.query.view : "";
  view.value = v === "liked" && isOwnProfile.value ? "liked" : "published";
}

async function setView(next: "published" | "liked") {
  if (view.value === next) return;
  closePreview();
  selection.clear();
  await navigateTo(
    { path: route.path, query: next === "liked" ? { view: "liked" } : {} },
    { replace: true },
  );
}

/** Published view rows have no publisher of their own; it's the profile owner. */
function creatorOf(t: MeetupTemplate): TemplatePublisher | null {
  return t.publisher || (view.value === "published" ? profile.value : null);
}

function openPreview(t: MeetupTemplate) {
  preview.value = { ...t, publisher: creatorOf(t) || undefined };
}

function closePreview() {
  preview.value = null;
}

async function load() {
  if (!userId.value) return;
  listLoaded.value = false;
  error.value = "";
  try {
    const qs = view.value === "liked" ? "?view=liked" : "";
    const data = await api<{ user: TemplatePublisher; templates: MeetupTemplate[] }>(
      `/api/profiles/${encodeURIComponent(userId.value)}${qs}`,
    );
    profile.value = data.user;
    templates.value = data.templates || [];
    selection.prune(templates.value.map((t) => t.id));
  } catch (e: any) {
    error.value = e.message || "Failed to load profile";
    profile.value = null;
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

async function addToMine(t: MeetupTemplate) {
  if (await actions.addToMine(t)) closePreview();
}

async function bulkAdd() {
  if (await actions.bulkAddToMine(selection.selected.value)) selection.clear();
}
</script>

<template>
  <AppShell>
    <div v-if="loaded && user" class="panel">
      <p class="muted" style="margin-top: 0">
        <NuxtLink to="/templates/browse">← Browse templates</NuxtLink>
      </p>

      <div v-if="profile" class="profile-header">
        <img
          v-if="profile.avatarUrl"
          :src="profile.avatarUrl"
          alt=""
          class="profile-avatar"
          width="64"
          height="64"
        />
        <div>
          <h2 style="margin: 0; font-size: 1.2rem">
            {{ profile.displayName || profile.username }}
          </h2>
          <p class="muted" style="margin: 0.2rem 0 0">@{{ profile.username }}</p>
        </div>
      </div>

      <p class="muted">
        <template v-if="view === 'liked'">
          Templates you’ve liked. Only you can see this list.
        </template>
        <template v-else>
          Published meetup templates from this Community Ambassador.
        </template>
      </p>

      <div v-if="isOwnProfile" class="view-tabs" role="tablist" aria-label="Profile templates">
        <button
          type="button"
          role="tab"
          :aria-selected="view === 'published'"
          :class="{ active: view === 'published' }"
          @click="setView('published')"
        >
          Published
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="view === 'liked'"
          :class="{ active: view === 'liked' }"
          @click="setView('liked')"
        >
          Liked
        </button>
      </div>

      <TemplateFilters :filters="filters" :hide-creator="view === 'published'" />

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
          :key="t.id"
          class="item-row has-check"
          :class="{ 'is-selected': selection.isSelected(t) }"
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
              <span v-if="creatorOf(t)" class="meta-person">
                by
                <NuxtLink :to="`/profiles/${creatorOf(t)?.id}`" @click.stop>
                  <img
                    v-if="creatorOf(t)?.avatarUrl"
                    :src="creatorOf(t)?.avatarUrl"
                    alt=""
                    class="meta-avatar"
                  />
                  <span>{{ creatorOf(t)?.displayName || creatorOf(t)?.username }}</span>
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
        No templates match these filters.
      </p>
      <p v-else-if="listLoaded && profile" class="muted">
        <template v-if="view === 'liked'">
          You haven’t liked any templates yet.
        </template>
        <template v-else>
          No published templates from this user yet.
        </template>
      </p>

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
.profile-header {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  margin-bottom: 0.75rem;
}
.profile-avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 1px solid var(--border);
  object-fit: cover;
}
.view-tabs {
  display: inline-flex;
  gap: 0.25rem;
  margin: 0.75rem 0 0;
  padding: 0.2rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-input);
}
.view-tabs button {
  border: none;
  background: transparent;
  color: var(--muted);
  padding: 0.35rem 0.75rem;
  border-radius: calc(var(--radius) - 2px);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 500;
  cursor: pointer;
}
.view-tabs button.active {
  background: var(--bg-elevated);
  color: var(--text);
}
.view-tabs button:hover:not(.active) {
  color: var(--text);
}
</style>
