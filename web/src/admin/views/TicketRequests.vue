<template>
  <div>
    <div class="flex items-center justify-between mb-16">
      <p class="muted" style="margin:0;font-size:13.5px;max-width:680px">
        外部系统（自由行申报台）提交的发券申请单。核对明细后审批通过才会真正建票；未勾选的明细保持待审，可分多轮审批。
        同一人同一天只会出一张票（重复申请自动识别为已发券）。
      </p>
      <el-button :icon="Refresh" @click="loadAll">刷新</el-button>
    </div>

    <el-alert v-for="a in alerts" :key="a.id" type="warning" class="mb-16" :closable="true" @close="readAlert(a)">
      <template #title>
        {{ a.message }}
        <el-button size="small" link type="primary" @click="openByRequestNo(a.request_no)">前往审批</el-button>
      </template>
    </el-alert>

    <div class="nova-card mb-16">
      <div class="flex items-center gap-12" style="flex-wrap:wrap">
        <el-select v-model="filterStatus" placeholder="全部状态" clearable style="width:160px" @change="load">
          <el-option v-for="(v, k) in REQ_STATUS" :key="k" :label="v.label" :value="k" />
        </el-select>
        <el-select v-model="filterEvent" placeholder="全部活动" clearable style="width:220px" @change="load">
          <el-option v-for="e in store.events" :key="e.id" :label="e.name" :value="e.id" />
        </el-select>
        <span class="muted" style="font-size:13px">
          待审 <b style="color:var(--el-color-warning)">{{ summary.pendingRequests }}</b> 单 /
          <b style="color:var(--el-color-warning)">{{ summary.pendingItems }}</b> 条明细
          <template v-if="summary.failedRequests"> · 失败 <b style="color:var(--el-color-danger)">{{ summary.failedRequests }}</b> 单</template>
        </span>
        <span class="muted" style="margin-left:auto;font-size:12.5px">共 {{ total }} 单</span>
      </div>
    </div>

    <div class="nova-card">
      <el-table :data="rows" v-loading="loading">
        <el-table-column prop="request_no" label="申请单号" width="180">
          <template #default="{ row }"><span class="mono">{{ row.request_no }}</span></template>
        </el-table-column>
        <el-table-column prop="event_name" label="活动" min-width="150" />
        <el-table-column prop="source" label="来源" width="110">
          <template #default="{ row }"><span class="muted">{{ row.source || '—' }}</span></template>
        </el-table-column>
        <el-table-column label="状态" width="130">
          <template #default="{ row }">
            <el-tag :type="reqStatusType(row)" size="small">{{ reqStatusLabel(row) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="明细进度" min-width="190">
          <template #default="{ row }">
            <span style="font-size:12.5px">
              已发 <b>{{ row.issued_items }}</b> / {{ row.total_items }}
              <template v-if="row.pending_items"> · <span style="color:var(--el-color-warning)">待审 {{ row.pending_items }}</span></template>
              <template v-if="row.rejected_items"> · <span style="color:var(--el-color-danger)">驳回 {{ row.rejected_items }}</span></template>
              <template v-if="row.failed_items"> · <span style="color:var(--el-color-danger)">失败 {{ row.failed_items }}</span></template>
            </span>
          </template>
        </el-table-column>
        <el-table-column label="审批轮次" width="120">
          <template #default="{ row }">
            <span class="muted" style="font-size:12.5px">{{ row.round === 0 ? '还没人审' : `已审 ${row.round} 轮` }}</span>
          </template>
        </el-table-column>
        <el-table-column label="提交时间" width="160">
          <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.created_at) }}</span></template>
        </el-table-column>
        <el-table-column label="最近审批" width="170">
          <template #default="{ row }">
            <span class="muted" style="font-size:12.5px">
              {{ row.reviewed_at ? `${fmtTime(row.reviewed_at)}${row.reviewed_by_name ? ' · ' + row.reviewed_by_name : ''}` : '—' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="openDetail(row.id)">
              {{ ['pending', 'processing', 'failed'].includes(row.status) ? '审批' : '详情' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination class="mt-16" layout="prev, pager, next" :total="total" :page-size="pageSize"
        v-model:current-page="page" @current-change="load" />
    </div>

    <!-- 详情 / 审批 -->
    <el-dialog v-model="detailVisible" :title="`发券申请 ${detail?.request?.request_no || ''}`" width="960px" destroy-on-close top="6vh">
      <template v-if="detail">
        <el-descriptions :column="3" size="small" border class="mb-16">
          <el-descriptions-item label="活动">{{ detail.request.event_name }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="reqStatusType(detail.request)" size="small">{{ reqStatusLabel(detail.request) }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="审批轮次">{{ detail.request.round === 0 ? '还没人审' : `已审 ${detail.request.round} 轮` }}</el-descriptions-item>
          <el-descriptions-item label="来源">{{ detail.request.source || '—' }}</el-descriptions-item>
          <el-descriptions-item label="提交时间">{{ fmtTime(detail.request.created_at) }}</el-descriptions-item>
          <el-descriptions-item label="幂等键"><span class="mono" style="font-size:12px">{{ detail.request.client_request_id }}</span></el-descriptions-item>
          <el-descriptions-item label="备注" :span="3">{{ detail.request.remark || '—' }}</el-descriptions-item>
        </el-descriptions>

        <el-table :data="detail.items" size="small" max-height="380" @selection-change="onSelect" ref="itemTable">
          <el-table-column type="selection" width="42" :selectable="(r) => r.status === 'pending'" />
          <el-table-column prop="holder_name" label="持票人" width="110" />
          <el-table-column prop="date" label="日期" width="105">
            <template #default="{ row }"><span class="mono">{{ row.date }}</span></template>
          </el-table-column>
          <el-table-column prop="application_id" label="报名 ID" min-width="150">
            <template #default="{ row }"><span class="mono muted" style="font-size:12px">{{ row.application_id }}</span></template>
          </el-table-column>
          <el-table-column prop="person_key" label="人员标识" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.person_key === 'main' ? 'primary' : 'info'">{{ row.person_key === 'main' ? '报名人' : '同行 ' + row.person_key }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="type_name" label="票种" width="100" />
          <el-table-column label="状态" width="95">
            <template #default="{ row }">
              <el-tag :type="ITEM_STATUS[row.status]?.type || 'info'" size="small">{{ ITEM_STATUS[row.status]?.label || row.status }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="ticket_number" label="票号" width="95">
            <template #default="{ row }"><span class="mono">{{ row.ticket_number || '—' }}</span></template>
          </el-table-column>
          <el-table-column prop="error" label="备注 / 错误" min-width="140">
            <template #default="{ row }"><span class="muted" style="font-size:12px">{{ row.error || '—' }}</span></template>
          </el-table-column>
        </el-table>

        <div class="flex items-center gap-12 mt-16" style="flex-wrap:wrap">
          <template v-if="pendingCount > 0">
            <el-button type="success" :loading="busy" :disabled="!selected.length" @click="approveSelected">
              通过选中（{{ selected.length }}）
            </el-button>
            <el-button type="success" plain :loading="busy" @click="approveAll">整批通过（{{ pendingCount }}）</el-button>
            <el-button type="danger" plain :loading="busy" @click="rejectSelected">
              驳回{{ selected.length ? `选中（${selected.length}）` : `全部待审（${pendingCount}）` }}
            </el-button>
          </template>
          <el-button v-if="detail.request.failed_items > 0 || detail.request.status === 'processing'" type="warning" :loading="busy" @click="retry">
            重试失败明细（{{ detail.request.failed_items }}）
          </el-button>
          <span class="muted" style="margin-left:auto;font-size:12.5px">
            已发 {{ detail.request.issued_items }} / {{ detail.request.total_items }} 条
          </span>
        </div>

        <template v-if="detail.rounds.length">
          <el-divider content-position="left">审批记录</el-divider>
          <el-timeline>
            <el-timeline-item v-for="r in detail.rounds" :key="r.id" :timestamp="fmtTime(r.created_at)"
              :type="r.action === 'approve' ? 'success' : 'danger'">
              第 {{ r.round }} 轮 · {{ r.action === 'approve' ? '通过' : '驳回' }}
              <template v-if="r.action === 'approve'">：批准 {{ r.approved_count }} 条，出票 {{ r.issued_count }} 条<template v-if="r.failed_count">，失败 {{ r.failed_count }} 条</template></template>
              <template v-else>：驳回 {{ r.rejected_count }} 条</template>
              · 操作人 {{ r.operator_name }}
            </el-timeline-item>
          </el-timeline>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Refresh } from '@element-plus/icons-vue';
import { api } from '../../shared/api';
import { store } from '../store';
import { fmtTime } from '../../shared/format';

const REQ_STATUS = {
  pending: { label: '待审批', type: 'warning' },
  processing: { label: '出票中', type: 'primary' },
  approved: { label: '已发券', type: 'success' },
  partial: { label: '部分发券', type: 'primary' },
  rejected: { label: '已驳回', type: 'danger' },
  failed: { label: '出票失败', type: 'danger' },
  cancelled: { label: '已撤销', type: 'info' },
};
const ITEM_STATUS = {
  pending: { label: '待审', type: 'warning' },
  approved: { label: '出票中', type: 'primary' },
  issued: { label: '已出票', type: 'success' },
  rejected: { label: '已驳回', type: 'danger' },
  failed: { label: '失败', type: 'danger' },
};

const rows = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const loading = ref(false);
const filterStatus = ref('');
const filterEvent = ref(null);
const summary = ref({ pendingRequests: 0, pendingItems: 0, failedRequests: 0, unreadAlerts: 0 });
const alerts = ref([]);

const detailVisible = ref(false);
const detail = ref(null);
const selected = ref([]);
const busy = ref(false);

function reqStatusLabel(r) {
  if (r.status === 'pending' && r.round > 0) return '待审批（部分）';
  return REQ_STATUS[r.status]?.label || r.status;
}
function reqStatusType(r) { return REQ_STATUS[r.status]?.type || 'info'; }

const pendingCount = computed(() => detail.value?.request?.pending_items || 0);

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: String(page.value), pageSize: String(pageSize) });
    if (filterStatus.value) params.set('status', filterStatus.value);
    if (filterEvent.value) params.set('event_id', String(filterEvent.value));
    const data = await api(`/ticket-requests?${params}`);
    rows.value = data.rows;
    total.value = data.total;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function loadSummary() {
  try {
    summary.value = await api('/ticket-requests/summary');
    const data = await api('/ticket-requests/alerts');
    alerts.value = data.rows;
    store.ticketRequestsRevision++;
  } catch { /* 静默 */ }
}

function loadAll() { load(); loadSummary(); }

async function readAlert(a) {
  await api('/ticket-requests/alerts/read', { method: 'POST', body: { ids: [a.id] } });
  loadSummary();
}

async function openByRequestNo(no) {
  const data = await api(`/ticket-requests?pageSize=100`);
  const row = data.rows.find((r) => r.request_no === no);
  if (row) openDetail(row.id);
}

async function openDetail(id) {
  try {
    detail.value = await api(`/ticket-requests/${id}`);
    selected.value = [];
    detailVisible.value = true;
  } catch (e) {
    ElMessage.error(e.message);
  }
}

function onSelect(rows) { selected.value = rows; }

async function reloadDetail() {
  if (detail.value) detail.value = await api(`/ticket-requests/${detail.value.request.id}`);
  selected.value = [];
  load();
  loadSummary();
}

async function approveSelected() {
  busy.value = true;
  try {
    const r = await api(`/ticket-requests/${detail.value.request.id}/approve`, {
      method: 'POST', body: { item_ids: selected.value.map((i) => i.id) },
    });
    ElMessage.success(`已出票 ${r.issued} 条${r.failed ? `，失败 ${r.failed} 条` : ''}${r.duplicated ? `（含 ${r.duplicated} 条此前已发券）` : ''}`);
    await reloadDetail();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    busy.value = false;
  }
}

async function approveAll() {
  await ElMessageBox.confirm(`确认整批通过全部 ${pendingCount.value} 条待审明细？通过后将立即建票。`, '整批通过', { type: 'warning' });
  busy.value = true;
  try {
    const r = await api(`/ticket-requests/${detail.value.request.id}/approve`, { method: 'POST', body: {} });
    ElMessage.success(`已出票 ${r.issued} 条${r.failed ? `，失败 ${r.failed} 条` : ''}`);
    await reloadDetail();
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e.message);
  } finally {
    busy.value = false;
  }
}

async function rejectSelected() {
  const scope = selected.value.length ? `选中 ${selected.value.length} 条` : `全部待审 ${pendingCount.value} 条`;
  const { value } = await ElMessageBox.prompt(`驳回${scope}，请填写原因（会展示给发起方）：`, '驳回明细', {
    inputPlaceholder: '如：作品数据未达门槛', inputValidator: (v) => !!String(v || '').trim() || '请填写驳回原因',
  });
  busy.value = true;
  try {
    const body = { reason: value.trim() };
    if (selected.value.length) body.item_ids = selected.value.map((i) => i.id);
    const r = await api(`/ticket-requests/${detail.value.request.id}/reject`, { method: 'POST', body });
    ElMessage.success(`已驳回 ${r.rejected} 条`);
    await reloadDetail();
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e.message);
  } finally {
    busy.value = false;
  }
}

async function retry() {
  busy.value = true;
  try {
    const r = await api(`/ticket-requests/${detail.value.request.id}/retry`, { method: 'POST', body: {} });
    ElMessage.success(`重试完成：出票 ${r.issued} 条${r.failed ? `，仍失败 ${r.failed} 条` : ''}`);
    await reloadDetail();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    busy.value = false;
  }
}

onMounted(loadAll);
</script>
