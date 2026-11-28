import type { Ref } from "vue";
import type { MeetupTemplate } from "~/types";
import { copyTemplateBrowseUrl } from "~/utils/templateShare";

type LikeState = {
  likeCount: number;
  likedByMe: boolean;
  likers?: MeetupTemplate["likers"];
};

function plural(n: number) {
  return `${n} ${n === 1 ? "template" : "templates"}`;
}

/** Add-to-mine, like and share actions for published templates (Browse + Profiles), single and bulk. */
export function usePublishedTemplateActions(opts: {
  templates: Ref<MeetupTemplate[]>;
  preview: Ref<MeetupTemplate | null>;
  error: Ref<string>;
  /** Called after a template ends up unliked (the Liked profile view drops it). */
  onUnliked?: (id: number) => void;
}) {
  const { api } = useApi();
  const toast = useToast();
  const { templates, preview, error } = opts;

  const busyId = ref<number | null>(null);
  const likeBusyId = ref<number | null>(null);
  const shareBusyId = ref<number | null>(null);
  const bulkBusy = ref(false);

  function applyLikeState(id: number, state: LikeState) {
    const patch = {
      likeCount: state.likeCount,
      likedByMe: state.likedByMe,
      likers: state.likers || [],
    };
    const idx = templates.value.findIndex((x) => x.id === id);
    if (idx >= 0) templates.value[idx] = { ...templates.value[idx], ...patch };
    if (preview.value?.id === id) preview.value = { ...preview.value, ...patch };
    if (!state.likedByMe) opts.onUnliked?.(id);
  }

  async function addToMine(t: MeetupTemplate): Promise<boolean> {
    busyId.value = t.id;
    error.value = "";
    try {
      await api(`/api/templates/${t.id}/clone`, { method: "POST" });
      toast.success("Added to My templates", t.name || undefined);
      return true;
    } catch (e: any) {
      error.value = e.message || "Failed to add template";
      return false;
    } finally {
      busyId.value = null;
    }
  }

  async function toggleLike(t: MeetupTemplate) {
    likeBusyId.value = t.id;
    error.value = "";
    try {
      const state = await api<LikeState>(`/api/templates/${t.id}/like`, {
        method: t.likedByMe ? "DELETE" : "POST",
      });
      applyLikeState(t.id, state);
    } catch (e: any) {
      error.value = e.message || "Failed to update like";
    } finally {
      likeBusyId.value = null;
    }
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

  /** Returns true when every template was added. */
  async function bulkAddToMine(list: MeetupTemplate[]): Promise<boolean> {
    if (!list.length || bulkBusy.value) return false;
    bulkBusy.value = true;
    error.value = "";
    try {
      const results = await Promise.allSettled(
        list.map((t) => api(`/api/templates/${t.id}/clone`, { method: "POST" })),
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      const added = list.length - failed;
      if (added) toast.success(`${plural(added)} added to My templates`);
      if (failed) error.value = `Failed to add ${plural(failed)}`;
      return failed === 0;
    } finally {
      bulkBusy.value = false;
    }
  }

  async function bulkSetLiked(list: MeetupTemplate[], liked: boolean) {
    const todo = list.filter((t) => !!t.likedByMe !== liked);
    if (!todo.length || bulkBusy.value) return;
    bulkBusy.value = true;
    error.value = "";
    try {
      const results = await Promise.allSettled(
        todo.map(async (t) => {
          const state = await api<LikeState>(`/api/templates/${t.id}/like`, {
            method: liked ? "POST" : "DELETE",
          });
          applyLikeState(t.id, state);
        }),
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      const done = todo.length - failed;
      if (done) toast.success(`${plural(done)} ${liked ? "liked" : "unliked"}`);
      if (failed) error.value = `Failed to update ${plural(failed)}`;
    } finally {
      bulkBusy.value = false;
    }
  }

  return {
    busyId,
    likeBusyId,
    shareBusyId,
    bulkBusy,
    addToMine,
    toggleLike,
    copyShareLink,
    bulkAddToMine,
    bulkSetLiked,
  };
}
