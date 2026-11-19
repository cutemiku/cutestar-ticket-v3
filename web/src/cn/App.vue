<template>
  <div class="cn-page">
    <div class="bg-orb orb-1"></div>
    <div class="bg-orb orb-2"></div>

    <main class="cn-main">
      <header class="cn-hero fade-in">
        <div class="nova-logo">
          <span class="mark">✦</span>
          <span class="name">星萌票务<small>NOVA</small></span>
        </div>
        <h1>登记你的圈名</h1>
        <p>入场时，NPC会用你的圈名向你打招呼 ✨<br /></p>
      </header>

      <section class="cn-card nova-card pop-in">
        <el-select v-if="events.length > 1" v-model="eventId" placeholder="选择活动" size="large" style="width:100%;margin-bottom:14px">
          <el-option v-for="e in events" :key="e.id" :label="e.name" :value="e.id" />
        </el-select>
        <div v-else-if="events.length === 1" class="event-chip">🎪 {{ events[0].name }}</div>

        <div class="mode-switch" role="tablist">
          <button :class="{ on: mode === 'data' }" role="tab" :aria-selected="mode === 'data'" @click="mode = 'data'">
            二维码数据
          </button>
          <button :class="{ on: mode === 'number' }" role="tab" :aria-selected="mode === 'number'" @click="mode = 'number'">
            票号
          </button>
        </div>

        <el-input v-if="mode === 'data'" v-model="ticketData" type="textarea" :rows="3"
          placeholder="用微信/相机扫描门票二维码，复制其中的内容粘贴到这里" size="large" class="mono-input" />
        <el-input v-else v-model="ticketNumber" placeholder="票面上的票号，如 XC0001" size="large" clearable
          @keyup.enter="submit" />
        <p v-if="mode === 'number'" class="number-tip">票号仅用于查询当前圈名；登记 / 更新圈名请切换到「二维码数据」</p>

        <el-input v-model="coserName" placeholder="你的圈名（留空则查询当前登记）" size="large" maxlength="24" show-word-limit
          class="mt-12" clearable @keyup.enter="submit" />

        <div v-if="siteKey" ref="cfEl" class="cf-box"></div>

        <el-button type="primary" size="large" class="submit-btn" :loading="loading" @click="submit">
          {{ coserName.trim() ? '登记 / 更新圈名' : '查询当前圈名' }}
        </el-button>

        <transition name="el-fade-in">
          <div v-if="result" class="result" :class="result.ok ? 'ok' : 'err'">
            <template v-if="result.ok">
              <div class="big-cn">{{ result.coser_name }}</div>
              <div class="meta">
                {{ result.queried ? '当前圈名' : '登记成功' }} · 票号 {{ result.ticket_number }}
                <template v-if="result.event_name"> · {{ result.event_name }}</template>
              </div>
              <div class="hint">入场时，NPC会这样称呼你，期待与你相见！</div>
            </template>
            <template v-else>
              <div class="err-msg">{{ result.message }}</div>
            </template>
          </div>
        </transition>
      </section>

      <section class="cn-faq muted">
        <h3>常见问题</h3>
        <p><b>二维码数据在哪里？</b>打开微信扫一扫门票上的二维码，复制识别出的文本即可（一串字母数字符号）。</p>
        <p><b>登记后多久生效？</b>立即生效，入场检票时自动显示。</p>
        <p><b>可以不登记吗？</b>当然可以，未登记的游客会被称呼为「{{ defaultName }}」。</p>
      </section>

      <footer class="cn-foot muted">星萌票务 Nova · 圈名自助登记</footer>
    </main>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { api } from '../shared/api';
import { loadTurnstile, renderTurnstile, removeTurnstile } from '../shared/turnstile';

const events = ref([]);
const eventId = ref(null);
const mode = ref('data');
const ticketData = ref('');
const ticketNumber = ref('');
const coserName = ref('');
const loading = ref(false);
const result = ref(null);
const defaultName = ref('星际旅人');

// Cloudflare Turnstile：登记/更新圈名需先通过人机验证（服务端配置后启用）
const siteKey = ref('');
const cfToken = ref('');
const cfEl = ref(null);
let widgetId = null;

function mountWidget() {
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
    const data = await api('/public/events');
    events.value = data.rows || [];
    if (events.value.length === 1) eventId.value = events.value[0].id;
  } catch { /* 无活动时仍可展示页面 */ }
  try {
    const cfg = await api('/public/config');
    siteKey.value = cfg.turnstile_site_key || '';
    if (siteKey.value) mountWidget();
  } catch { /* 拿不到配置则不启用验证码 */ }
});
onBeforeUnmount(() => removeTurnstile(widgetId));

async function submit() {
  const body = { coser_name: coserName.value, cfToken: cfToken.value };
  if (eventId.value) body.event_id = eventId.value;
  if (mode.value === 'data') {
    if (!ticketData.value.trim()) { result.value = { ok: false, message: '请粘贴门票二维码数据' }; return; }
    body.ticket_data = ticketData.value.trim();
  } else {
    if (!ticketNumber.value.trim()) { result.value = { ok: false, message: '请输入票号' }; return; }
    body.ticket_number = ticketNumber.value.trim();
  }
  if (coserName.value.trim() && siteKey.value && !cfToken.value) {
    result.value = { ok: false, message: '请先完成人机验证' };
    return;
  }
  loading.value = true;
  result.value = null;
  try {
    const data = await api('/public/cn', { method: 'POST', body });
    result.value = { ok: true, queried: !coserName.value.trim(), ...data };
  } catch (e) {
    result.value = { ok: false, message: e.message };
  } finally {
    loading.value = false;
    if (coserName.value.trim()) resetWidget();
  }
}
</script>

<style scoped>
.cn-page {
  min-height: 100vh;
  position: relative;
  overflow-x: hidden;
  background: linear-gradient(160deg, #f6f4ff 0%, #fdf2fb 55%, #eef4ff 100%);
}
.bg-orb { position: fixed; border-radius: 50%; filter: blur(70px); opacity: .5; pointer-events: none; }
.orb-1 { width: 380px; height: 380px; background: #c4b5fd; top: -120px; left: -100px; }
.orb-2 { width: 320px; height: 320px; background: #f5d0fe; bottom: -100px; right: -80px; }
.cn-main { position: relative; max-width: 560px; margin: 0 auto; padding: 40px 18px 28px; }
.cn-hero { text-align: center; margin-bottom: 26px; }
.cn-hero .nova-logo { justify-content: center; }
.cn-hero h1 { font-size: 30px; margin: 20px 0 8px; }
.cn-hero p { color: var(--nova-text-2); font-size: 14px; line-height: 1.7; margin: 0; }
.cn-card { padding: 26px 22px; }
.event-chip {
  display: inline-block; padding: 6px 14px; border-radius: 999px;
  background: var(--el-color-primary-light-9); color: var(--nova-primary-strong);
  font-size: 13px; font-weight: 600; margin-bottom: 14px;
}
.mode-switch {
  display: flex; gap: 6px; padding: 4px;
  background: #f1f0fa; border-radius: 12px; margin-bottom: 14px;
}
.mode-switch button {
  flex: 1; border: 0; background: transparent; padding: 9px 0;
  border-radius: 9px; font-size: 14px; color: var(--nova-text-2);
  cursor: pointer; font-family: inherit; transition: all .15s ease;
}
.mode-switch button.on { background: #fff; color: var(--nova-primary-strong); font-weight: 700; box-shadow: 0 1px 4px rgba(30,34,51,.1); }
.mt-12 { margin-top: 12px; }
.cf-box { margin-top: 12px; min-height: 68px; }
.number-tip { margin: 8px 2px 0; font-size: 12px; color: var(--nova-text-2); }
.submit-btn { width: 100%; margin-top: 18px; font-weight: 700; letter-spacing: .05em; }
.result { margin-top: 18px; border-radius: 12px; padding: 18px; text-align: center; }
.result.ok { background: linear-gradient(135deg, #f0fdf4, #ecfdf5); border: 1px solid #bbf7d0; }
.result.err { background: #fef2f2; border: 1px solid #fecaca; }
.big-cn { font-size: 26px; font-weight: 800; color: #15803d; word-break: break-all; }
.result .meta { font-size: 13px; color: #4b5563; margin-top: 6px; }
.result .hint { font-size: 12.5px; color: #6b7280; margin-top: 8px; }
.err-msg { color: #b91c1c; font-size: 14px; }
.cn-faq { margin-top: 26px; font-size: 13px; line-height: 1.8; }
.cn-faq h3 { font-size: 14px; color: var(--nova-text); margin: 0 0 6px; }
.cn-faq p { margin: 4px 0; }
.cn-faq b { color: var(--nova-text); }
.cn-foot { text-align: center; font-size: 12px; margin-top: 30px; }
</style>