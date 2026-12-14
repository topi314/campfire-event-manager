<script setup lang="ts">
const { user, loaded, ensureAuth } = useAuth();
const { api } = useApi();
const toast = useToast();

type AccessUser = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  whitelisted: boolean;
  bugHexe: boolean;
  note: string;
};

const users = ref<AccessUser[]>([]);
const admins = ref<AccessUser[]>([]);
const loading = ref(true);
const error = ref("");
const busyIds = ref(new Set<string>());

const newId = ref("");
const newWhitelisted = ref(true);
const newBugHexe = ref(false);
const newNote = ref("");
const adding = ref(false);

const isAdmin = computed(() => !!user.value?.admin);
const newIdValid = computed(() => /^[0-9]{15,22}$/.test(newId.value.trim()));

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const res = await api<{ users: AccessUser[]; admins: AccessUser[] }>("/api/admin/access");
    users.value = res.users;
    admins.value = res.admins;
  } catch (e: any) {
    error.value = e.message || "Failed to load users";
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  if (!(await ensureAuth())) {
    await navigateTo("/login");
    return;
  }
  if (!isAdmin.value) {
    loading.value = false;
    return;
  }
  await load();
});

function label(u: AccessUser) {
  return u.displayName || u.username || "";
}

async function save(u: AccessUser) {
  await api(`/api/admin/access/${encodeURIComponent(u.id)}`, {
    method: "PUT",
    body: JSON.stringify({ whitelisted: u.whitelisted, bugHexe: u.bugHexe, note: u.note }),
  });
}

function setBusy(id: string, on: boolean) {
  const next = new Set(busyIds.value);
  if (on) next.add(id);
  else next.delete(id);
  busyIds.value = next;
}

async function update(u: AccessUser, patch: Partial<Pick<AccessUser, "whitelisted" | "bugHexe" | "note">>) {
  const before = { whitelisted: u.whitelisted, bugHexe: u.bugHexe, note: u.note };
  Object.assign(u, patch);
  setBusy(u.id, true);
  try {
    await save(u);
  } catch (e: any) {
    Object.assign(u, before);
    toast.error("Could not save", e.message || undefined);
  } finally {
    setBusy(u.id, false);
  }
}

function onNoteChange(u: AccessUser, ev: Event) {
  const note = (ev.target as HTMLInputElement).value.trim();
  if (note !== u.note) void update(u, { note });
}

async function add() {
  const id = newId.value.trim();
  if (!newIdValid.value || adding.value) return;
  if (users.value.some((u) => u.id === id)) {
    toast.error("Already in the list", "Change that user's toggles below instead.");
    return;
  }
  adding.value = true;
  try {
    await save({
      id,
      username: "",
      displayName: "",
      avatarUrl: "",
      whitelisted: newWhitelisted.value,
      bugHexe: newBugHexe.value,
      note: newNote.value.trim(),
    });
    toast.success("User added", id);
    newId.value = "";
    newNote.value = "";
    newWhitelisted.value = true;
    newBugHexe.value = false;
    await load();
  } catch (e: any) {
    toast.error("Could not add user", e.message || undefined);
  } finally {
    adding.value = false;
  }
}

async function remove(u: AccessUser) {
  if (!confirm(`Remove ${label(u) || u.id}? They lose whitelist and Bug Hexe access.`)) return;
  setBusy(u.id, true);
  try {
    await api(`/api/admin/access/${encodeURIComponent(u.id)}`, { method: "DELETE" });
    users.value = users.value.filter((x) => x.id !== u.id);
    toast.success("User removed", label(u) || u.id);
  } catch (e: any) {
    toast.error("Could not remove user", e.message || undefined);
  } finally {
    setBusy(u.id, false);
  }
}
</script>

<template>
  <AppShell>
    <div v-if="loaded && user" class="panel">
      <div class="page-head">
        <h2>Admin</h2>
      </div>

      <p v-if="!isAdmin" class="muted">Only admins can open this page.</p>
      <template v-else>
        <section class="admin-section">
          <h3>Users</h3>
          <p class="muted hint">
            Whitelisted users can log in without being in a Community Ambassador Discord
            server. Bug Hexe users get the Bug Hexe easter egg. Removing someone from the
            whitelist takes effect at their next login.
          </p>

          <form class="add-row" @submit.prevent="add">
            <div class="add-id">
              <label for="admin-new-id">Discord user ID</label>
              <input
                id="admin-new-id"
                v-model="newId"
                inputmode="numeric"
                autocomplete="off"
                placeholder="123456789012345678"
              />
            </div>
            <div class="add-note">
              <label for="admin-new-note">Note (optional)</label>
              <input id="admin-new-note" v-model="newNote" maxlength="200" autocomplete="off" />
            </div>
            <label class="check">
              <input v-model="newWhitelisted" type="checkbox" />
              Whitelisted
            </label>
            <label class="check">
              <input v-model="newBugHexe" type="checkbox" />
              Bug Hexe
            </label>
            <button type="submit" class="primary" :disabled="!newIdValid || adding">Add</button>
          </form>

          <p v-if="error" class="error">{{ error }}</p>
          <p v-else-if="loading" class="muted">Loading…</p>
          <p v-else-if="!users.length" class="muted">No users yet.</p>
          <table v-else class="access-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Whitelisted</th>
                <th>Bug Hexe</th>
                <th>Note</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="u in users" :key="u.id">
                <td>
                  <div class="who">
                    <img v-if="u.avatarUrl" :src="u.avatarUrl" alt="" class="avatar" />
                    <span v-else class="avatar avatar-fallback" aria-hidden="true">?</span>
                    <div>
                      <div>{{ label(u) || "Not logged in yet" }}</div>
                      <div class="muted small">{{ u.id }}</div>
                    </div>
                  </div>
                </td>
                <td>
                  <input
                    type="checkbox"
                    :checked="u.whitelisted"
                    :disabled="busyIds.has(u.id)"
                    :aria-label="`Whitelist ${label(u) || u.id}`"
                    @change="update(u, { whitelisted: ($event.target as HTMLInputElement).checked })"
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    :checked="u.bugHexe"
                    :disabled="busyIds.has(u.id)"
                    :aria-label="`Bug Hexe for ${label(u) || u.id}`"
                    @change="update(u, { bugHexe: ($event.target as HTMLInputElement).checked })"
                  />
                </td>
                <td>
                  <input
                    :value="u.note"
                    maxlength="200"
                    :disabled="busyIds.has(u.id)"
                    :aria-label="`Note for ${label(u) || u.id}`"
                    @change="onNoteChange(u, $event)"
                  />
                </td>
                <td class="actions">
                  <button
                    type="button"
                    class="danger"
                    :disabled="busyIds.has(u.id)"
                    @click="remove(u)"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="admin-section">
          <h3>Admins</h3>
          <p class="muted hint">
            Admins are set in the server config (<code>discord_auth.admins</code>) and can
            always log in.
          </p>
          <ul class="admin-list">
            <li v-for="a in admins" :key="a.id" class="who">
              <img v-if="a.avatarUrl" :src="a.avatarUrl" alt="" class="avatar" />
              <span v-else class="avatar avatar-fallback" aria-hidden="true">?</span>
              <div>
                <div>{{ label(a) || "Not logged in yet" }}</div>
                <div class="muted small">{{ a.id }}</div>
              </div>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </AppShell>
</template>

<style scoped>
.page-head h2 {
  margin: 0 0 1rem;
  font-size: 1.15rem;
}
.admin-section + .admin-section {
  margin-top: 1.75rem;
}
.admin-section h3 {
  margin: 0 0 0.4rem;
  font-size: 0.95rem;
}
.hint {
  margin: 0 0 0.9rem;
  font-size: 0.85rem;
}
.add-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem 1rem;
  margin-bottom: 1rem;
}
.add-id {
  flex: 0 1 15rem;
}
.add-note {
  flex: 1 1 14rem;
}
.check {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0 0 0.6rem;
  color: var(--text);
  font-size: 0.9rem;
}
.access-table {
  width: 100%;
  border-collapse: collapse;
}
.access-table th {
  text-align: left;
  font-weight: 500;
  font-size: 0.8rem;
  color: var(--muted);
  padding: 0 0.6rem 0.45rem;
  border-bottom: 1px solid var(--border);
}
.access-table td {
  padding: 0.5rem 0.6rem;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}
.access-table td:nth-child(2),
.access-table td:nth-child(3),
.access-table th:nth-child(2),
.access-table th:nth-child(3) {
  text-align: center;
  width: 6.5rem;
}
.access-table td.actions {
  text-align: right;
  width: 1%;
}
.who {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.avatar {
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  flex: none;
  object-fit: cover;
}
.avatar-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-input);
  border: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.85rem;
}
.small {
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}
.admin-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.6rem;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
@media (max-width: 720px) {
  .access-table th:nth-child(4),
  .access-table td:nth-child(4) {
    display: none;
  }
}
</style>
