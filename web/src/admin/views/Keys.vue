<template>
  <div>
    <div class="flex items-center justify-between mb-16">
      <p class="muted" style="margin:0;font-size:13.5px;max-width:640px">
        设备密钥用于开放 API（请求头 <span class="mono">X-API-Key</span>）。
        <b>检票</b>权限调用 <span class="mono">POST /api/v1/check</span>；
        <b>提单/查单</b>权限供外部系统（如自由行申报台）提交发券申请与查询结果，不能检票、不能直接建票。密钥仅在创建时显示一次。
      </p>
      <el-button type="primary" :icon="Plus" @click="openCreate">创建密钥</el-button>
    </div>

    <div class="nova-card">
      <el-table :data="rows" v-loading="loading">
        <el-table-column prop="name" label="名称" min-width="160">
          <template #default="{ row }"><b>{{ row.name }}</b></template>
        </el-table-column>
        <el-table-column prop="key_hint" label="密钥" width="150">
          <template #default="{ row }"><span class="mono muted">{{ row.key_hint }}</span></template>
        </el-table-column>
        <el-table-column label="权限范围" width="170">
          <template #default="{ row }">
            <el-tag v-for="s in String(row.scopes || 'check').split(',')" :key="s" size="small"
              :type="s === 'request' ? 'warning' : 'primary'" style="margin-right:4px">
              {{ s === 'request' ? '提单/查单' : '检票' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="绑定活动" min-width="150">
          <template #default="{ row }">{{ row.event_name || '自动（唯一进行中活动）' }}</template>
        </el-table-column>
        <el-table-column label="启用" width="90">
          <template #default="{ row }">
            <el-switch :model-value="!!row.enabled" @change="(v) => toggle(row, v)" />
          </template>
        </el-table-column>
        <el-table-column label="最近使用" width="160">
          <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.last_used_at) }}</span></template>
        </el-table-column>
        <el-table-column label="操作" width="90">
          <template #default="{ row }">
            <el-button size="small" link type="danger" @click="del(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="createVisible" title="创建设备密钥" width="440px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="名称" required>
          <el-input v-model="form.name" placeholder="如：东门闸机1号 / 自由行申报台" maxlength="64" />
        </el-form-item>
        <el-form-item label="权限范围" required>
          <el-select v-model="form.scopes" style="width:100%">
            <el-option label="检票（闸机 / 手持检票机）" value="check" />
            <el-option label="提单/查单（外部系统发券申请）" value="request" />
            <el-option label="检票 + 提单/查单" value="check,request" />
          </el-select>
        </el-form-item>
        <el-form-item label="绑定活动">
          <el-select v-model="form.event_id" clearable style="width:100%" placeholder="不绑定 = 自动使用唯一进行中活动">
            <el-option v-for="e in store.events" :key="e.id" :label="e.name" :value="e.id" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="create">创建</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="keyVisible" title="密钥已创建" width="480px" :close-on-click-modal="false">
      <el-alert type="warning" :closable="false" title="请立即复制保存，密钥只会显示这一次" class="mb-16" />
      <div class="key-box mono">{{ newKey }}</div>
      <el-button type="primary" class="mt-16" style="width:100%" @click="copyKey">复制密钥</el-button>
      <div class="muted mt-16" style="font-size:12.5px;line-height:1.8">
        调用示例：<br />
        <template v-if="String(newKeyScopes).includes('request')">
          <span class="mono">curl -X POST https://你的域名/api/v1/ticket-requests \<br />
          &nbsp;&nbsp;-H "X-API-Key: {{ newKey }}" \<br />
          &nbsp;&nbsp;-H "Content-Type: application/json" \<br />
          &nbsp;&nbsp;-d '{"client_request_id":"...","event_id":1,"items":[...]}'</span>
        </template>
        <template v-else>
          <span class="mono">curl -X POST https://你的域名/api/v1/check \<br />
          &nbsp;&nbsp;-H "X-API-Key: {{ newKey }}" \<br />
          &nbsp;&nbsp;-H "Content-Type: application/json" \<br />
          &nbsp;&nbsp;-d '{"ticket_data":"二维码内容"}'</span>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus } from '@element-plus/icons-vue';
import { api } from '../../shared/api';
import { store } from '../store';
import { fmtTime } from '../../shared/format';

const rows = ref([]);
const loading = ref(false);
const createVisible = ref(false);
const creating = ref(false);
const form = ref({ name: '', event_id: null, scopes: 'check' });
const keyVisible = ref(false);
const newKey = ref('');
const newKeyScopes = ref('check');

async function load() {
  loading.value = true;
  try {
    const data = await api('/keys');
    rows.value = data.rows;
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  form.value = { name: '', event_id: null, scopes: 'check' };
  createVisible.value = true;
}

async function create() {
  if (!form.value.name.trim()) { ElMessage.warning('请输入名称'); return; }
  creating.value = true;
  try {
    const data = await api('/keys', { method: 'POST', body: form.value });
    newKey.value = data.key;
    newKeyScopes.value = data.scopes || 'check';
    createVisible.value = false;
    keyVisible.value = true;
    load();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    creating.value = false;
  }
}

async function copyKey() {
  await navigator.clipboard.writeText(newKey.value);
  ElMessage.success('已复制');
}

async function toggle(row, v) {
  await api(`/keys/${row.id}`, { method: 'PATCH', body: { enabled: v } });
  load();
}

async function del(row) {
  await ElMessageBox.confirm(`删除密钥「${row.name}」？使用该密钥的设备将立即失效。`, '删除密钥', { type: 'warning' });
  await api(`/keys/${row.id}`, { method: 'DELETE' });
  ElMessage.success('已删除');
  load();
}

onMounted(load);
</script>

<style scoped>
.key-box {
  background: #191734; color: #a7f3d0;
  padding: 14px; border-radius: 10px;
  font-size: 13px; word-break: break-all;
}
</style>