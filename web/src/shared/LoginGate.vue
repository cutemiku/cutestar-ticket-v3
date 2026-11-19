<template>
  <div class="login-wrap">
    <div class="nova-card login-card pop-in">
      <div class="nova-logo">
        <span class="mark">✦</span>
        <span class="name">星萌票务<small>NOVA</small></span>
      </div>
      <h1>{{ title }}</h1>
      <p class="sub">{{ subtitle }}</p>
      <el-form @submit.prevent="submit">
        <el-form-item>
          <el-input v-model="username" size="large" placeholder="用户名" autocomplete="username" :prefix-icon="User" />
        </el-form-item>
        <el-form-item>
          <el-input v-model="password" size="large" type="password" placeholder="密码" show-password
            autocomplete="current-password" :prefix-icon="Lock" @keyup.enter="submit" />
        </el-form-item>
        <div v-if="siteKey" ref="cfEl" class="cf-box"></div>
        <el-button type="primary" size="large" style="width:100%" :loading="loading" @click="submit">
          登 录
        </el-button>
        <p v-if="error" class="login-error">{{ error }}</p>
      </el-form>
      <p class="muted" style="font-size:12px;margin-top:20px;text-align:center">
        <slot name="footer"></slot>
      </p>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { User, Lock } from '@element-plus/icons-vue';
import { api, setSession } from '../shared/api';
import { loadTurnstile, renderTurnstile, removeTurnstile } from '../shared/turnstile';

const props = defineProps({
  title: { type: String, default: '登录' },
  subtitle: { type: String, default: '' },
  roles: { type: Array, default: () => [] },
});
const emit = defineEmits(['login']);

const username = ref('');
const password = ref('');
const loading = ref(false);
const error = ref('');

// Cloudflare Turnstile：服务端配置了 siteKey 才显示勾选框
const siteKey = ref('');
const cfToken = ref('');
const cfEl = ref(null);
let widgetId = null;

function mountWidget() {
  // v-if 渲染的容器要等 DOM 更新后才能挂载
  nextTick(() => {
    loadTurnstile().then(() => {
      if (!cfEl.value || !window.turnstile) return;
      widgetId = renderTurnstile(cfEl.value, siteKey.value, (t) => { cfToken.value = t; });
    }).catch(() => { /* 脚本加载失败时提交会被服务端拦截 */ });
  });
}
function resetWidget() {
  removeTurnstile(widgetId);
  widgetId = null;
  cfToken.value = '';
  if (siteKey.value) mountWidget();
}
onMounted(async () => {
  try {
    const data = await api('/public/config');
    siteKey.value = data.turnstile_site_key || '';
    if (siteKey.value) mountWidget();
  } catch { /* 拿不到配置则不启用验证码 */ }
});
onBeforeUnmount(() => removeTurnstile(widgetId));

async function submit() {
  if (!username.value || !password.value) {
    error.value = '请输入用户名和密码';
    return;
  }
  if (siteKey.value && !cfToken.value) {
    error.value = '请先完成人机验证';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const data = await api('/auth/login', { method: 'POST', body: { username: username.value, password: password.value, cfToken: cfToken.value } });
    if (props.roles.length && !props.roles.includes(data.user.role)) {
      error.value = `该账号角色为「${data.user.role}」，无权使用此终端`;
      loading.value = false;
      resetWidget();
      return;
    }
    setSession(data.token, data.user);
    emit('login', data.user);
  } catch (e) {
    error.value = e.message;
    resetWidget();
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-error { color: var(--nova-red); font-size: 13px; margin: 12px 0 0; text-align: center; }
.cf-box { margin: 0 0 14px; min-height: 68px; }
</style>