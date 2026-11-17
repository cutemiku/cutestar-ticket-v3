<template>
  <div class="settings">
    <div class="nova-card pane">
      <h3>修改密码</h3>
      <el-form label-width="90px" style="max-width:420px">
        <el-form-item label="原密码">
          <el-input v-model="pwd.old_password" type="password" show-password />
        </el-form-item>
        <el-form-item label="新密码">
          <el-input v-model="pwd.new_password" type="password" show-password placeholder="至少6位" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="saving" @click="changePwd">修改密码</el-button>
        </el-form-item>
      </el-form>
    </div>

    <div class="nova-card pane mt-16">
      <h3>开放检票 API</h3>
      <p class="muted desc">供原生检票应用 / 闸机接入，响应格式与旧版 2026-v1 兼容。</p>
      <div class="api-doc mono">
        <div><b>POST /api/v1/check</b>（别名 /search.php）</div>
        <div class="muted">Header: X-API-Key: tk_…（设备密钥）或 Authorization: Bearer …</div>
        <div class="muted">Body: {"ticket_data": "二维码内容", "event_id": 可选}</div>
        <div class="muted">响应: error / ticket_number / name / ticket_state(0首次 1重复 2黑名单 3未售) / coser_name / repeated …</div>
        <div class="mt-8"><b>GET /api/v1/ping</b> <span class="muted">延迟检测</span></div>
        <div><b>GET /api/v1/events/active</b> <span class="muted">进行中活动列表</span></div>
        <div class="mt-8"><b>POST /api/public/cn</b> <span class="muted">公开圈名登记（无需认证）</span></div>
        <div><b>GET /api/v1/points/*</b> <span class="muted">积分打卡扩展接口（预留，501）</span></div>
      </div>
    </div>

    <div class="nova-card pane mt-16">
      <h3>关于</h3>
      <p class="muted desc">
        星萌票务 Nova v3.0 · Node.js + MySQL · 重构自星萌检票姬 WEB 2.0。<br />
        已印刷的旧版门票二维码通过「旧票导入」以文本匹配方式兼容；活动结束后门票自动归档，历史可翻阅，无需手动清理。
      </p>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../shared/api';

const pwd = ref({ old_password: '', new_password: '' });
const saving = ref(false);

async function changePwd() {
  saving.value = true;
  try {
    await api('/auth/change-password', { method: 'POST', body: pwd.value });
    ElMessage.success('密码已修改');
    pwd.value = { old_password: '', new_password: '' };
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.settings { max-width: 760px; }
.pane { padding: 24px; }
.pane h3 { margin: 0 0 14px; font-size: 15px; }
.desc { font-size: 13.5px; line-height: 1.8; }
.api-doc { font-size: 12.5px; line-height: 2; background: #fafaff; border: 1px solid var(--nova-border); border-radius: 10px; padding: 14px 16px; }
</style>