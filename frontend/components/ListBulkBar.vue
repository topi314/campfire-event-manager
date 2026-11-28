<script setup lang="ts">
/** Select-all checkbox above an `.item-list`, with bulk actions (default slot) once something is selected. */
defineProps<{
  selectedCount: number;
  allSelected: boolean;
  disabled?: boolean;
}>();

defineEmits<{
  toggleAll: [];
  clear: [];
}>();
</script>

<template>
  <div class="bulk-bar">
    <label class="bulk-select-all">
      <input
        type="checkbox"
        :checked="allSelected"
        :indeterminate.prop="selectedCount > 0 && !allSelected"
        :disabled="disabled"
        @change="$emit('toggleAll')"
      />
      <span v-if="selectedCount">{{ selectedCount }} selected</span>
      <span v-else class="muted">Select all</span>
    </label>
    <div v-if="selectedCount" class="bulk-actions">
      <slot />
      <button type="button" class="btn" :disabled="disabled" @click="$emit('clear')">Clear</button>
    </div>
  </div>
</template>
