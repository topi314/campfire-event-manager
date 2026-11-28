import type { Ref } from "vue";

/**
 * Checkbox selection for a list. Only items in `visible` (e.g. the filtered list)
 * count as selected, so hidden-by-filter items never get bulk actions.
 */
export function useListSelection<T extends { id: number }>(visible: Ref<T[]>) {
  const selectedIds = ref<Set<number>>(new Set());

  const selected = computed(() => visible.value.filter((t) => selectedIds.value.has(t.id)));
  const allSelected = computed(
    () => visible.value.length > 0 && visible.value.every((t) => selectedIds.value.has(t.id)),
  );

  function isSelected(t: T) {
    return selectedIds.value.has(t.id);
  }

  function toggle(t: T) {
    const next = new Set(selectedIds.value);
    if (next.has(t.id)) next.delete(t.id);
    else next.add(t.id);
    selectedIds.value = next;
  }

  function toggleAll() {
    const next = new Set(selectedIds.value);
    const all = allSelected.value;
    for (const t of visible.value) {
      if (all) next.delete(t.id);
      else next.add(t.id);
    }
    selectedIds.value = next;
  }

  function clear() {
    selectedIds.value = new Set();
  }

  /** Drop ids that no longer exist (after a reload or delete). */
  function prune(existing: Iterable<number>) {
    const keep = new Set(existing);
    selectedIds.value = new Set([...selectedIds.value].filter((id) => keep.has(id)));
  }

  return { selectedIds, selected, allSelected, isSelected, toggle, toggleAll, clear, prune };
}
