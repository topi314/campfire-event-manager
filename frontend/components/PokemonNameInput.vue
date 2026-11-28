<script setup lang="ts">
/**
 * Text input with a searchable Pokémon dropdown for eventPokemon placeholders.
 * Names come in the meetup language; search also matches English names.
 * With `multiple`, the value is a ", "-separated list and picks edit the last entry.
 */
interface PokemonOption {
  slug: string;
  dex: number;
  name: string;
  en?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    language: string;
    id?: string;
    required?: boolean;
    multiple?: boolean;
  }>(),
  { id: undefined, required: false, multiple: false },
);
const emit = defineEmits<{
  "update:modelValue": [value: string];
  input: [];
}>();

const MAX_RESULTS = 40;

/** Module-level cache so every field and remount shares one request per language. */
const cache = ((globalThis as any).__pokemonOptionsCache ??= new Map<
  string,
  Promise<PokemonOption[]>
>()) as Map<string, Promise<PokemonOption[]>>;

const { api } = useApi();
const options = ref<PokemonOption[]>([]);
const open = ref(false);
const active = ref(-1);
const listEl = ref<HTMLUListElement | null>(null);
const inputEl = ref<HTMLInputElement | null>(null);

function loadOptions(lang: string) {
  const key = (lang || "en").toLowerCase();
  let p = cache.get(key);
  if (!p) {
    p = api<{ pokemon: PokemonOption[] }>(
      `/api/pokemon?lang=${encodeURIComponent(key)}`,
    )
      .then((r) => r.pokemon || [])
      .catch((err) => {
        cache.delete(key);
        throw err;
      });
    cache.set(key, p);
  }
  p.then((list) => {
    if ((props.language || "en").toLowerCase() === key) options.value = list;
  }).catch(() => {
    /* dropdown stays empty; typing still works */
  });
}

watch(() => props.language, (lang) => loadOptions(lang), { immediate: true });

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s\-_().,:'’]+/g, " ")
    .trim();
}

const folded = computed(() =>
  options.value.map((o) => ({
    o,
    name: fold(o.name),
    en: o.en ? fold(o.en) : "",
  })),
);

/** The list entry being edited: whole value, or the part after the last comma. */
const currentTerm = computed(() => {
  const v = props.modelValue || "";
  if (!props.multiple) return v.trim();
  const i = v.lastIndexOf(",");
  return (i >= 0 ? v.slice(i + 1) : v).trim();
});

const results = computed<PokemonOption[]>(() => {
  const q = fold(currentTerm.value);
  if (!q) return [];
  const starts: PokemonOption[] = [];
  const wordStarts: PokemonOption[] = [];
  const contains: PokemonOption[] = [];
  for (const f of folded.value) {
    const hay = [f.name, f.en];
    if (hay.some((h) => h && h.startsWith(q))) starts.push(f.o);
    else if (hay.some((h) => h && h.includes(" " + q))) wordStarts.push(f.o);
    else if (hay.some((h) => h && h.includes(q))) contains.push(f.o);
    if (starts.length >= MAX_RESULTS) break;
  }
  return [...starts, ...wordStarts, ...contains].slice(0, MAX_RESULTS);
});

watch(results, () => {
  active.value = results.value.length ? 0 : -1;
});

function onInput(e: Event) {
  emit("update:modelValue", (e.target as HTMLInputElement).value);
  emit("input");
  open.value = true;
}

function pick(o: PokemonOption) {
  let next = o.name;
  if (props.multiple) {
    const v = props.modelValue || "";
    const i = v.lastIndexOf(",");
    next = (i >= 0 ? v.slice(0, i + 1).trimEnd() + " " : "") + o.name;
  }
  emit("update:modelValue", next);
  emit("input");
  open.value = false;
  inputEl.value?.focus();
}

function scrollActiveIntoView() {
  nextTick(() => {
    const el = listEl.value?.children[active.value] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  });
}

function onKeydown(e: KeyboardEvent) {
  const n = results.value.length;
  if (e.key === "ArrowDown") {
    if (!n) return;
    e.preventDefault();
    open.value = true;
    active.value = (active.value + 1) % n;
    scrollActiveIntoView();
  } else if (e.key === "ArrowUp") {
    if (!n) return;
    e.preventDefault();
    open.value = true;
    active.value = (active.value - 1 + n) % n;
    scrollActiveIntoView();
  } else if (e.key === "Enter" || e.key === "Tab") {
    if (open.value && n && active.value >= 0) {
      const hit = results.value[active.value];
      if (fold(hit.name) !== fold(currentTerm.value)) {
        e.preventDefault();
        pick(hit);
      } else {
        open.value = false;
      }
    }
  } else if (e.key === "Escape") {
    if (open.value) {
      e.preventDefault();
      open.value = false;
    }
  }
}

function onBlur() {
  // Delay so a mousedown on an option still lands.
  setTimeout(() => {
    open.value = false;
  }, 120);
}

const listId = computed(() => (props.id ? `${props.id}-pokemon-list` : undefined));
const showList = computed(() => open.value && results.value.length > 0);
</script>

<template>
  <div class="pokemon-input">
    <input
      :id="id"
      ref="inputEl"
      :value="modelValue"
      type="text"
      autocomplete="off"
      spellcheck="false"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="showList"
      :aria-controls="listId"
      :aria-activedescendant="showList && active >= 0 ? `${listId}-${active}` : undefined"
      :required="required"
      :placeholder="multiple ? 'Type to search, comma for more' : 'Type to search'"
      @input="onInput"
      @focus="open = true"
      @blur="onBlur"
      @keydown="onKeydown"
    />
    <ul v-if="showList" :id="listId" ref="listEl" class="pokemon-results" role="listbox">
      <li
        v-for="(o, i) in results"
        :id="`${listId}-${i}`"
        :key="o.slug"
        role="option"
        :aria-selected="i === active"
        :class="{ active: i === active }"
        @mousedown.prevent="pick(o)"
        @mousemove="active = i"
      >
        <span class="dex">#{{ o.dex }}</span>
        <span class="name">{{ o.name }}</span>
        <span v-if="o.en" class="en">{{ o.en }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.pokemon-input {
  position: relative;
}
.pokemon-input input {
  width: 100%;
}
.pokemon-results {
  position: absolute;
  z-index: 1000;
  left: 0;
  right: 0;
  top: calc(100% + 0.2rem);
  margin: 0;
  padding: 0.25rem;
  list-style: none;
  max-height: 16rem;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-elevated);
  box-shadow: 0 8px 24px color-mix(in srgb, #000 18%, transparent);
}
.pokemon-results li {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.4rem 0.55rem;
  border-radius: calc(var(--radius) - 2px);
  color: var(--text);
  cursor: pointer;
  line-height: 1.35;
}
.pokemon-results li.active {
  background: color-mix(in srgb, var(--accent) 14%, var(--bg-input));
}
.dex {
  flex: none;
  min-width: 2.6rem;
  font-size: 0.8rem;
  color: var(--muted, #888);
  font-variant-numeric: tabular-nums;
}
.name {
  flex: 1 1 auto;
  min-width: 0;
}
.en {
  flex: none;
  font-size: 0.8rem;
  color: var(--muted, #888);
}
</style>
