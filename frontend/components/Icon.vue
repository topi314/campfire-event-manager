<script setup lang="ts">
export type IconName =
  | "post"
  | "edit"
  | "trash"
  | "share"
  | "publish"
  | "unpublish"
  | "unlink"
  | "export"
  | "import"
  | "add"
  | "plus"
  | "search"
  | "clear"
  | "save"
  | "create"
  | "hide"
  | "unhide";

defineProps<{
  name: IconName;
}>();
</script>

<template>
  <svg class="ui-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <!-- Post / send -->
    <template v-if="name === 'post'">
      <path
        d="M4.5 12.5 19 5l-3.5 14-3.2-5.2L4.5 12.5Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <path
        d="M12.3 13.8 19 5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Edit / pencil -->
    <template v-else-if="name === 'edit'">
      <path
        d="M4 20h4.2L18.6 9.6a2 2 0 0 0 0-2.8l-1.4-1.4a2 2 0 0 0-2.8 0L4 15.8V20Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <path
        d="m13 7 4 4"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Trash -->
    <template v-else-if="name === 'trash'">
      <path d="M5 7h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
      <path
        d="M9 7V5.8A1.8 1.8 0 0 1 10.8 4h2.4A1.8 1.8 0 0 1 15 5.8V7"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="M8 7h8l-.7 11.2a1.8 1.8 0 0 1-1.8 1.7h-3a1.8 1.8 0 0 1-1.8-1.7L8 7Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
    </template>

    <!-- Share / link -->
    <template v-else-if="name === 'share'">
      <circle cx="18" cy="5" r="2.25" stroke="currentColor" stroke-width="1.75" />
      <circle cx="6" cy="12" r="2.25" stroke="currentColor" stroke-width="1.75" />
      <circle cx="18" cy="19" r="2.25" stroke="currentColor" stroke-width="1.75" />
      <path
        d="m8.1 10.8 7.8-4.6"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="m8.1 13.2 7.8 4.6"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Publish / make public (globe) -->
    <template v-else-if="name === 'publish'">
      <circle cx="12" cy="12" r="8.25" stroke="currentColor" stroke-width="1.75" />
      <path
        d="M12 3.75v16.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="M3.75 12h16.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="M5.8 7.5c1.8 1.2 3.9 1.85 6.2 1.85s4.4-.65 6.2-1.85"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="M5.8 16.5c1.8-1.2 3.9-1.85 6.2-1.85s4.4.65 6.2 1.85"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Unpublish / hide from browse (eye off) -->
    <template v-else-if="name === 'unpublish'">
      <path
        d="M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <circle cx="12" cy="12" r="2.4" stroke="currentColor" stroke-width="1.75" />
      <path
        d="m4.5 4.5 15 15"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Hide template (list, slashed) -->
    <template v-else-if="name === 'hide'">
      <path
        d="M9 7h10M9 12h10M9 17h10"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <circle cx="5" cy="7" r="1" fill="currentColor" />
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="5" cy="17" r="1" fill="currentColor" />
      <path
        d="m4 4 16 16"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Unhide template (list with check) -->
    <template v-else-if="name === 'unhide'">
      <path
        d="M4 7h10M4 12h10M4 17h6"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="m14 16.5 2.2 2.2L20.5 14"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- Unlink from original (broken chain) -->
    <template v-else-if="name === 'unlink'">
      <path
        d="M9.5 14.5a3.5 3.5 0 0 1 0-5l2.2-2.2a3.5 3.5 0 0 1 5 5L15.5 13.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M14.5 9.5a3.5 3.5 0 0 1 0 5L12.3 16.7a3.5 3.5 0 0 1-5-5L8.5 10.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="m4.5 4.5 15 15"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Export / download file -->
    <template v-else-if="name === 'export'">
      <path
        d="M12 4v10"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="m8.5 10.5 3.5 3.5 3.5-3.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M5 17v1.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V17"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Import / upload file -->
    <template v-else-if="name === 'import'">
      <path
        d="M12 14V4"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="m8.5 7.5 3.5-3.5 3.5 3.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M5 17v1.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V17"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Add to mine / file plus -->
    <template v-else-if="name === 'add'">
      <path
        d="M14 4.5H8.2A1.7 1.7 0 0 0 6.5 6.2v11.6A1.7 1.7 0 0 0 8.2 19.5h7.6a1.7 1.7 0 0 0 1.7-1.7V8.2L14 4.5Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <path
        d="M14 4.5V8h3.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path d="M12 11.5v5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
      <path d="M9.5 14h5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </template>

    <!-- Plus -->
    <template v-else-if="name === 'plus' || name === 'create'">
      <path d="M12 5v14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
      <path d="M5 12h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </template>

    <!-- Search -->
    <template v-else-if="name === 'search'">
      <circle cx="11" cy="11" r="6.25" stroke="currentColor" stroke-width="1.75" />
      <path
        d="m16 16 3.5 3.5"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
    </template>

    <!-- Clear / broom-ish X stack -->
    <template v-else-if="name === 'clear'">
      <path
        d="M5 7h14"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      />
      <path
        d="M8 7h8v10.2a1.8 1.8 0 0 1-1.8 1.8H9.8A1.8 1.8 0 0 1 8 17.2V7Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <path d="M10 11v5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
      <path d="M14 11v5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </template>

    <!-- Save / disk -->
    <template v-else-if="name === 'save'">
      <path
        d="M6 4h10.5L19 6.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <path d="M8 4v5h7V4" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" />
      <path d="M8 16h8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </template>
  </svg>
</template>

<style scoped>
.ui-icon {
  width: 1.15rem;
  height: 1.15rem;
  display: block;
  flex-shrink: 0;
}
</style>
