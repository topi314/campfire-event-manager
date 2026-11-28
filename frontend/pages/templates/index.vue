<script setup lang="ts">
import type { MeetupTemplate } from "~/types";
import { formatInstant } from "~/utils/datetime";
import { templateLanguageLabel } from "~/utils/languages";
import { coverImageSrc } from "~/utils/covers";
import { copyTemplateBrowseUrl } from "~/utils/templateShare";
import { templateCategory, templatePayload } from "~/composables/useTemplateFilters";

const { user, loaded, ensureAuth } = useAuth();
const { api } = useApi();
const { timeZone, timeFormat } = usePreferences();
const toast = useToast();
const route = useRoute();
const { apiBase } = useRuntimeConfig().public;

// Legacy: /templates?edit=123 → /templates/123/edit
const legacy = route.query.edit;
if (typeof legacy === "string" && /^\d+$/.test(legacy)) {
  await navigateTo(`/templates/${legacy}/edit`, { redirectCode: 301, replace: true });
}

const templates = ref<MeetupTemplate[]>([]);
const listLoaded = ref(false);
const error = ref("");
const success = ref("");
const importing = ref(false);
const publishingId = ref<number | null>(null);
const unlinkingId = ref<number | null>(null);
const shareBusyId = ref<number | null>(null);
const hiddenBusyId = ref<number | null>(null);
const bulkBusy = ref(false);
const publishTarget = ref<MeetupTemplate | null>(null);
const publishDescription = ref("");
const preview = ref<MeetupTemplate | null>(null);

const filters = useTemplateFilters(templates, {
  variant: "mine",
  selfId: computed(() => user.value?.id),
});
const filteredTemplates = computed(() => filters.filtered);
const selection = useListSelection(filteredTemplates);
const selectedTemplates = selection.selected;

onMounted(async () => {
  // Don't wait for /api/me before asking for the list; the session cookie is all the API needs.
  const listing = load();
  if (!(await ensureAuth())) return;
  await listing;
});

async function load() {
  try {
    templates.value = await api<MeetupTemplate[]>("/api/templates");
    selection.prune(templates.value.map((t) => t.id));
  } catch (e: any) {
    error.value = e.message || "Failed to load templates";
  } finally {
    listLoaded.value = true;
  }
}

function coverOf(t: MeetupTemplate) {
  return coverImageSrc(templatePayload(t).coverPhotoUrl, apiBase as string, { width: 112 });
}

function categoryLabel(t: MeetupTemplate) {
  return templateCategory(t);
}

function startCreate() {
  navigateTo("/templates/new");
}

function openPreview(t: MeetupTemplate) {
  preview.value = t;
}

async function copyShareLink(t: MeetupTemplate) {
  if (shareBusyId.value != null) return;
  shareBusyId.value = t.id;
  error.value = "";
  try {
    const url = await copyTemplateBrowseUrl(t.id);
    toast.success("Link copied", url);
  } catch (e: any) {
    error.value = e.message || "Could not copy link";
  } finally {
    shareBusyId.value = null;
  }
}

async function toggleHidden(t: MeetupTemplate) {
  if (hiddenBusyId.value != null) return;
  const hidden = !t.hidden;
  hiddenBusyId.value = t.id;
  error.value = "";
  try {
    await api(`/api/templates/${t.id}/hidden`, {
      method: "PUT",
      body: JSON.stringify({ hidden }),
    });
    templates.value = templates.value.map((x) => (x.id === t.id ? { ...x, hidden } : x));
    if (preview.value?.id === t.id) preview.value = { ...preview.value, hidden };
    toast.success(hidden ? "Template hidden" : "Template unhidden", t.name || undefined);
  } catch (e: any) {
    error.value = e.message || "Failed to update template";
  } finally {
    hiddenBusyId.value = null;
  }
}

function closePreview() {
  preview.value = null;
}

function onPreviewEdit() {
  if (preview.value) void goEdit(preview.value);
}

async function goEdit(t: MeetupTemplate) {
  closePreview();
  await navigateTo(`/templates/${t.id}/edit`);
}

async function remove(id: number) {
  if (!confirm("Delete this template?")) return;
  const name = templates.value.find((t) => t.id === id)?.name;
  error.value = "";
  try {
    await api(`/api/templates/${id}`, { method: "DELETE" });
    if (preview.value?.id === id) closePreview();
    await load();
    toast.success("Template deleted", name || undefined);
  } catch (e: any) {
    error.value = e.message || "Failed to delete";
  }
}

function openPublishModal(t: MeetupTemplate) {
  if (t.origin) {
    error.value = "Unlink from the original before publishing";
    success.value = "";
    return;
  }
  publishTarget.value = t;
  publishDescription.value = (t.publishDescription || "").trim();
  error.value = "";
  success.value = "";
  if (!(t.language || "").trim()) {
    error.value = "Set a language on the template (edit) before publishing";
  }
}

async function unlinkFromOriginal(t: MeetupTemplate) {
  if (!t.origin || unlinkingId.value) return;
  const ok = window.confirm(
    "Unlink from original? This copy will keep its current values and no longer follow updates.",
  );
  if (!ok) return;
  unlinkingId.value = t.id;
  error.value = "";
  try {
    await api(`/api/templates/${t.id}/unlink`, { method: "POST" });
    await load();
    if (preview.value?.id === t.id) {
      preview.value = templates.value.find((x) => x.id === t.id) || null;
    }
    toast.success("Unlinked from original", t.name || undefined);
  } catch (e: any) {
    error.value = e.message || "Failed to unlink template";
  } finally {
    unlinkingId.value = null;
  }
}

function closePublishModal() {
  if (publishingId.value) return;
  publishTarget.value = null;
  publishDescription.value = "";
}

async function confirmPublish() {
  const t = publishTarget.value;
  if (!t) return;
  if (!(t.language || "").trim()) {
    error.value = "Set a language on the template (edit) before publishing";
    return;
  }
  publishingId.value = t.id;
  error.value = "";
  try {
    await api(`/api/templates/${t.id}/publish`, {
      method: "POST",
      body: JSON.stringify({
        description: publishDescription.value.trim(),
      }),
    });
    await load();
    if (preview.value?.id === t.id) {
      preview.value = templates.value.find((x) => x.id === t.id) || preview.value;
    }
    toast.success(
      t.publishedAt ? "Listing updated" : "Template published",
      t.name || undefined,
    );
    publishTarget.value = null;
    publishDescription.value = "";
  } catch (e: any) {
    error.value = e.message || "Failed to publish";
  } finally {
    publishingId.value = null;
  }
}

async function unpublish(t: MeetupTemplate) {
  publishingId.value = t.id;
  error.value = "";
  try {
    await api(`/api/templates/${t.id}/unpublish`, { method: "POST" });
    await load();
    if (preview.value?.id === t.id) {
      preview.value = templates.value.find((x) => x.id === t.id) || preview.value;
    }
    toast.success("Template unpublished", t.name || undefined);
  } catch (e: any) {
    error.value = e.message || "Failed to unpublish";
  } finally {
    publishingId.value = null;
  }
}

type ImportResult = {
  templates?: { name: string; id: number; updated?: boolean }[];
  created?: number;
  updated?: number;
};

function exportRecord(t: MeetupTemplate) {
  return {
    id: t.id,
    name: t.name,
    ...(t.language ? { language: t.language } : {}),
    payload: t.payload,
  };
}

function triggerDownload(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function onImport(ev: Event) {
  const input = ev.target as HTMLInputElement;
  if (!input.files?.length) return;
  importing.value = true;
  error.value = "";
  try {
    const fd = new FormData();
    for (const f of Array.from(input.files)) {
      fd.append("files", f);
    }
    const res = await api<ImportResult>("/api/templates/import", {
      method: "POST",
      body: fd,
    });
    await load();
    const created = res.created ?? 0;
    const updated = res.updated ?? 0;
    const total = created + updated || res.templates?.length || input.files.length;
    const parts: string[] = [];
    if (updated) parts.push(`${updated} updated`);
    if (created) parts.push(`${created} created`);
    toast.success(
      parts.length
        ? `Import complete — ${parts.join(", ")}`
        : total === 1
          ? "Template imported"
          : `${total} templates imported`,
    );
    input.value = "";
  } catch (e: any) {
    error.value = e.message || "Import failed";
  } finally {
    importing.value = false;
  }
}

function download(t: MeetupTemplate) {
  triggerDownload(
    `${t.name.replace(/[^\w.-]+/g, "_") || "template"}.json`,
    exportRecord(t),
  );
}

function downloadMany() {
  const list = filteredTemplates.value;
  if (!list.length) return;
  if (list.length === 1) {
    download(list[0]);
    return;
  }
  triggerDownload("campfire-templates.json", {
    templates: list.map(exportRecord),
  });
  toast.success(`Exported ${list.length} templates`);
}

function plural(n: number) {
  return `${n} ${n === 1 ? "template" : "templates"}`;
}

async function bulkSetHidden(hidden: boolean) {
  const list = selectedTemplates.value.filter((t) => !!t.hidden !== hidden);
  if (!list.length || bulkBusy.value) return;
  bulkBusy.value = true;
  error.value = "";
  try {
    const ids = list.map((t) => t.id);
    await api("/api/templates/hidden", {
      method: "PUT",
      body: JSON.stringify({ ids, hidden }),
    });
    const changed = new Set(ids);
    templates.value = templates.value.map((t) => (changed.has(t.id) ? { ...t, hidden } : t));
    toast.success(`${plural(ids.length)} ${hidden ? "hidden" : "unhidden"}`);
  } catch (e: any) {
    error.value = e.message || "Failed to update templates";
  } finally {
    bulkBusy.value = false;
  }
}

function bulkExport() {
  const list = selectedTemplates.value;
  if (!list.length) return;
  if (list.length === 1) {
    download(list[0]);
    return;
  }
  triggerDownload("campfire-templates.json", { templates: list.map(exportRecord) });
  toast.success(`Exported ${plural(list.length)}`);
}

async function bulkDelete() {
  const list = selectedTemplates.value;
  if (!list.length || bulkBusy.value) return;
  if (!confirm(`Delete ${plural(list.length)}? This cannot be undone.`)) return;
  bulkBusy.value = true;
  error.value = "";
  try {
    const results = await Promise.allSettled(
      list.map((t) => api(`/api/templates/${t.id}`, { method: "DELETE" })),
    );
    const failed = results.filter((r) => r.status === "rejected").length;
    if (preview.value && list.some((t) => t.id === preview.value?.id)) closePreview();
    await load();
    const deleted = list.length - failed;
    if (deleted) toast.success(`${plural(deleted)} deleted`);
    if (failed) error.value = `Failed to delete ${plural(failed)}`;
  } finally {
    bulkBusy.value = false;
  }
}
</script>


<template>
  <AppShell>
    <div v-if="!loaded" class="panel">
      <p class="muted">Loading…</p>
    </div>
    <div v-else-if="user" class="panel">
        <div class="page-head">
          <div>
            <h2>My templates</h2>
            <p class="muted">
              Your private library. Use them on
              <NuxtLink to="/create">Create</NuxtLink>,
              post later from
              <NuxtLink to="/create/drafts">Drafts</NuxtLink>,
              or publish to
              <NuxtLink to="/templates/browse">Browse templates</NuxtLink>.
              Hide the ones you rarely use to keep them out of the Create template list.
            </p>
          </div>
          <div class="page-actions">
            <label class="btn">
              <Icon name="import" />
              {{ importing ? "Importing…" : "Import" }}
              <input
                type="file"
                accept="application/json,.json"
                multiple
                hidden
                :disabled="importing"
                @change="onImport"
              />
            </label>
            <button
              type="button"
              class="btn"
              :disabled="!filteredTemplates.length"
              :title="
                filteredTemplates.length === templates.length
                  ? 'Export all templates as one JSON file'
                  : 'Export the filtered templates as one JSON file'
              "
              @click="downloadMany"
            >
              <Icon name="export" />
              Export{{ filteredTemplates.length && filteredTemplates.length !== templates.length ? ` (${filteredTemplates.length})` : "" }}
            </button>
            <button type="button" class="primary" @click="startCreate">
              <Icon name="plus" />
              New template
            </button>
          </div>
        </div>

        <p v-if="error" class="error">{{ error }}</p>
        <p v-if="success" class="success">{{ success }}</p>

        <TemplateFilters v-if="templates.length" :filters="filters" />

        <ListBulkBar
          v-if="filteredTemplates.length"
          :selected-count="selectedTemplates.length"
          :all-selected="selection.allSelected.value"
          :disabled="bulkBusy"
          @toggle-all="selection.toggleAll"
          @clear="selection.clear"
        >
          <button
            type="button"
            class="btn"
            :disabled="bulkBusy || !selectedTemplates.some((t) => !t.hidden)"
            @click="bulkSetHidden(true)"
          >
            <Icon name="hide" />
            Hide
          </button>
          <button
            type="button"
            class="btn"
            :disabled="bulkBusy || !selectedTemplates.some((t) => t.hidden)"
            @click="bulkSetHidden(false)"
          >
            <Icon name="unhide" />
            Unhide
          </button>
          <button type="button" class="btn" :disabled="bulkBusy" @click="bulkExport">
            <Icon name="export" />
            Export
          </button>
          <button type="button" class="btn bulk-danger" :disabled="bulkBusy" @click="bulkDelete">
            <Icon name="trash" />
            Delete
          </button>
        </ListBulkBar>

        <ul v-if="filteredTemplates.length" class="item-list">
          <li
            v-for="t in filteredTemplates"
            :key="t.id"
            class="item-row has-check"
            :class="{ 'is-dimmed': t.hidden, 'is-selected': selection.isSelected(t) }"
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
                <span v-if="t.publishedAt" class="badge">Published</span>
                <span v-if="t.origin && t.synced" class="badge subtle">Synced</span>
                <span v-if="t.hidden" class="cat-badge" title="Not listed in the Create template dropdown">Hidden</span>
                <span v-if="categoryLabel(t)" class="cat-badge">{{ categoryLabel(t) }}</span>
                <span v-if="t.language" class="cat-badge">{{ templateLanguageLabel(t.language) }}</span>
              </div>
              <p v-if="t.publishDescription" class="item-desc muted">
                {{ t.publishDescription }}
              </p>
              <div class="item-meta muted">
                <span>Updated {{ formatInstant(t.updatedAt, timeZone, timeFormat) }}</span>
                <template v-if="t.origin">
                  <span class="meta-sep">
                    {{ t.synced ? "Synced with" : "Based on" }}
                    <NuxtLink :to="`/templates/browse/${t.origin.id}`" @click.stop>
                      {{ t.origin.name }}
                    </NuxtLink>
                    <template v-if="t.origin.publisher">
                      by
                      <NuxtLink
                        :to="`/profiles/${t.origin.publisher.id}`"
                        @click.stop
                      >
                        {{ t.origin.publisher.displayName || t.origin.publisher.username }}
                      </NuxtLink>
                    </template>
                  </span>
                </template>
              </div>
            </div>
            <div class="item-actions" @click.stop>
              <button
                type="button"
                class="icon-btn icon-btn-accent"
                title="Edit"
                aria-label="Edit"
                @click="goEdit(t)"
              >
                <Icon name="edit" />
              </button>
              <button
                v-if="t.origin"
                type="button"
                class="icon-btn"
                title="Unlink from original"
                aria-label="Unlink from original"
                :disabled="unlinkingId === t.id"
                @click="unlinkFromOriginal(t)"
              >
                <Icon name="unlink" />
              </button>
              <button
                v-if="!t.origin && !t.publishedAt"
                type="button"
                class="icon-btn"
                title="Publish"
                aria-label="Publish"
                :disabled="publishingId === t.id"
                @click="openPublishModal(t)"
              >
                <Icon name="publish" />
              </button>
              <template v-else-if="!t.origin && t.publishedAt">
                <button
                  type="button"
                  class="icon-btn"
                  title="Edit listing"
                  aria-label="Edit listing"
                  :disabled="publishingId === t.id"
                  @click="openPublishModal(t)"
                >
                  <Icon name="publish" />
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  title="Unpublish"
                  aria-label="Unpublish"
                  :disabled="publishingId === t.id"
                  @click="unpublish(t)"
                >
                  <Icon name="unpublish" />
                </button>
              </template>
              <button
                v-if="t.publishedAt"
                type="button"
                class="icon-btn"
                title="Copy link"
                aria-label="Copy link"
                :disabled="shareBusyId === t.id"
                @click="copyShareLink(t)"
              >
                <Icon name="share" />
              </button>
              <button
                type="button"
                class="icon-btn"
                :title="t.hidden ? 'Unhide' : 'Hide'"
                :aria-label="t.hidden ? 'Unhide' : 'Hide'"
                :aria-pressed="!!t.hidden"
                :disabled="hiddenBusyId === t.id"
                @click="toggleHidden(t)"
              >
                <Icon :name="t.hidden ? 'unhide' : 'hide'" />
              </button>
              <button
                type="button"
                class="icon-btn"
                title="Export"
                aria-label="Export"
                @click="download(t)"
              >
                <Icon name="export" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn-danger"
                title="Delete"
                aria-label="Delete"
                @click="remove(t.id)"
              >
                <Icon name="trash" />
              </button>
            </div>
          </li>
        </ul>
        <p v-else-if="!listLoaded" class="muted">Loading…</p>
        <p v-else-if="templates.length" class="muted">No templates match these filters.</p>
        <p v-else class="muted">No templates yet. Create one to get started.</p>

        <TemplatePreview
          v-if="preview"
          variant="mine"
          :template="preview"
          @close="closePreview"
          @edit="onPreviewEdit"
        />

        <div
          v-if="publishTarget"
          class="modal-backdrop"
          @click.self="closePublishModal"
        >
          <div class="modal" role="dialog" aria-modal="true" aria-labelledby="publish-modal-title">
            <h2 id="publish-modal-title">
              {{ publishTarget.publishedAt ? "Edit listing" : "Publish to Browse" }}
            </h2>
            <p class="muted">
              Share “{{ publishTarget.name }}” with other Community Ambassadors.
              Language:
              <strong>{{ templateLanguageLabel(publishTarget.language) || "—" }}</strong>
              (set when editing the template).
            </p>
            <div class="field">
              <label for="publish-desc">Listing description (optional)</label>
              <textarea
                id="publish-desc"
                v-model="publishDescription"
                rows="3"
                maxlength="500"
                placeholder="What is this template for? When do you use it?"
              />
              <p class="hint muted">{{ publishDescription.length }}/500</p>
            </div>
            <div class="modal-actions">
              <button type="button" :disabled="!!publishingId" @click="closePublishModal">
                Cancel
              </button>
              <button
                type="button"
                class="primary"
                :disabled="!!publishingId || !(publishTarget.language || '').trim()"
                @click="confirmPublish"
              >
                {{
                  publishingId
                    ? "…"
                    : publishTarget.publishedAt
                      ? "Save listing"
                      : "Publish"
                }}
              </button>
            </div>
          </div>
        </div>
    </div>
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
.page-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.hint {
  margin: 0.35rem 0 0;
  font-size: 0.85rem;
}
</style>
