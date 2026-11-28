<script setup lang="ts">
const { user, loaded, ensureAuth } = useAuth();
const isDev = import.meta.dev;

onMounted(async () => {
  if (await ensureAuth()) {
    await navigateTo("/create");
  }
});
</script>

<template>
  <div class="login-page">
    <div class="panel login-card">
      <div class="brand">
        <img class="brand-mark" src="/favicon.svg" alt="" />
        <h1>Campfire Event Manager</h1>
      </div>
      <p class="muted">
        Sign in with Discord. Access is limited to Community Ambassadors (configured guild or
        whitelist).
      </p>
      <p v-if="loaded && user" class="success">Already logged in. Redirecting…</p>
      <p v-else>
        <a class="btn primary" href="/auth/login?rd=/create">Login with Discord</a>
      </p>
      <!-- Only in `nuxt dev`; the API side needs `go run -tags dev`. -->
      <p v-if="isDev && !(loaded && user)" class="dev-login">
        <a class="btn" href="/auth/dev-login?user=1&rd=/create">Dev login (User 1)</a>
        <a class="btn" href="/auth/dev-login?user=2&rd=/create">Dev login (User 2)</a>
      </p>
    </div>
  </div>
</template>

<style scoped>
.dev-login {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  justify-content: center;
}
</style>
