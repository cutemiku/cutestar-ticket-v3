<template>
  <div>
    <el-tabs v-model="tab">
      <el-tab-pane label="已登记圈名" name="list">
        <div class="flex gap-12 mb-16">
          <el-input v-model="q" placeholder="搜索圈名 / 票号" clearable style="width:260px" @keyup.enter="load" @clear="load" />
          <el-button @click="load">搜索</el-button>
        </div>
        <div class="nova-card">
          <el-table :data="rows" v-loading="loading">
            <el-table-column prop="ticket_number" label="票号" width="120">
              <template #default="{ row }"><b class="mono">{{ row.ticket_number }}</b></template>
            </el-table-column>
            <el-table-column prop="type_name" label="票种" width="140" />
            <el-table-column prop="coser_name" label="圈名" min-width="160">
              <template #default="{ row }"><b>{{ row.coser_name }}</b></template>
            </el-table-column>
            <el-table-column label="票状态" width="110">
              <template #default="{ row }">
                <el-tag size="small" :type="STATE[row.state]?.type">{{ STATE[row.state]?.label }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="更新时间" width="160">
              <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.updated_at) }}</span></template>
            </el-table-column>
            <el-table-column label="操作" width="150">
              <template #default="{ row }">
                <el-button size="small" link type="primary" @click="edit(row)">修改</el-button>
                <el-button size="small" link type="danger" @click="clear(row)">清除</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div style="padding:14px 16px">
            <el-pagination layout="prev, pager, next" :total="total" :page-size="20" v-model:current-page="page" @current-change="load" />
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="登记记录" name="logs">
        <div class="nova-card">
          <el-table :data="logs" v-loading="logsLoading">
            <el-table-column label="时间" width="160">
              <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.created_at) }}</span></template>
            </el-table-column>
            <el-table-column prop="ticket_number" label="票号" width="120">
              <template #default="{ row }"><span class="mono">{{ row.ticket_number }}</span></template>
            </el-table-column>
            <el-table-column prop="old_name" label="原圈名" min-width="130">
              <template #default="{ row }">{{ row.old_name || '—' }}</template>
            </el-table-column>
            <el-table-column prop="new_name" label="新圈名" min-width="130" />
            <el-table-column prop="ip" label="来源 IP" width="140">
              <template #default="{ row }"><span class="muted mono" style="font-size:12px">{{ row.ip }}</span></template>
            </el-table-column>
          </el-table>
          <div style="padding:14px 16px">
            <el-pagination layout="prev, pager, next" :total="logsTotal" :page-size="20" v-model:current-page="logsPage" @current-change="loadLogs" />
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../../shared/api';
import { store } from '../store';
import { STATE, fmtTime } from '../../shared/format';

const tab = ref('list');
const rows = ref([]);
const loading = ref(false);
const total = ref(0);
const page = ref(1);
const q = ref('');
const logs = ref([]);
const logsLoading = ref(false);
const logsTotal = ref(0);
const logsPage = ref(1);

async function load() {
  if (!store.eventId) return;
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: String(page.value) });
    if (q.value) params.set('q', q.value);
    const data = await api(`/events/${store.eventId}/cosers?${params}`);
    rows.value = data.rows;
    total.value = data.total;
  } finally {
    loading.value = false;
  }
}

async function loadLogs() {
  logsLoading.value = true;
  try {
    const data = await api(`/cn-logs?event_id=${store.eventId}&page=${logsPage.value}`);
    logs.value = data.rows;
    logsTotal.value = data.total;
  } finally {
    logsLoading.value = false;
  }
}

async function edit(row) {
  const { value } = await ElMessageBox.prompt('修改圈名', `票 ${row.ticket_number}`, { inputValue: row.coser_name });
  await api(`/tickets/${row.id}`, { method: 'PATCH', body: { action: 'cn', value } });
  ElMessage.success('已修改');
  load();
}

async function clear(row) {
  await ElMessageBox.confirm(`清除票 ${row.ticket_number} 的圈名？入场将恢复默认称呼。`, '清除圈名', { type: 'warning' });
  await api(`/tickets/${row.id}`, { method: 'PATCH', body: { action: 'cn', value: '' } });
  ElMessage.success('已清除');
  load();
}

watch(() => store.eventId, () => { page.value = 1; load(); loadLogs(); });
watch(tab, (v) => { if (v === 'logs') loadLogs(); });
onMounted(() => { load(); loadLogs(); });
</script>