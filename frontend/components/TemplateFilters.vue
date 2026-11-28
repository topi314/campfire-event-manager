<script setup lang="ts">
import type { TemplateFilters } from "~/composables/useTemplateFilters";

const props = defineProps<{
  filters: TemplateFilters;
  /** e.g. a single creator's profile, where the creator filter is meaningless. */
  hideCreator?: boolean;
}>();

const f = props.filters;
// Search + category + language + sort, plus creator and (mine) status when shown.
const selectCount = computed(
  () => 3 + (props.hideCreator ? 0 : 1) + (f.variant === "mine" ? 1 : 0),
);
const id = (name: string) => `${f.variant}-filter-${name}`;

function optionText(label: string, count: number) {
  return `${label} (${count})`;
}
</script>

<template>
  <div class="template-filters">
    <form
      class="filters"
      :style="{ '--filter-cols': selectCount }"
      role="search"
      @submit.prevent
    >
      <div class="field filter-search">
        <label :for="id('q')">Search</label>
        <input
          :id="id('q')"
          v-model="f.q"
          type="search"
          placeholder="Name, listing, category, creator…"
          autocomplete="off"
        />
      </div>
      <div class="field">
        <label :for="id('category')">Category</label>
        <select :id="id('category')" v-model="f.category">
          <option value="">Any</option>
          <option v-for="c in f.categoryFacets" :key="c.value" :value="c.value">
            {{ optionText(c.label, c.count) }}
          </option>
        </select>
      </div>
      <div class="field">
        <label :for="id('language')">Language</label>
        <select :id="id('language')" v-model="f.language">
          <option value="">Any</option>
          <option v-for="l in f.languageFacets" :key="l.value" :value="l.value">
            {{ optionText(l.label, l.count) }}
          </option>
        </select>
      </div>
      <div v-if="!hideCreator" class="field">
        <label :for="id('creator')">Creator</label>
        <select :id="id('creator')" v-model="f.creator">
          <option value="">Anyone</option>
          <option v-for="c in f.creatorFacets" :key="c.value" :value="c.value">
            {{ optionText(c.label, c.count) }}
          </option>
        </select>
      </div>
      <div v-if="f.variant === 'mine'" class="field">
        <label :for="id('status')">Status</label>
        <select :id="id('status')" v-model="f.status">
          <option v-for="s in f.statusFacets" :key="s.value" :value="s.value">
            {{ s.value === "all" ? s.label : optionText(s.label, s.count) }}
          </option>
        </select>
      </div>
      <div class="field">
        <label :for="id('sort')">Sort</label>
        <select :id="id('sort')" v-model="f.sort">
          <option v-for="s in f.sortOptions" :key="s.value" :value="s.value">{{ s.label }}</option>
        </select>
      </div>
    </form>
    <p v-if="f.activeCount" class="filter-summary muted">
      Showing {{ f.filtered.length }} of {{ f.total }}
      <button type="button" class="link-btn" @click="f.reset()">Clear filters</button>
    </p>
  </div>
</template>

<style scoped>
.template-filters {
  margin: 1rem 0 1.15rem;
}
.filters {
  display: grid;
  grid-template-columns: minmax(9rem, 1.6fr) repeat(var(--filter-cols, 4), minmax(6.5rem, 1fr));
  gap: 0.65rem 0.75rem;
  align-items: end;
}
.filters .field {
  margin-bottom: 0;
  min-width: 0;
}
.filters select {
  width: 100%;
  text-overflow: ellipsis;
}
@media (max-width: 1100px) {
  .filters {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .filter-search {
    grid-column: 1 / -1;
  }
}
@media (max-width: 560px) {
  .filters {
    grid-template-columns: 1fr 1fr;
  }
}
.filter-summary {
  margin: 0.6rem 0 0;
  font-size: 0.85rem;
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
}
.link-btn {
  background: none;
  border: none;
  padding: 0;
  color: var(--accent);
  cursor: pointer;
  font: inherit;
}
.link-btn:hover {
  text-decoration: underline;
}
</style>
