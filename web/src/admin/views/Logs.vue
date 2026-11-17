<template>
  <div>
    <div class="flex gap-12 mb-16">
      <el-select v-model="resultFilter" placeholder="全部结果" clearable style="width:160px" @change="reload">
        <el-option v-for="(v, k) in CHECK_RESULT" :key="k" :label="v.label" :value="k" />
      </el-select>
      <el-button @click="load">刷新</el-button>
    </div>
    <div class="nova-card">
      <el-table :data="rows" v-loading="loading">
        <el-table-column label="时间" width="160">
          <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.created_at) }}</span></template>
        </el-table-column>
        <el-table-column prop="ticket_number" label="票号" width="120">
          <template #default="{ row }"><span class="mono">{{ row.ticket_number || '—' }}</span></template>
        </el-table-column>
        <el-table-column label="结果" width="110">
          <template #default="{ row }">
            <el-tag size="small" :color="CHECK_RESULT[row.result]?.color" style="color:#fff;border:0">
              {{ CHECK_RESULT[row.result]?.label || row.result }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="coser_name" label="圈名" min-width="120">
          <template #default="{ row }">{{ row.coser_name || '—' }}</template>
        </el-table-column>
        <el-table-column label="来源" min-width="140">
          <template #default="{ row }">
            <span v-if="row.key_name" class="muted">🔑 {{ row.key_name }}</span>
            <span v-else-if="row.user_name" class="muted">👤 {{ row.user_name }}</span>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="扫描数据" min-width="180">
          <template #default="{ row }">
            <span class="mono muted" style="font-size:11.5px">{{ row.scanned_data.slice(0, 32) }}{{ row.scanned_data.length > 32 ? '…' : '' }}</span>
          </template>
        </el-table-column>
      </el-table>
      <div style="padding:14px 16px">
        <el-pagination layout="prev, pager, next, total" :total="total" :page-size="20" v-model:current-page="page" @current-change="load" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue';
import { api } from '../../shared/api';
import { store } from '../store';
import { CHECK_RESULT, fmtTime } from '../../shared/format';

const rows = ref([]);
const loading = ref(false);
const total = ref(0);
const page = ref(1);
const resultFilter = ref(null);

async function load() {
  if (!store.eventId) return;
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: String(page.value) });
    if (resultFilter.value) params.set('result', resultFilter.value);
    const data = await api(`/events/${store.eventId}/check-logs?${params}`);
    rows.value = data.rows;
    total.value = data.total;
  } finally {
    loading.value = false;
  }
}
function reload() { page.value = 1; load(); }

watch(() => store.eventId, reload);
onMounted(load);
</script>