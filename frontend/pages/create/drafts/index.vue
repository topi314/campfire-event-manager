<script setup lang="ts">
import type { MeetupDraftItem } from "~/types";
import {
  buildMeetupBodyFromDraft,
  formatDraftWhen,
  parseDraftPayload,
  resolveDraftDisplay,
  resolveDraftTextFields,
} from "~/utils/drafts";
import { isCampfireTokenError } from "~/composables/useSessionToken";
import { coverImageSrc } from "~/utils/covers";

const { user, loaded, ensureAuth } = useAuth();
const { api } = useApi();
const { token, authHeaders, openSettings, invalidateToken } = useSessionToken();
const { timeZone, timeFormat } = usePreferences();
const toast = useToast();
const { apiBase } = useRuntimeConfig().public;

const drafts = ref<MeetupDraftItem[]>([]);
const error = ref("");
const success = ref("");
const busy = ref(false);
const posting = ref(false);
const progress = ref("");
const selectedIds = ref<Set<number>>(new Set());

type ConfirmKind = "one" | "selected" | "remove" | "clear" | null;
const confirmKind = ref<ConfirmKind>(null);
const confirmDraftId = ref<number | null>(null);

onMounted(async () => {
  if (!(await ensureAuth())) {
    await navigateTo("/login");
    return;
  }
  await load();
});

async function load() {
  if (!token.value) {
    drafts.value = [];
    selectedIds.value = new Set();
    error.value = "Add your Campfire session token in Settings to load club drafts.";
    return;
  }
  try {
    drafts.value = await api<MeetupDraftItem[]>("/api/drafts", {
      headers: authHeaders(),
    });
    pruneSelection();
    error.value = "";
  } catch (e: any) {
    error.value = e.message || "Failed to load drafts";
    drafts.value = [];
    selectedIds.value = new Set();
    if (isCampfireTokenError(e)) invalidateToken();
  }
}

function pruneSelection() {
  const valid = new Set(drafts.value.map((d) => d.id));
  const next = new Set<number>();
  for (const id of selectedIds.value) {
    if (valid.has(id)) next.add(id);
  }
  selectedIds.value = next;
}

function isSelected(id: number) {
  return selectedIds.value.has(id);
}

function toggleSelected(id: number, on?: boolean) {
  const next = new Set(selectedIds.value);
  const enable = on ?? !next.has(id);
  if (enable) next.add(id);
  else next.delete(id);
  selectedIds.value = next;
}

const allSelected = computed(
  () => drafts.value.length > 0 && drafts.value.every((d) => selectedIds.value.has(d.id)),
);

function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.value = new Set();
    return;
  }
  selectedIds.value = new Set(drafts.value.map((d) => d.id));
}

const selectedCount = computed(() => selectedIds.value.size);

const confirmTitle = computed(() => {
  switch (confirmKind.value) {
    case "one":
      return "Post meetup?";
    case "selected":
      return "Post drafts?";
    case "remove":
      return "Delete draft?";
    case "clear":
      return "Delete drafts?";
    default:
      return "";
  }
});

const confirmMessage = computed(() => {
  switch (confirmKind.value) {
    case "one": {
      const item = drafts.value.find((d) => d.id === confirmDraftId.value);
      const name = item ? resolveDraftDisplay(item, timeZone.value).name : "this draft";
      return `Create “${name}” on Campfire now? The draft will be removed after a successful post.`;
    }
    case "selected":
      return `Post ${selectedCount.value} draft${selectedCount.value === 1 ? "" : "s"} to Campfire? Successful posts remove those drafts.`;
    case "remove": {
      const item = drafts.value.find((d) => d.id === confirmDraftId.value);
      const name = item ? resolveDraftDisplay(item, timeZone.value).name : "this draft";
      return `Delete “${name}”? This cannot be undone.`;
    }
    case "clear":
      return `Delete ${selectedCount.value} draft${selectedCount.value === 1 ? "" : "s"}? This cannot be undone.`;
    default:
      return "";
  }
});

const confirmLabel = computed(() => {
  switch (confirmKind.value) {
    case "one":
      return "Post";
    case "selected":
      return `Post ${selectedCount.value}`;
    case "remove":
      return "Delete";
    case "clear":
      return `Delete ${selectedCount.value}`;
    default:
      return "Confirm";
  }
});

const confirmDanger = computed(
  () => confirmKind.value === "clear" || confirmKind.value === "remove",
);

function closeConfirm() {
  if (posting.value || busy.value) return;
  confirmKind.value = null;
  confirmDraftId.value = null;
}

function askPostOne(id: number) {
  if (!token.value) {
    openSettings({ focusToken: true });
    return;
  }
  confirmDraftId.value = id;
  confirmKind.value = "one";
}

function askPostSelected() {
  if (!token.value) {
    openSettings({ focusToken: true });
    return;
  }
  if (!selectedCount.value) {
    error.value = "Select at least one draft to post";
    return;
  }
  confirmKind.value = "selected";
}

function askRemoveOne(id: number) {
  confirmDraftId.value = id;
  confirmKind.value = "remove";
}

function askClearSelected() {
  if (!selectedCount.value) {
    error.value = "Select at least one draft to delete";
    return;
  }
  confirmKind.value = "clear";
}

async function onConfirmAction() {
  const kind = confirmKind.value;
  const id = confirmDraftId.value;
  confirmKind.value = null;
  confirmDraftId.value = null;
  if (kind === "one" && id != null) {
    await postOne(id);
    return;
  }
  if (kind === "selected") {
    await postMany([...selectedIds.value]);
    return;
  }
  if (kind === "remove" && id != null) {
    await removeOne(id);
    return;
  }
  if (kind === "clear") {
    await clearMany([...selectedIds.value]);
  }
}

async function removeOne(id: number) {
  const item = drafts.value.find((d) => d.id === id);
  const name = item ? resolveDraftDisplay(item, timeZone.value).name : undefined;
  busy.value = true;
  error.value = "";
  try {
    await api(`/api/drafts/${id}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    drafts.value = drafts.value.filter((d) => d.id !== id);
    toggleSelected(id, false);
    toast.success("Draft deleted", name || undefined);
  } catch (e: any) {
    error.value = e.message || "Failed to delete draft";
    if (isCampfireTokenError(e)) invalidateToken();
  } finally {
    busy.value = false;
  }
}

async function clearMany(ids: number[]) {
  const pending = ids.filter((id) => drafts.value.some((d) => d.id === id));
  if (!pending.length) {
    error.value = "No drafts to delete";
    return;
  }

  busy.value = true;
  error.value = "";
  success.value = "";
  const removed: number[] = [];
  const errors: string[] = [];

  try {
    for (let i = 0; i < pending.length; i++) {
      const id = pending[i];
      const item = drafts.value.find((d) => d.id === id);
      const name = item ? resolveDraftDisplay(item, timeZone.value).name : `#${id}`;
      progress.value = `Deleting ${i + 1} of ${pending.length}: ${name}`;
      try {
        await api(`/api/drafts/${id}`, {
          method: "DELETE",
          headers: authHeaders(),
        });
        drafts.value = drafts.value.filter((d) => d.id !== id);
        toggleSelected(id, false);
        removed.push(id);
      } catch (e: any) {
        errors.push(`${name}: ${e.message || "failed"}`);
        if (isCampfireTokenError(e)) {
          invalidateToken();
          break;
        }
      }
    }
    if (removed.length && !errors.length) {
      toast.success(
        removed.length === 1 ? "Draft deleted" : `${removed.length} drafts deleted`,
      );
    } else if (removed.length && errors.length) {
      toast.success(`Deleted ${removed.length}, ${errors.length} failed`);
      error.value = errors.join("; ");
    } else {
      error.value = errors.join("; ") || "Failed to delete drafts";
    }
  } finally {
    busy.value = false;
    progress.value = "";
  }
}

function edit(id: number) {
  navigateTo(`/create/drafts/${id}`);
}

async function postItem(item: MeetupDraftItem) {
  const payload = parseDraftPayload(item);
  const body = {
    ...buildMeetupBodyFromDraft(payload, timeZone.value),
    draftId: item.id,
  };
  const event = await api<{ id: string; name: string }>("/api/campfire/meetups", {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  drafts.value = drafts.value.filter((d) => d.id !== item.id);
  toggleSelected(item.id, false);
  return event;
}

async function postOne(id: number) {
  const item = drafts.value.find((d) => d.id === id);
  if (!item) return;

  posting.value = true;
  error.value = "";
  success.value = "";
  const name = resolveDraftDisplay(item, timeZone.value).name;
  progress.value = `Posting “${name}”…`;
  try {
    const event = await postItem(item);
    toast.success("Meetup posted", event.name || undefined);
  } catch (e: any) {
    error.value = e.message || "Failed to post meetup";
    if (isCampfireTokenError(e)) invalidateToken();
  } finally {
    posting.value = false;
    progress.value = "";
  }
}

async function postMany(ids: number[]) {
  const pending = ids
    .map((id) => drafts.value.find((d) => d.id === id))
    .filter((d): d is MeetupDraftItem => !!d);
  if (!pending.length) {
    error.value = "No drafts to post";
    return;
  }

  posting.value = true;
  error.value = "";
  success.value = "";
  const created: string[] = [];
  const errors: string[] = [];

  try {
    for (let i = 0; i < pending.length; i++) {
      const item = pending[i];
      const name = resolveDraftDisplay(item, timeZone.value).name;
      progress.value = `Posting ${i + 1} of ${pending.length}: ${name}`;
      try {
        const event = await postItem(item);
        created.push(event.name || name);
      } catch (e: any) {
        errors.push(`${name}: ${e.message || "failed"}`);
        if (isCampfireTokenError(e)) {
          invalidateToken();
          break;
        }
      }
    }
    if (created.length && !errors.length) {
      toast.success(
        created.length === 1 ? "Meetup posted" : `${created.length} meetups posted`,
        created.length === 1 ? created[0] : undefined,
      );
    } else if (created.length && errors.length) {
      toast.success(`Posted ${created.length}, ${errors.length} failed`);
      error.value = errors.join("; ");
    } else {
      error.value = errors.join("; ") || "All posts failed";
    }
  } finally {
    posting.value = false;
    progress.value = "";
  }
}

function creatorLabel(item: MeetupDraftItem) {
  const c = item.creator;
  if (!c) return "";
  return c.displayName || c.username || "";
}

const draftRows = computed(() =>
  drafts.value.map((item) => {
    const raw = parseDraftPayload(item);
    const text = resolveDraftTextFields(raw, timeZone.value);
    const name = text.name || "?";
    const cover = coverImageSrc(text.coverPhotoUrl, apiBase as string, { width: 112 });
    return {
      item,
      name,
      cover,
      initial: name.slice(0, 1).toUpperCase(),
      clubName: raw.clubName || "Club",
      liveEventName: raw.liveEventName || "No live event",
      templateName: raw.templateName || "Custom",
      when: formatDraftWhen(raw.eventTime, timeFormat.value),
      creator: creatorLabel(item),
    };
  }),
);
</script>

<template>
  <AppShell>
    <div v-if="loaded && user" class="panel">
      <div class="page-head">
        <div>
          <h2>Drafts{{ drafts.length ? ` (${drafts.length})` : "" }}</h2>
          <p class="muted">
            Club-shared meetups ready to post — visible to every admin of that club.
            Build new ones on <NuxtLink to="/create">Create</NuxtLink>.
          </p>
        </div>
        <div class="page-head-end">
          <div class="page-actions">
            <NuxtLink to="/create" class="btn primary create-action">
              <Icon name="plus" />
              Create
            </NuxtLink>
          </div>
          <CampfireIdentity />
        </div>
      </div>

      <p v-if="progress" class="muted">{{ progress }}</p>
      <p v-if="error" class="error">{{ error }}</p>
      <p v-if="success" class="success">{{ success }}</p>

      <ListBulkBar
        v-if="draftRows.length"
        :selected-count="selectedCount"
        :all-selected="allSelected"
        :disabled="posting || busy"
        @toggle-all="toggleSelectAll"
        @clear="selectedIds = new Set()"
      >
        <button
          type="button"
          class="btn primary"
          :disabled="posting || busy || !token"
          @click="askPostSelected"
        >
          <Icon name="post" />
          {{ posting ? "Posting…" : "Post" }}
        </button>
        <button
          type="button"
          class="btn bulk-danger"
          :disabled="posting || busy"
          @click="askClearSelected"
        >
          <Icon name="trash" />
          Delete
        </button>
      </ListBulkBar>

      <ul v-if="draftRows.length" class="item-list">
        <li
          v-for="row in draftRows"
          :key="row.item.id"
          class="item-row has-check"
          :class="{ 'is-selected': isSelected(row.item.id) }"
          role="button"
          tabindex="0"
          :aria-label="`Edit ${row.name}`"
          @click="edit(row.item.id)"
          @keydown.enter.prevent="edit(row.item.id)"
        >
          <label class="item-check" @click.stop @keydown.enter.stop>
            <input
              type="checkbox"
              :checked="isSelected(row.item.id)"
              :disabled="posting || busy"
              :aria-label="`Select ${row.name}`"
              @change="toggleSelected(row.item.id)"
            />
          </label>
          <div class="item-cover" aria-hidden="true">
            <img v-if="row.cover" :src="row.cover" alt="" loading="lazy" decoding="async" />
            <span v-else>{{ row.initial }}</span>
          </div>
          <div class="item-body">
            <div class="item-title">
              <strong class="item-name">{{ row.name }}</strong>
            </div>
            <div class="item-meta muted">
              <span>{{ row.clubName }}</span>
              <span class="meta-sep">{{ row.liveEventName }}</span>
              <span class="meta-sep">{{ row.templateName }}</span>
              <span class="meta-sep">{{ row.when }}</span>
              <span v-if="row.creator" class="meta-sep">by {{ row.creator }}</span>
            </div>
          </div>
          <div class="item-actions" @click.stop>
            <button
              type="button"
              class="icon-btn icon-btn-accent"
              title="Post"
              aria-label="Post"
              :disabled="posting || busy || !token"
              @click="askPostOne(row.item.id)"
            >
              <Icon name="post" />
            </button>
            <button
              type="button"
              class="icon-btn"
              title="Edit"
              aria-label="Edit"
              :disabled="posting || busy"
              @click="edit(row.item.id)"
            >
              <Icon name="edit" />
            </button>
            <button
              type="button"
              class="icon-btn icon-btn-danger"
              title="Delete"
              aria-label="Delete"
              :disabled="posting || busy"
              @click="askRemoveOne(row.item.id)"
            >
              <Icon name="trash" />
            </button>
          </div>
        </li>
      </ul>
      <p v-else class="muted">
        No drafts yet. Save a meetup from
        <NuxtLink to="/create">Create</NuxtLink>
        to post it later.
      </p>
    </div>

    <ConfirmDialog
      :open="confirmKind != null"
      :title="confirmTitle"
      :message="confirmMessage"
      :confirm-label="confirmLabel"
      :danger="confirmDanger"
      :busy="posting || busy"
      @cancel="closeConfirm"
      @confirm="onConfirmAction"
    />
  </AppShell>
</template>

<style scoped>
.page-head {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  align-items: flex-start;
  margin-bottom: 1rem;
}
.page-head h2 {
  margin: 0 0 0.35rem;
  font-size: 1.15rem;
}
.page-head .muted {
  margin: 0;
}
.page-head-end {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  margin-left: auto;
  flex-wrap: wrap;
}
.page-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  align-items: center;
}
.page-actions .create-action {
  margin-left: 0.25rem;
}
</style>
