<template>
  <div class="kiosk-dark check-app" :class="{ 'motion-off': desktop && motionMode === 'off' }">
    <LoginGate v-if="!user" title="检票端" subtitle="扫码入场 · 圈名个性化问候" :roles="['admin', 'checker']" @login="onLogin" />

    <template v-else>
      <!-- 活动选择 -->
      <div v-if="!event" class="event-pick">
        <div class="nova-logo"><span class="mark">✦</span><span class="name">星萌票务<small>NOVA</small></span></div>
        <h2>选择要检票的活动</h2>
        <div v-if="events.length === 0" class="muted">当前没有进行中的活动，请联系管理员在后台激活活动。</div>
        <button v-for="e in events" :key="e.id" class="event-btn" @click="pickEvent(e)">
          <span class="t">{{ e.name }}</span>
          <span class="d muted">{{ e.venue || '未设置场馆' }}</span>
        </button>
        <el-button text class="muted mt-16" @click="logout">退出登录</el-button>
      </div>

      <DesktopWorkspace v-else-if="desktop" :user="user" :event="event" :manual-mode="manualMode"
        v-model:manual-input="manualInput" v-model:motion-mode="motionMode" :checking="checking"
        :camera-error="cameraError" :result="result" :recent="recent" :stats="stats" :ping-ms="pingMs"
        @command="onCommand" @toggle-manual="toggleManual" @submit-manual="submitManual" @dismiss="dismissResult" />

      <!-- 手机端保留相机扫码和全屏核验提示 -->
      <div v-else class="check-main">
        <header class="topbar">
          <div class="nova-logo"><span class="mark">✦</span><div class="event-heading"><span class="name" :title="event.name">{{ event.name }}</span></div></div>
          <div class="top-right">
            <span class="ping" :class="pingClass" :title="'服务器延迟 ' + pingMs + 'ms'">
              <span class="dot"></span>{{ pingMs == null ? '…' : pingMs + 'ms' }}
            </span>
            <span class="stat-chip">已检 {{ stats.checked }} / {{ stats.total }}</span>
            <el-dropdown trigger="click" @command="onCommand">
              <span class="user-chip">{{ user.display_name || user.username }} ▾</span>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-if="events.length > 1" command="switch">切换活动</el-dropdown-item>
                  <el-dropdown-item command="manual">{{ manualMode ? '返回扫码' : '手动输入' }}</el-dropdown-item>
                  <el-dropdown-item divided command="logout">退出登录</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </header>

        <main class="stage">
          <section class="verification-zone" aria-label="门票核验">
            <div class="verification-body">
              <!-- 扫码视图 -->
              <div v-show="!manualMode" class="scanner-wrap">
                <div class="camera-viewport">
                  <div id="reader" class="reader"></div>
                </div>
                <p class="scan-tip muted">{{ cameraError || '将门票二维码对准框内，自动识别' }}</p>
                <el-button type="primary" plain @click="toggleManual"><span class="mobile-keyboard" aria-hidden="true">⌨ </span>手动输入票数据</el-button>
              </div>

              <!-- 手动输入 -->
              <div v-if="manualMode" class="manual-wrap fade-in">
                <h3>手动输入票数据</h3>
                <el-input v-model="manualInput" type="textarea" :rows="3" placeholder="粘贴二维码内容，或输入票号后按回车"
                  class="mono-input" @keyup.enter="submitManual" />
                <div class="flex gap-12 mt-16">
                  <el-button type="primary" size="large" class="flex-1" :loading="checking" @click="submitManual">核验</el-button>
                  <el-button size="large" @click="toggleManual">返回扫码</el-button>
                </div>
              </div>
            </div>
          </section>

          <aside class="operations-rail" aria-label="最近检票记录">
            <!-- 最近记录 -->
            <div class="recent">
              <div class="recent-heading"><div class="recent-title muted">最近检票</div></div>
              <div class="recent-list">
                <div v-for="r in recent" :key="r.id" class="recent-item">
                  <span class="state-dot" :style="{ background: resultColor(r.result) }"></span>
                  <span class="mono num" :title="r.ticket_number">{{ r.ticket_number || '无效票' }}</span>
                  <span class="muted cn" :title="r.coser_name">{{ r.coser_name || '' }}</span>
                  <span class="muted time">{{ shortTime(r.created_at) }}</span>
                </div>
                <div v-if="!recent.length" class="muted recent-empty">暂无记录</div>
              </div>
            </div>
          </aside>
        </main>

        <!-- 结果覆盖层 -->
        <transition name="el-fade-in">
          <div v-if="result" class="result-overlay" :style="{ '--rc': result.color }" @click="dismissResult" role="alert">
            <div class="result-panel pop-in">
              <div class="result-icon">{{ result.icon }}</div>
              <div class="result-cn" v-if="result.ticket_state === 0">欢迎回来，{{ result.coser_name }}！</div>
              <div class="result-title">{{ result.title }}</div>
              <div class="result-meta" v-if="result.ticket_number">
                <span class="mono">{{ result.ticket_number }}</span> · {{ result.name }}
              </div>
              <div class="result-sub muted" v-if="result.entry_time">入场时间 {{ result.entry_time }}</div>
              <div class="result-hint muted">点击任意处继续</div>
            </div>
          </div>
        </transition>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { Html5Qrcode } from 'html5-qrcode';
import LoginGate from '../shared/LoginGate.vue';
import DesktopWorkspace from './DesktopWorkspace.vue';
import { api, cachedUser, clearSession } from '../shared/api';
import { playSound, unlockAudio } from '../shared/sound';
import { CHECK_RESULT, fmtShortTime } from '../shared/format';

const props = defineProps({ desktop: Boolean });
const motionMode = ref(readMotionMode());
function readMotionMode() {
  try { return localStorage.getItem('nova_check_motion') === 'off' ? 'off' : 'standard'; }
  catch { return 'standard'; }
}
watch(motionMode, value => {
  try { localStorage.setItem('nova_check_motion', value); } catch { /* 本机存储不可用 */ }
});

const user = ref(cachedUser());
const events = ref([]);
const event = ref(null);
const manualMode = ref(false);
const manualInput = ref('');
const checking = ref(false);
const cameraError = ref('');
const result = ref(null);
const recent = ref([]);
const stats = ref({ checked: 0, total: 0 });
const pingMs = ref(null);

let scanner = null;
let pendingStart = null;
let resultTimer = null;
let pingTimer = null;
let statsTimer = null;
let recentTimer = null;
let lastCode = '';
let lastCodeAt = 0;
let busy = false;

const pingClass = computed(() => {
  if (pingMs.value == null) return 'unknown';
  if (pingMs.value < 150) return 'good';
  if (pingMs.value < 500) return 'mid';
  return 'bad';
});

function resultColor(r) { return (CHECK_RESULT[r] || CHECK_RESULT.error).color; }
function shortTime(v) { return fmtShortTime(v); }

async function onLogin(u) {
  user.value = u;
  unlockAudio();
  await loadEvents();
}

async function loadEvents() {
  const data = await api('/events/active/list');
  events.value = data.rows;
  if (events.value.length === 1) pickEvent(events.value[0]);
}

async function pickEvent(e) {
  event.value = e;
  await nextTick();
  startTimers();
  if (!manualMode.value) startCamera();
  loadRecent();
  loadStats();
}

function startTimers() {
  stopTimers();
  pingTimer = setInterval(doPing, 3000);
  statsTimer = setInterval(loadStats, 10000);
  recentTimer = setInterval(loadRecent, 6000);
  doPing();
}
function stopTimers() {
  clearInterval(pingTimer); clearInterval(statsTimer); clearInterval(recentTimer);
}

async function doPing() {
  const t0 = performance.now();
  try {
    await fetch('/api/v1/ping');
    pingMs.value = Math.round(performance.now() - t0);
  } catch {
    pingMs.value = null;
  }
}

async function loadStats() {
  if (!event.value) return;
  try {
    const data = await api(`/events/${event.value.id}/stats`);
    stats.value = { checked: data.counts[1], total: Object.values(data.counts).reduce((a, b) => a + b, 0) };
  } catch { /* 忽略 */ }
}

async function loadRecent() {
  if (!event.value) return;
  try {
    const data = await api(`/v1/check/recent?event_id=${event.value.id}&limit=6`);
    recent.value = data.rows;
  } catch { /* 忽略 */ }
}

async function startCamera() {
  cameraError.value = '';
  await nextTick();
  const el = document.getElementById('reader');
  if (!el) return;
  // 防御：上一个实例若仍在（快速连点切换），先释放再新建，避免重复绑定
  if (scanner) {
    try { await scanner.stop(); } catch { /* ignore */ }
    scanner = null;
  }
  let inst = null;
  try {
    inst = scanner = new Html5Qrcode('reader', { verbose: false });
    const startPromise = inst.start(
      { facingMode: 'environment' },
      { fps: 15, qrbox: (width, height) => {
        const size = Math.floor(Math.min(props.desktop ? 320 : 230, Math.min(width, height) * .8));
        return { width: size, height: size };
      }, aspectRatio: props.desktop ? 1.45 : 1 },
      onDecoded,
      () => {}
    );
    // 记录启动过程，stopCamera 会等它落定再停止，避免启动中途切换产生游离实例
    pendingStart = startPromise;
    startPromise.then(() => {}, () => {}).then(() => { if (pendingStart === startPromise) pendingStart = null; });
    // 部分环境 getUserMedia 会长时间挂起，超时后提示改用手动输入
    await Promise.race([
      startPromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('摄像头启动超时')), 8000)),
    ]);
  } catch (e) {
    cameraError.value = '摄像头不可用：' + (e && e.message ? e.message : e) + '，请改用手动输入（需 HTTPS 或 localhost 并授予相机权限）';
    try { await inst?.stop(); } catch { /* ignore */ }
    if (scanner === inst) scanner = null;
  }
}

async function stopCamera() {
  // 先捕获引用再 await，防止并发切换时误停/误清新创建的实例
  const starting = pendingStart;
  const inst = scanner;
  if (starting) {
    try { await starting; } catch { /* 启动失败也继续清理 */ }
    if (pendingStart === starting) pendingStart = null;
  }
  if (inst) {
    try { await inst.stop(); } catch { /* 已停止 */ }
    if (scanner === inst) scanner = null;
  }
}

async function onDecoded(text) {
  const now = Date.now();
  if (busy || (text === lastCode && now - lastCodeAt < 3000)) return;
  lastCode = text;
  lastCodeAt = now;
  await verify(text);
}

async function submitManual() {
  const v = manualInput.value.trim();
  if (!v || checking.value || (!props.desktop && busy)) return;
  manualInput.value = '';
  await verify(v);
}

// 进入手动模式停摄像头，返回扫码时新建实例启动——保证切回扫码永远不会停留在暂停态
async function toggleManual() {
  if (manualMode.value) {
    manualMode.value = false;
    await startCamera();
  } else {
    manualMode.value = true;
    await stopCamera();
  }
}

async function verify(ticketData) {
  if (checking.value || (!props.desktop && busy)) return;
  clearTimeout(resultTimer);
  busy = true;
  checking.value = true;
  if (scanner) { try { scanner.pause(true); } catch { /* ignore */ } }
  try {
    const data = await api('/v1/check', { method: 'POST', body: { ticket_data: ticketData, event_id: event.value.id } });
    showResult(data, ticketData);
  } catch (e) {
    showResult({ error: true, description: e.message, ticket_state: 4 }, ticketData);
  } finally {
    checking.value = false;
    loadRecent();
    loadStats();
  }
}

let resultSequence = 0;
function showResult(data, submittedTicket) {
  let r;
  if (data.error) {
    r = { error: true, color: '#64748b', icon: '❓', title: data.description || '无效票', ticket_state: 4 };
    playSound('error');
  } else {
    switch (data.ticket_state) {
      case 0:
        r = { color: '#22c55e', icon: '✅', title: '首次入场 · 检票成功', sound: 'success' };
        break;
      case 1:
        r = { color: '#f59e0b', icon: '⚠️', title: '重复入场', sound: 'warning' };
        break;
      case 2:
        r = { color: '#ef4444', icon: '⛔', title: '黑名单票 · 禁止入场', sound: 'error' };
        break;
      case 3:
        r = { color: '#3b82f6', icon: '🎫', title: '票未售出 · 请先售票', sound: 'error' };
        break;
      default:
        r = { color: '#64748b', icon: '❓', title: '未知状态', sound: 'error' };
    }
    Object.assign(r, data);
    playSound(r.sound);
  }
  result.value = { ...r, id: ++resultSequence, checkedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }), submittedTicket };
  clearTimeout(resultTimer);
  resultTimer = setTimeout(props.desktop ? resumeScanning : dismissResult, data.ticket_state === 0 ? 2200 : 3000);
}

function dismissResult() {
  if (checking.value) return;
  clearTimeout(resultTimer);
  result.value = null;
  resumeScanning();
}

function resumeScanning() {
  busy = false;
  if (scanner && !manualMode.value) { try { scanner.resume(); } catch { /* ignore */ } }
}

function onCommand(cmd) {
  if (cmd === 'logout') logout();
  else if (cmd === 'switch' && !checking.value) { dismissResult(); stopCamera(); stopTimers(); event.value = null; }
  else if (cmd === 'manual') toggleManual();
}

function logout() {
  if (checking.value) return;
  dismissResult();
  stopCamera();
  stopTimers();
  clearSession();
  user.value = null;
  event.value = null;
}

onMounted(async () => {
  if (user.value) {
    try {
      await loadEvents();
    } catch {
      clearSession();
      user.value = null;
    }
  }
});
onBeforeUnmount(() => { stopCamera(); stopTimers(); clearTimeout(resultTimer); });
</script>

<style scoped>
.check-app { min-height: 100vh; display: flex; flex-direction: column; }
.check-main { display: flex; flex-direction: column; min-height: 100vh; }
.verification-zone, .verification-body, .operations-rail, .camera-viewport { display: contents; }
.recent-empty { font-size: 13px; padding: 8px 0; }

.topbar {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 18px;
  border-bottom: 1px solid var(--nova-border);
  background: rgba(20, 24, 48, .6);
  backdrop-filter: blur(8px);
  position: sticky; top: 0; z-index: 10;
}
.topbar .name { color: var(--nova-text); font-size: 15px; }
.top-right { display: flex; align-items: center; gap: 12px; }
.ping { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--nova-text-2); }
.ping .dot { width: 8px; height: 8px; border-radius: 50%; background: #64748b; }
.ping.good .dot { background: var(--nova-green); box-shadow: 0 0 8px rgba(34,197,94,.7); }
.ping.mid .dot { background: var(--nova-amber); }
.ping.bad .dot { background: var(--nova-red); }
.stat-chip {
  font-size: 12.5px; padding: 5px 12px; border-radius: 999px;
  background: rgba(109, 90, 224, .16); color: #c4b5fd; font-weight: 600;
}
.user-chip { cursor: pointer; font-size: 13px; color: var(--nova-text-2); }

.stage { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 22px 16px; gap: 20px; }
.scanner-wrap { position: relative; width: min(380px, 92vw); text-align: center; }
.reader { width: 100%; border-radius: 18px; overflow: hidden; background: #000; min-height: 300px; }
.reader :deep(video) { border-radius: 18px; }
.scan-tip { font-size: 13px; margin: 14px 0 8px; }

.manual-wrap { width: min(440px, 92vw); }
.manual-wrap h3 { margin: 0 0 14px; font-size: 16px; }
.mono-input :deep(textarea) { font-family: 'Cascadia Code', Consolas, monospace; font-size: 13px; }

.recent { width: min(440px, 92vw); }
.recent-title { font-size: 12px; margin-bottom: 8px; letter-spacing: .08em; }
.recent-list { display: flex; flex-direction: column; gap: 6px; }
.recent-item {
  display: flex; align-items: center; gap: 8px;
  background: var(--nova-surface); border: 1px solid var(--nova-border);
  padding: 8px 12px; border-radius: 10px; font-size: 13px;
}
.recent-item .num { font-weight: 600; }
.recent-item .cn { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.recent-item .time { font-size: 11.5px; }

.result-overlay {
  position: fixed; inset: 0; z-index: 100;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, var(--rc) 22%, rgba(5, 7, 15, .88));
  backdrop-filter: blur(6px);
  cursor: pointer;
}
.result-panel {
  text-align: center; padding: 44px 36px; max-width: 92vw;
  background: var(--nova-surface);
  border: 2px solid var(--rc);
  border-radius: 24px;
  box-shadow: 0 0 80px color-mix(in srgb, var(--rc) 45%, transparent);
}
.result-icon { font-size: 56px; line-height: 1; }
.result-cn { font-size: clamp(24px, 6vw, 38px); font-weight: 800; margin-top: 18px; color: var(--rc); word-break: break-all; }
.result-title { font-size: 19px; font-weight: 700; margin-top: 10px; }
.result-meta { margin-top: 10px; font-size: 15px; color: var(--nova-text-2); }
.result-sub { margin-top: 6px; font-size: 13px; }
.result-hint { margin-top: 22px; font-size: 12px; }

.event-pick {
  flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 14px; padding: 24px;
}
.event-pick h2 { margin: 12px 0 8px; }
.event-btn {
  width: min(420px, 92vw); text-align: left;
  display: flex; flex-direction: column; gap: 4px;
  padding: 18px 20px; border-radius: 14px;
  background: var(--nova-surface); border: 1px solid var(--nova-border);
  color: var(--nova-text); cursor: pointer; font-family: inherit;
  transition: border-color .15s ease, transform .15s ease;
}
.event-btn:hover { border-color: var(--nova-primary); transform: translateY(-2px); }
.event-btn .t { font-size: 16px; font-weight: 700; }
.event-btn .d { font-size: 12.5px; }
.motion-off :deep(*), .motion-off :deep(*::before), .motion-off :deep(*::after) {
  animation: none !important;
  transition: none !important;
}
@media (max-width: 600px) {
  .topbar { flex-wrap: wrap; gap: 12px; }
  .topbar .nova-logo { min-width: 0; max-width: 100%; }
  .event-heading { min-width: 0; }
  .topbar .name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .top-right { width: 100%; justify-content: space-between; gap: 8px; }
  .reader { min-height: 260px; }
  .recent-item .num { max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .result-meta { overflow-wrap: anywhere; }
}
</style>