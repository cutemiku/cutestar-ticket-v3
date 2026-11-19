<template>
  <div class="desktop-workspace" :class="{ 'motion-off': motionMode === 'off' }">
    <header class="pc-header">
      <div class="brand">
        <span class="wordmark">NOVA</span>
        <div class="event-heading">
          <h1 :title="event.name">{{ event.name || '当前活动' }}</h1>
          <p>检票工作台 / 当前活动</p>
        </div>
      </div>
      <nav class="header-actions" aria-label="工作台设置">
        <span class="connection" :class="{ delayed: pingMs == null || pingMs >= 500 }">
          <i aria-hidden="true"></i>{{ pingMs == null ? '连接检测中' : `${pingMs} ms` }}
        </span>
        <span class="operator" :title="user.display_name || user.username">{{ user.display_name || user.username || '检票员' }}</span>
        <label class="motion-control">动效
          <select :value="motionMode" @change="emit('update:motionMode', $event.target.value)">
            <option value="standard">标准</option>
            <option value="off">关闭</option>
          </select>
        </label>
        <button type="button" :disabled="checking" @click="emit('command', 'switch')">切换活动</button>
        <button type="button" :disabled="checking" @click="emit('command', 'logout')">退出</button>
        <a href="/check/mobile">手机入口</a>
      </nav>
    </header>

    <main class="workspace">
      <section class="capture" aria-labelledby="pc-capture-title">
        <div class="pane-heading">
          <h2 id="pc-capture-title"><span class="index">01</span>门票采集</h2>
          <span class="tag">{{ checking ? '正在核验' : '准备采集' }}</span>
        </div>
        <div class="mode-tabs" aria-label="采集方式">
          <button type="button" :aria-pressed="!manualMode" :disabled="checking" @click="manualMode && emit('toggleManual')">相机扫码</button>
          <button type="button" :aria-pressed="manualMode" :disabled="checking" @click="!manualMode && emit('toggleManual')">手动输入</button>
        </div>
        <div v-show="!manualMode" id="reader" class="camera" aria-label="门票二维码相机画面"></div>
        <div v-if="manualMode" class="manual-panel">
          <span class="eyebrow">MANUAL CHECK</span>
          <strong>手动核验</strong>
          <p>在下方输入票号，或粘贴完整二维码内容，按回车核验。</p>
        </div>
        <p class="capture-help" :class="{ 'camera-error': cameraError && !manualMode }" role="status">
          {{ manualMode ? '请仔细核对票号，以右侧核验结果为准。' : cameraError || '将门票二维码对准相机，识别后自动核验。' }}
        </p>
        <form class="entry" @submit.prevent="!checking && emit('submitManual')">
          <label for="pc-ticket-input">票号 / 二维码原文</label>
          <div class="input-row">
            <input id="pc-ticket-input" ref="ticketInput" :value="manualInput" :disabled="checking" name="ticket"
              autocomplete="off" spellcheck="false" placeholder="输入票号或粘贴二维码内容" aria-describedby="pc-input-help"
              @input="emit('update:manualInput', $event.target.value)">
            <button type="submit" class="primary" :disabled="checking || !manualInput.trim()">{{ checking ? '核验中' : '核验' }}</button>
          </div>
          <p id="pc-input-help" class="input-help">相机模式下也可直接输入 · Enter 核验</p>
        </form>
      </section>

      <section class="inspection" aria-labelledby="pc-inspection-title" :aria-busy="checking">
        <div class="pane-heading">
          <h2 id="pc-inspection-title"><span class="index">02</span>本次核验</h2>
          <span class="tag">以核验结果为准放行</span>
        </div>
        <div class="result-region" :class="feedback.tone" role="status" aria-live="polite" aria-atomic="true">
          <div class="result-banner">
            <div :key="checking ? 'checking' : result ? result.id : 'idle'" class="result-copy">
              <p class="result-label">{{ feedback.label }}</p>
              <h3 class="result-title">{{ feedback.title }}</h3>
              <p class="result-hint">{{ feedback.hint }}</p>
              <p v-if="!checking && result && result.title" class="result-detail">{{ result.title }}</p>
            </div>
          </div>
          <div v-if="!checking && result" :key="result.id" class="ticket-sheet result-copy">
            <div class="ticket-person">
              <p class="eyebrow">{{ feedback.tone === 'good' ? '欢迎入场' : '本次票面' }}</p>
              <h3 class="person-name">{{ result.coser_name || '未登记圈名' }}</h3>
            </div>
            <dl class="ticket-fields">
              <div><dt>票号</dt><dd class="mono">{{ result.ticket_number || result.submittedTicket || '—' }}</dd></div>
              <div><dt>核验时间</dt><dd class="mono">{{ result.checkedAt || '—' }}</dd></div>
              <div><dt>票种</dt><dd>{{ result.name || '—' }}</dd></div>
              <div><dt>所属活动</dt><dd>{{ event.name || '—' }}</dd></div>
              <div><dt>入场时间</dt><dd class="mono">{{ result.entry_time || '—' }}</dd></div>
            </dl>
          </div>
          <div v-else class="empty-ticket">
            <span class="eyebrow">TICKET INSPECTION</span>
            <p>{{ checking ? '正在查询门票状态' : '准备好，迎接下一位' }}</p>
            <span>{{ checking ? '请稍候，核验完成后显示本次票面。' : '扫描二维码或输入票号，票面信息将在此显示。' }}</span>
          </div>
        </div>
        <div class="next-area">
          <p>结果保留至下一次核验，请按判定提示放行。</p>
          <button type="button" :disabled="checking" aria-keyshortcuts="Alt+N" @click="dismiss">
            下一张<span class="key">Alt + N</span>
          </button>
        </div>
      </section>
    </main>

    <section class="log" aria-labelledby="pc-log-title">
      <div class="log-heading">
        <div class="pane-heading"><h2 id="pc-log-title"><span class="index">03</span>最近检票</h2><span class="tag">最近 6 条</span></div>
        <div class="stats" aria-label="本场检票概况">
          <span>已检 <strong>{{ stats.checked ?? 0 }}</strong></span>
          <span>总数 <strong>{{ stats.total ?? 0 }}</strong></span>
        </div>
      </div>
      <div class="table-wrap" tabindex="0" role="region" aria-label="最近六条检票记录，可滚动">
        <table>
          <thead><tr><th scope="col">票号</th><th scope="col">圈名</th><th scope="col">核验结果</th><th scope="col">时间</th></tr></thead>
          <tbody>
            <tr v-for="record in recent.slice(0, 6)" :key="record.id">
              <td class="mono">{{ record.ticket_number || '无效票' }}</td>
              <td>{{ record.coser_name || '—' }}</td>
              <td :class="recordTone(record.result)">{{ (CHECK_RESULT[record.result] || CHECK_RESULT.error).label }}</td>
              <td class="mono">{{ fmtShortTime(record.created_at) }}</td>
            </tr>
            <tr v-if="!recent.length"><td colspan="4" class="no-records">暂无检票记录，完成核验后将在此显示。</td></tr>
          </tbody>
        </table>
      </div>
    </section>
    <footer class="pc-footer"><span>星萌票务 NOVA / 检票终端</span><span>请核对当前活动与票面信息</span></footer>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, ref } from 'vue';
import { CHECK_RESULT, fmtShortTime } from '../shared/format';

const props = defineProps({
  user: { type: Object, default: () => ({}) },
  event: { type: Object, default: () => ({}) },
  manualMode: Boolean,
  manualInput: { type: String, default: '' },
  checking: Boolean,
  cameraError: { type: String, default: '' },
  result: { type: Object, default: null },
  recent: { type: Array, default: () => [] },
  stats: { type: Object, default: () => ({}) },
  pingMs: { type: Number, default: null },
  motionMode: { type: String, default: 'standard' },
});
const emit = defineEmits(['command', 'toggleManual', 'submitManual', 'update:manualInput', 'update:motionMode', 'dismiss']);
const ticketInput = ref(null);
const feedback = computed(() => {
  if (props.checking) return { tone: 'neutral', label: '正在核验', title: '核验中', hint: '请等待本次核验结果，暂勿放行。' };
  if (!props.result) return { tone: 'neutral', label: '等待下一张门票', title: '等待门票', hint: '扫描门票二维码，或在左侧输入票号。' };
  const result = props.result;
  if (result.error) return { tone: 'bad', label: '核验未通过 · 暂勿放行', title: '核验异常', hint: '未获得有效核验结果，请核对票据或联系现场负责人。' };
  switch (result.ticket_state) {
    case 0: return { tone: 'good', label: '首次入场 · 检票成功', title: '允许入场', hint: result.coser_name ? `欢迎，${result.coser_name}！` : '票据核验通过，欢迎入场。' };
    case 1: return { tone: 'warn', label: '重复入场 · 请核对', title: '此票已检过', hint: '该票已有入场记录，请核对入场时间，勿直接放行。' };
    case 2: return { tone: 'bad', label: '黑名单门票', title: '禁止入场', hint: '该票已列入黑名单，请联系现场负责人处理。' };
    case 3: return { tone: 'bad', label: '未售出门票 · 禁止入场', title: '请先售票', hint: '该票尚未售出，不能作为入场凭证。' };
    default: return { tone: 'bad', label: '核验未通过 · 禁止入场', title: '无效票', hint: '未找到有效门票，请核对票号与所属活动。' };
  }
});
function recordTone(value) {
  return value === 'ok' ? 'good' : value === 'repeated' ? 'warn' : 'bad';
}
async function dismiss() {
  if (props.checking) return;
  emit('dismiss');
  if (props.manualMode) {
    await nextTick();
    ticketInput.value?.focus();
  }
}
function onShortcut(event) {
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'n') {
    event.preventDefault();
    if (!event.repeat) dismiss();
  }
}
onMounted(() => window.addEventListener('keydown', onShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut));
</script>

<style scoped>
.desktop-workspace {
  --bg: #0c1016;
  --panel: #131923;
  --raised: #1b2330;
  --ink: #eef2f8;
  --muted: #a0acbd;
  --rule: #2b3544;
  --accent: #b5a0ff;
  --good: #77dfb2;
  --warn: #f1c778;
  --bad: #ff9caa;
  min-height: 100dvh;
  width: 100%;
  display: grid;
  grid-template-rows: auto 1fr auto auto;
  background: var(--bg);
  color: var(--ink);
  font: 15px/1.5 'Segoe UI', 'Microsoft YaHei', sans-serif;
  color-scheme: dark;
}
.desktop-workspace, .desktop-workspace :deep(*) { box-sizing: border-box; }
h1, h2, h3, p, dl, dd { margin: 0; }
button, input, select { font: inherit; color: var(--ink); border: 1px solid var(--rule); border-radius: 5px; background: var(--panel); }
button, select { cursor: pointer; }
button { padding: 9px 14px; transition: background .18s, color .18s, border-color .18s; }
button:hover:not(:disabled), select:hover { background: var(--raised); border-color: var(--muted); }
button:disabled, input:disabled { opacity: .5; cursor: not-allowed; }
button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible, .table-wrap:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
a { color: var(--muted); text-underline-offset: 4px; }
.pc-header { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 18px 28px; border-bottom: 1px solid var(--rule); background: var(--panel); flex-wrap: wrap; }
.brand { display: flex; align-items: center; gap: 20px; min-width: 0; flex: 1 1 260px; }
.wordmark { color: #d5c8ff; font: 600 28px/1.2 Consolas, monospace; letter-spacing: -2px; padding-right: 22px; border-right: 1px solid var(--rule); }
.event-heading { min-width: 0; }
.event-heading h1 { font-size: 18px; font-weight: 600; overflow-wrap: anywhere; }
.event-heading p { font-size: 12px; letter-spacing: .08em; color: var(--muted); margin-top: 4px; }
.header-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 13px; }
.connection { color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.connection i { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--good); margin-right: 7px; }
.connection.delayed i { background: var(--warn); }
.operator { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.motion-control { display: flex; align-items: center; gap: 6px; color: var(--muted); }
select { padding: 8px; }
.workspace { display: grid; grid-template-columns: minmax(0, 34fr) minmax(0, 66fr); }
.capture { min-width: 0; padding: 28px; background: var(--panel); border-right: 1px solid var(--rule); }
.pane-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 22px; }
h2 { font-size: 15px; font-weight: 600; }
.index { color: var(--muted); font: 12px Consolas, monospace; margin-right: 10px; }
.tag { font-size: 12px; color: var(--muted); border: 1px solid var(--rule); padding: 3px 7px; white-space: nowrap; }
.mode-tabs { display: flex; gap: 24px; border-bottom: 1px solid var(--rule); margin-bottom: 20px; }
.mode-tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; padding: 0 0 12px; color: var(--muted); }
.mode-tabs button[aria-pressed='true'] { border-bottom-color: var(--accent); color: var(--ink); }
.camera, .manual-panel { width: 100%; aspect-ratio: 1.45; min-height: 240px; background: #090d12; border: 1px solid var(--rule); border-radius: 5px; overflow: hidden; }
.camera :deep(video), .camera :deep(canvas) { width: 100% !important; max-width: 100%; height: 100% !important; object-fit: cover; }
.camera :deep(#reader__scan_region) { width: 100%; min-height: 240px; height: 100%; }
.manual-panel { display: flex; flex-direction: column; justify-content: center; padding: 28px; gap: 12px; }
.manual-panel strong { font-size: 24px; }
.manual-panel p { color: var(--muted); max-width: 30em; }
.capture-help { color: var(--muted); font-size: 14px; margin: 14px 0 24px; overflow-wrap: anywhere; }
.camera-error { color: var(--warn); }
.entry label { display: block; color: var(--muted); margin-bottom: 9px; font-size: 14px; }
.input-row { display: flex; gap: 8px; }
.input-row input { width: 100%; min-width: 0; padding: 12px; background: var(--bg); }
input::placeholder { color: var(--muted); }
.primary { background: var(--accent); color: var(--bg); border-color: var(--accent); font-weight: 600; white-space: nowrap; }
.primary:hover:not(:disabled) { background: #d5c8ff; border-color: #d5c8ff; }
.input-help { color: var(--muted); font-size: 12px; margin-top: 10px; }
.inspection { min-width: 0; padding: 28px 32px; display: flex; flex-direction: column; }
.result-region { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 28px; flex: 1; min-height: 340px; --state: var(--muted); --state-bg: #171e29; }
.result-region.good { --state: var(--good); --state-bg: #122c25; }
.result-region.warn { --state: var(--warn); --state-bg: #30291b; }
.result-region.bad { --state: var(--bad); --state-bg: #321f28; }
.result-banner { background: var(--state-bg); color: var(--state); border-left: 3px solid var(--state); padding: 28px; display: flex; align-items: center; min-width: 0; transition: background-color .18s, color .18s, border-color .18s; }
.result-copy { min-width: 0; animation: result-arrive .28s ease-out both; }
.result-label { font-size: 14px; }
.result-title { font-size: clamp(40px, 3vw, 50px); font-weight: 600; line-height: 1.2; letter-spacing: -.04em; margin: 18px 0 16px; overflow-wrap: anywhere; }
.result-hint { font-size: 15px; color: var(--ink); overflow-wrap: anywhere; }
.result-detail { margin-top: 16px; font-size: 14px; overflow-wrap: anywhere; }
.ticket-sheet { padding: 8px 0; align-self: center; }
.eyebrow { color: var(--muted); font-size: 14px; letter-spacing: .04em; }
.person-name { font-size: 32px; line-height: 1.3; font-weight: 600; margin-top: 8px; overflow-wrap: anywhere; }
.ticket-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 22px 18px; margin-top: 28px; }
.ticket-fields dt { color: var(--muted); font-size: 14px; margin-bottom: 6px; }
.ticket-fields dd { font-size: 20px; line-height: 1.4; overflow-wrap: anywhere; }
.mono { font-family: Consolas, 'Microsoft YaHei', monospace; font-variant-numeric: tabular-nums; }
.empty-ticket { align-self: center; padding: 20px 0; min-width: 0; }
.empty-ticket p { font-size: 24px; margin: 12px 0; }
.empty-ticket > span:last-child { color: var(--muted); font-size: 15px; }
.next-area { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-top: 28px; padding-top: 20px; border-top: 1px solid var(--rule); }
.next-area p { color: var(--muted); font-size: 13px; }
.next-area button { white-space: nowrap; }
.key { font: 12px Consolas, monospace; margin-left: 14px; color: var(--muted); }
.log { min-width: 0; border-top: 1px solid var(--rule); background: var(--panel); padding: 16px 28px 10px; }
.log-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 8px; flex-wrap: wrap; }
.log .pane-heading { margin: 0; }
.stats { display: flex; gap: 28px; color: var(--muted); font-size: 14px; }
.stats strong { color: var(--ink); font: 22px Consolas, monospace; margin-left: 9px; }
.table-wrap { max-height: 160px; overflow: auto; }
table { width: 100%; border-collapse: collapse; text-align: left; font-size: 14px; }
th { position: sticky; top: 0; background: var(--panel); font-weight: 400; color: var(--muted); font-size: 13px; }
th, td { padding: 10px 12px; border-bottom: 1px solid var(--rule); overflow-wrap: anywhere; }
th:first-child, td:first-child { padding-left: 0; }
th:last-child, td:last-child { text-align: right; padding-right: 0; white-space: nowrap; }
td.good { color: var(--good); }
td.warn { color: var(--warn); }
td.bad { color: var(--bad); }
td.no-records { color: var(--muted); text-align: center; padding: 22px 12px; white-space: normal; }
.pc-footer { padding: 10px 28px; display: flex; justify-content: space-between; gap: 16px; border-top: 1px solid var(--rule); color: var(--muted); font-size: 12px; background: var(--panel); flex-wrap: wrap; }
@keyframes result-arrive { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
.motion-off, .motion-off::before, .motion-off::after,
.motion-off :deep(*), .motion-off :deep(*::before), .motion-off :deep(*::after) { animation: none !important; transition: none !important; }
@media (max-width: 1200px) {
  .pc-header { padding: 16px 22px; }
  .capture { padding: 24px 20px; }
  .inspection { padding: 24px; }
  .result-region { gap: 20px; }
  .result-banner { padding: 22px 18px; }
  .ticket-fields { grid-template-columns: minmax(0, 1fr); gap: 14px; margin-top: 20px; }
  .header-actions { gap: 10px; }
}
@media (max-width: 800px) {
  .workspace { grid-template-columns: minmax(0, 1fr); }
  .capture { border-right: 0; border-bottom: 1px solid var(--rule); }
  .header-actions { width: 100%; }
  .result-region { min-height: 320px; }
  .ticket-fields { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .camera, .manual-panel { aspect-ratio: 1.45; }
}
@media (max-width: 520px) {
  .result-region { grid-template-columns: minmax(0, 1fr); }
  .result-banner { min-height: 240px; }
  .pane-heading { flex-wrap: wrap; }
  .next-area { align-items: flex-start; flex-direction: column; }
  .inspection, .capture { padding: 22px 18px; }
  .log { padding-inline: 18px; }
  .table-wrap table { min-width: 440px; }
}
@media (prefers-reduced-motion: reduce) {
  .desktop-workspace, .desktop-workspace::before, .desktop-workspace::after,
  .desktop-workspace :deep(*), .desktop-workspace :deep(*::before), .desktop-workspace :deep(*::after) { animation: none !important; transition: none !important; }
}
</style>
