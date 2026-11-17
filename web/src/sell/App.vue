<template>
  <div class="sell-app">
    <LoginGate v-if="!user" title="售票端" subtitle="现场收款 · 系统记账 · 扫码售票" :roles="['admin', 'seller']" @login="onLogin" />

    <template v-else>
      <div v-if="!event" class="event-pick">
        <div class="nova-logo"><span class="mark">✦</span><span class="name">星萌票务<small>NOVA</small></span></div>
        <h2>选择售票活动</h2>
        <div v-if="events.length === 0" class="muted">当前没有进行中的活动。</div>
        <button v-for="e in events" :key="e.id" class="event-btn nova-card" @click="pickEvent(e)">
          <span class="t">{{ e.name }}</span>
          <span class="d muted">{{ e.venue || '未设置场馆' }}</span>
        </button>
        <el-button text class="muted mt-16" @click="logout">退出登录</el-button>
      </div>

      <div v-else class="sell-main">
        <header class="topbar nova-card">
          <div class="nova-logo"><span class="mark">✦</span><span class="name">{{ event.name }}<small>售票</small></span></div>
          <div class="flex items-center gap-12">
            <span class="stat-chip">未售 {{ stats.unsold }} · 已售 {{ stats.sold }}</span>
            <el-dropdown trigger="click" @command="onCommand">
              <span class="user-chip">{{ user.display_name || user.username }} ▾</span>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-if="events.length > 1" command="switch">切换活动</el-dropdown-item>
                  <el-dropdown-item command="scan">{{ scanMode ? '关闭扫码' : '开启扫码' }}</el-dropdown-item>
                  <el-dropdown-item divided command="logout">退出登录</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </header>

        <div class="sell-grid">
          <!-- 左：查找 -->
          <section class="nova-card pane">
            <h3>查找门票</h3>
            <div class="flex gap-8">
              <el-input v-model="query" placeholder="票号（如 XC0001）或二维码数据" size="large" clearable @keyup.enter="lookup" />
              <el-button type="primary" size="large" :loading="looking" @click="lookup">查找</el-button>
            </div>
            <div class="mt-16">
              <el-button :type="scanMode ? 'danger' : 'default'" plain @click="toggleScan">
                {{ scanMode ? '停止扫码' : '📷 扫码查找' }}
              </el-button>
            </div>
            <div v-show="scanMode" class="mt-16">
              <div id="sell-reader" class="reader"></div>
              <p v-if="cameraError" class="muted" style="font-size:12.5px">{{ cameraError }}</p>
            </div>

            <div class="unsold mt-24">
              <div class="flex items-center justify-between mb-16">
                <h3 style="margin:0">待售门票</h3>
                <el-select v-model="unsoldType" placeholder="全部票种" clearable size="small" style="width:140px" @change="loadUnsold">
                  <el-option v-for="t in types" :key="t.id" :label="t.name" :value="t.id" />
                </el-select>
              </div>
              <div class="unsold-list">
                <button v-for="t in unsold" :key="t.id" class="unsold-item" @click="selectTicket(t)">
                  <span class="mono num">{{ t.ticket_number }}</span>
                  <span class="muted">{{ t.type_name }}</span>
                  <el-tag size="small" type="info">未售</el-tag>
                </button>
                <div v-if="!unsold.length" class="muted" style="font-size:13px">暂无待售票</div>
              </div>
              <el-pagination v-if="unsoldTotal > unsold.length" size="small" layout="prev, pager, next" :total="unsoldTotal"
                :page-size="8" v-model:current-page="unsoldPage" @current-change="loadUnsold" class="mt-8" />
            </div>
          </section>

          <!-- 右：票详情与操作 -->
          <section class="nova-card pane">
            <h3>门票操作</h3>
            <div v-if="!ticket" class="empty muted">
              <div style="font-size:40px">🎟️</div>
              <p>扫码、输入票号或从左侧选择一张门票</p>
            </div>
            <div v-else class="ticket-detail fade-in" :key="ticket.id">
              <div class="ticket-head">
                <span class="mono big-num">{{ ticket.ticket_number }}</span>
                <el-tag :type="stateInfo.type" effect="dark" round>{{ stateInfo.label }}</el-tag>
              </div>
              <div class="kv"><span class="muted">票种</span><b>{{ ticket.type_name }}</b></div>
              <div class="kv"><span class="muted">圈名</span><b>{{ ticket.coser_name || '未登记' }}</b></div>
              <div class="kv"><span class="muted">入场时间</span><b>{{ fmtTime(ticket.entry_time) }}</b></div>
              <div class="kv"><span class="muted">售出时间</span><b>{{ fmtTime(ticket.sold_at) }}</b></div>
              <div class="kv data-row"><span class="muted">票数据</span><span class="mono data">{{ ticket.ticket_data }}</span></div>

              <div class="actions mt-24">
                <el-button v-if="ticket.state === 3" type="primary" size="large" class="flex-1" :loading="acting" @click="doAction('sell')">
                  ✓ 确认售出（现场已收款）
                </el-button>
                <el-button v-if="ticket.state === 0" type="warning" size="large" class="flex-1" :loading="acting" @click="doAction('refund')">
                  退票（收回票款）
                </el-button>
                <el-alert v-if="ticket.state === 1" type="success" :closable="false" title="该票已检票入场，不能退票" />
                <el-alert v-if="ticket.state === 2" type="error" :closable="false" title="黑名单票，禁止操作" />
              </div>
              <p v-if="actionMsg" class="action-msg" :class="actionMsg.ok ? 'ok' : 'err'">{{ actionMsg.text }}</p>
            </div>

            <div class="recent-sales mt-24">
              <h3>最近操作</h3>
              <div v-for="(r, i) in recentOps" :key="i" class="op-item">
                <el-tag size="small" :type="r.action === 'sell' ? 'success' : 'warning'">{{ r.action === 'sell' ? '售出' : '退票' }}</el-tag>
                <span class="mono">{{ r.number }}</span>
                <span class="muted time">{{ r.time }}</span>
              </div>
              <div v-if="!recentOps.length" class="muted" style="font-size:13px">暂无操作</div>
            </div>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { Html5Qrcode } from 'html5-qrcode';
import LoginGate from '../shared/LoginGate.vue';
import { api, cachedUser, clearSession } from '../shared/api';
import { playSound, unlockAudio } from '../shared/sound';
import { STATE, fmtTime } from '../shared/format';

const user = ref(cachedUser());
const events = ref([]);
const event = ref(null);
const types = ref([]);
const query = ref('');
const looking = ref(false);
const ticket = ref(null);
const acting = ref(false);
const actionMsg = ref(null);
const recentOps = ref([]);
const stats = ref({ unsold: 0, sold: 0 });
const unsold = ref([]);
const unsoldTotal = ref(0);
const unsoldPage = ref(1);
const unsoldType = ref(null);
const scanMode = ref(false);
const cameraError = ref('');

let scanner = null;
let statsTimer = null;
let lastCode = '';
let lastCodeAt = 0;

const stateInfo = computed(() => STATE[ticket.value?.state] || STATE[3]);

async function onLogin(u) {
  user.value = u;
  unlockAudio();
  const data = await api('/events/active/list');
  events.value = data.rows;
  if (events.value.length === 1) pickEvent(events.value[0]);
}

async function pickEvent(e) {
  event.value = e;
  const t = await api(`/events/${e.id}/types`);
  types.value = t.rows;
  loadUnsold();
  loadStats();
  clearInterval(statsTimer);
  statsTimer = setInterval(loadStats, 10000);
}

async function loadStats() {
  if (!event.value) return;
  try {
    const data = await api(`/events/${event.value.id}/stats`);
    stats.value = { unsold: data.counts[3], sold: data.counts[0] + data.counts[1] };
  } catch { /* ignore */ }
}

async function loadUnsold() {
  if (!event.value) return;
  const params = new URLSearchParams({ state: '3', page: String(unsoldPage.value), pageSize: '8' });
  if (unsoldType.value) params.set('type_id', String(unsoldType.value));
  const data = await api(`/events/${event.value.id}/tickets?${params}`);
  unsold.value = data.rows;
  unsoldTotal.value = data.total;
}

async function lookup() {
  const q = query.value.trim();
  if (!q) return;
  looking.value = true;
  actionMsg.value = null;
  try {
    const isNumber = /^[A-Za-z0-9]{1,12}$/.test(q) && q.length <= 12;
    const params = isNumber ? `number=${encodeURIComponent(q)}` : `data=${encodeURIComponent(q)}`;
    const data = await api(`/events/${event.value.id}/tickets/lookup?${params}`);
    ticket.value = data.ticket;
  } catch (e) {
    ticket.value = null;
    actionMsg.value = { ok: false, text: e.message };
    playSound('error');
  } finally {
    looking.value = false;
  }
}

function selectTicket(t) {
  ticket.value = t;
  actionMsg.value = null;
}

async function doAction(action) {
  acting.value = true;
  actionMsg.value = null;
  try {
    const data = await api(`/tickets/${ticket.value.id}`, { method: 'PATCH', body: { action } });
    ticket.value = { ...ticket.value, ...data.ticket };
    actionMsg.value = { ok: true, text: action === 'sell' ? '售出成功，祝观展愉快！' : '已退票，票回到未售状态' };
    playSound(action === 'sell' ? 'success' : 'warning');
    recentOps.value.unshift({
      action, number: ticket.value.ticket_number,
      time: new Date().toTimeString().slice(0, 8),
    });
    recentOps.value = recentOps.value.slice(0, 8);
    loadUnsold();
    loadStats();
  } catch (e) {
    actionMsg.value = { ok: false, text: e.message };
    playSound('error');
  } finally {
    acting.value = false;
  }
}

async function toggleScan() {
  scanMode.value = !scanMode.value;
  if (scanMode.value) {
    await nextTick();
    try {
      scanner = new Html5Qrcode('sell-reader', { verbose: false });
      await scanner.start({ facingMode: 'environment' }, { fps: 12, qrbox: 200 }, async (text) => {
        const now = Date.now();
        if (text === lastCode && now - lastCodeAt < 3000) return;
        lastCode = text; lastCodeAt = now;
        query.value = text;
        await lookup();
      }, () => {});
    } catch (e) {
      cameraError.value = '摄像头不可用：' + (e.message || e);
      scanMode.value = false;
    }
  } else {
    try { await scanner?.stop(); } catch { /* ignore */ }
    scanner = null;
  }
}

function onCommand(cmd) {
  if (cmd === 'logout') logout();
  else if (cmd === 'switch') { event.value = null; ticket.value = null; clearInterval(statsTimer); }
  else if (cmd === 'scan') toggleScan();
}

function logout() {
  clearInterval(statsTimer);
  try { scanner?.stop(); } catch { /* ignore */ }
  clearSession();
  user.value = null;
  event.value = null;
}

onMounted(async () => {
  if (user.value) {
    try {
      const data = await api('/events/active/list');
      events.value = data.rows;
      if (events.value.length === 1) pickEvent(events.value[0]);
    } catch {
      clearSession();
      user.value = null;
    }
  }
});
onBeforeUnmount(() => { clearInterval(statsTimer); try { scanner?.stop(); } catch { /* ignore */ } });
</script>

<style scoped>
.sell-app { min-height: 100vh; }
.sell-main { max-width: 1100px; margin: 0 auto; padding: 18px 16px 40px; }
.topbar {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 18px; margin-bottom: 16px;
}
.stat-chip { font-size: 12.5px; padding: 5px 12px; border-radius: 999px; background: var(--el-color-primary-light-9); color: var(--nova-primary-strong); font-weight: 600; }
.user-chip { cursor: pointer; font-size: 13px; color: var(--nova-text-2); }
.sell-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 860px) { .sell-grid { grid-template-columns: 1fr; } }
.pane { padding: 22px; }
.pane h3 { margin: 0 0 14px; font-size: 15px; }
.reader { width: 100%; max-width: 300px; border-radius: 12px; overflow: hidden; background: #000; }
.unsold-list { display: flex; flex-direction: column; gap: 6px; }
.unsold-item {
  display: flex; align-items: center; gap: 10px;
  padding: 9px 12px; border-radius: 10px;
  border: 1px solid var(--nova-border); background: #fafaff;
  cursor: pointer; font-family: inherit; font-size: 13px;
  transition: border-color .12s ease;
}
.unsold-item:hover { border-color: var(--nova-primary); }
.unsold-item .num { font-weight: 700; }
.unsold-item .muted { flex: 1; text-align: left; }
.empty { text-align: center; padding: 30px 0; }
.ticket-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.big-num { font-size: 24px; font-weight: 800; }
.kv { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px dashed var(--nova-border); font-size: 13.5px; }
.kv .muted { flex-shrink: 0; margin-right: 12px; }
.data-row .data { font-size: 11.5px; word-break: break-all; text-align: right; color: var(--nova-text-2); }
.actions { display: flex; }
.action-msg { font-size: 13.5px; margin: 12px 0 0; font-weight: 600; }
.action-msg.ok { color: #15803d; }
.action-msg.err { color: #b91c1c; }
.op-item { display: flex; align-items: center; gap: 10px; padding: 6px 0; font-size: 13px; }
.op-item .time { margin-left: auto; font-size: 12px; }
.event-pick { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; }
.event-pick h2 { margin: 12px 0 8px; }
.event-btn { width: min(420px, 92vw); text-align: left; display: flex; flex-direction: column; gap: 4px; padding: 18px 20px; cursor: pointer; font-family: inherit; }
.event-btn:hover { border-color: var(--nova-primary); }
.event-btn .t { font-size: 16px; font-weight: 700; }
.event-btn .d { font-size: 12.5px; }
</style>