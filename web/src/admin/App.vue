<template>
  <LoginGate v-if="!store.user" title="管理端" subtitle="活动 · 门票 · 数据 · 设备" :roles="['admin']" @login="onLogin" />
  <div v-else class="admin-layout">
    <aside class="sidebar" :class="{ open: sidebarOpen }">
      <div class="nova-logo side-brand">
        <span class="mark">✦</span>
        <span class="name">星萌票务<small>NOVA</small></span>
      </div>
      <nav class="nav">
        <router-link v-for="item in nav" :key="item.path" :to="item.path" class="nav-item"
          :class="{ active: route.path === item.path }" @click="sidebarOpen = false">
          <el-icon><component :is="item.icon" /></el-icon>
          <span>{{ item.label }}</span>
          <el-tooltip v-if="item.path === '/ticket-requests' && trSummary.pendingRequests > 0"
            :content="`待审 ${trSummary.pendingRequests} 单 / ${trSummary.pendingItems} 条明细`" placement="right">
            <el-badge :value="trSummary.pendingRequests" :max="99" class="nav-badge" />
          </el-tooltip>
        </router-link>
      </nav>
      <div class="side-foot muted">v3.0 · 兼容旧版门票</div>
    </aside>
    <div class="sidebar-mask" v-if="sidebarOpen" @click="sidebarOpen = false"></div>

    <div class="main">
      <header class="header">
        <div class="flex items-center gap-12">
          <el-button class="menu-btn" text @click="sidebarOpen = !sidebarOpen"><el-icon size="20"><Fold /></el-icon></el-button>
          <h2 class="page-title">{{ route.meta.title }}</h2>
        </div>
        <div class="flex items-center gap-12">
          <el-select v-model="eventIdProxy" placeholder="选择活动" style="width:220px" size="default">
            <el-option v-for="e in store.events" :key="e.id" :label="e.name" :value="e.id">
              <span>{{ e.name }}</span>
              <el-tag size="small" :type="statusType(e.status)" style="margin-left:8px">{{ statusLabel(e.status) }}</el-tag>
            </el-option>
          </el-select>
          <el-dropdown trigger="click" @command="onUserCommand">
            <span class="user-chip">
              <el-avatar :size="28" style="background:var(--nova-primary)">{{ (store.user.display_name || store.user.username || '?')[0] }}</el-avatar>
              {{ store.user.display_name || store.user.username }} ▾
            </span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="settings">修改密码</el-dropdown-item>
                <el-dropdown-item divided command="logout">退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>
      <main class="content">
        <router-view />
      </main>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElNotification } from 'element-plus';
import LoginGate from '../shared/LoginGate.vue';
import { api, clearSession } from '../shared/api';
import { store, loadEvents, setEvent } from './store';
import { EVENT_STATUS } from '../shared/format';

const route = useRoute();
const router = useRouter();
const sidebarOpen = ref(false);

const nav = [
  { path: '/', label: '概览', icon: 'DataAnalysis' },
  { path: '/events', label: '活动管理', icon: 'Calendar' },
  { path: '/tickets', label: '门票管理', icon: 'Ticket' },
  { path: '/ticket-requests', label: '发券审批', icon: 'Stamp' },
  { path: '/import', label: '旧票导入', icon: 'Upload' },
  { path: '/cn', label: '圈名管理', icon: 'Star' },
  { path: '/logs', label: '检票日志', icon: 'Document' },
  { path: '/keys', label: '设备密钥', icon: 'Key' },
  { path: '/users', label: '账号管理', icon: 'User' },
  { path: '/settings', label: '设置', icon: 'Setting' },
];

// 发券审批待审角标 + 超时未审站内提醒（30 秒轮询）
const trSummary = ref({ pendingRequests: 0, pendingItems: 0, unreadAlerts: 0 });
const notifiedAlerts = new Set();
const alertNotifications = new Map();
let trTimer = null;
let trPollVersion = 0;

function closeAlertNotifications() {
  for (const notification of alertNotifications.values()) notification.close();
  alertNotifications.clear();
}

async function pollTicketRequests() {
  if (!store.user) return;
  const version = ++trPollVersion;
  try {
    const [s, data] = await Promise.all([
      api('/ticket-requests/summary'),
      api('/ticket-requests/alerts'),
    ]);
    if (version !== trPollVersion || !store.user) return;
    trSummary.value = s;
    const activeIds = new Set(data.rows.map((a) => a.id));
    for (const [id, notification] of alertNotifications) {
      if (!activeIds.has(id)) {
        notification.close();
        alertNotifications.delete(id);
      }
    }
    for (const a of data.rows) {
      if (notifiedAlerts.has(a.id)) continue;
      notifiedAlerts.add(a.id);
      const notification = ElNotification({
        title: '发券申请超时未审', message: a.message, type: 'warning', duration: 0,
        onClose: () => alertNotifications.delete(a.id),
      });
      alertNotifications.set(a.id, notification);
    }
  } catch { /* 静默：不影响主流程 */ }
}

watch(() => store.ticketRequestsRevision, pollTicketRequests);
watch(() => store.user, (u) => {
  if (u) pollTicketRequests();
  else {
    trPollVersion++;
    trSummary.value = { pendingRequests: 0, pendingItems: 0, unreadAlerts: 0 };
    closeAlertNotifications();
    notifiedAlerts.clear();
  }
});

const eventIdProxy = computed({
  get: () => store.eventId,
  set: (v) => setEvent(v),
});

function statusType(s) { return EVENT_STATUS[s]?.type || 'info'; }
function statusLabel(s) { return EVENT_STATUS[s]?.label || s; }

async function onLogin(u) {
  store.user = u;
  await loadEvents();
}

function onUserCommand(cmd) {
  if (cmd === 'logout') {
    clearSession();
    store.user = null;
  } else if (cmd === 'settings') {
    router.push('/settings');
  }
}

onMounted(async () => {
  if (store.user) {
    try { await loadEvents(); } catch { clearSession(); store.user = null; }
  }
  pollTicketRequests();
  trTimer = setInterval(pollTicketRequests, 30000);
});

onUnmounted(() => {
  if (trTimer) clearInterval(trTimer);
  trPollVersion++;
  closeAlertNotifications();
});
</script>

<style scoped>
.admin-layout { display: flex; min-height: 100vh; }
.sidebar {
  width: 220px; flex-shrink: 0;
  background: #191734;
  color: #cfcbe8;
  display: flex; flex-direction: column;
  position: sticky; top: 0; height: 100vh;
  z-index: 30;
}
.side-brand { padding: 20px 18px 16px; }
.side-brand .name { color: #fff; }
.side-brand .name small { color: #7a74a8; }
.nav { flex: 1; padding: 6px 10px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
.nav-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: 10px;
  color: #a5a0c8; text-decoration: none; font-size: 14px;
  transition: background .12s ease, color .12s ease;
}
.nav-item:hover { background: rgba(255, 255, 255, .06); color: #fff; }
.nav-item.active { background: linear-gradient(90deg, rgba(109, 90, 224, .35), rgba(217, 70, 239, .18)); color: #fff; font-weight: 600; }
.nav-badge { margin-left: auto; }
.nav-badge :deep(.el-badge__content) { border: none; }
.side-foot { padding: 14px 18px; font-size: 11.5px; color: #5d5789; }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 22px;
  background: rgba(255, 255, 255, .85);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--nova-border);
  position: sticky; top: 0; z-index: 20;
}
.page-title { margin: 0; font-size: 17px; }
.user-chip { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 13.5px; }
.content { padding: 22px; flex: 1; }
.menu-btn { display: none; }
.sidebar-mask { display: none; }

@media (max-width: 900px) {
  .sidebar { position: fixed; left: 0; top: 0; transform: translateX(-100%); transition: transform .2s ease; }
  .sidebar.open { transform: none; }
  .sidebar-mask { display: block; position: fixed; inset: 0; background: rgba(0,0,0,.4); z-index: 25; }
  .menu-btn { display: inline-flex; }
  .content { padding: 14px; }
}
</style>