<template>
  <div v-if="!store.eventId" class="nova-card" style="padding:40px">
    <el-empty description="请先在「活动管理」创建活动" />
  </div>
  <div v-else>
    <!-- 工具栏 -->
    <div class="nova-card toolbar">
      <div class="flex items-center gap-12" style="flex-wrap:wrap">
        <el-radio-group v-model="stateFilter" @change="reload">
          <el-radio-button value="">全部 {{ totalCount }}</el-radio-button>
          <el-radio-button value="3">未售 {{ counts[3] }}</el-radio-button>
          <el-radio-button value="0">已售 {{ counts[0] }}</el-radio-button>
          <el-radio-button value="1">已检 {{ counts[1] }}</el-radio-button>
          <el-radio-button value="2">黑名单 {{ counts[2] }}</el-radio-button>
        </el-radio-group>
        <el-select v-model="typeFilter" placeholder="全部票种" clearable style="width:150px" @change="reload">
          <el-option v-for="t in types" :key="t.id" :label="`${t.name} (${t.prefix})`" :value="t.id" />
        </el-select>
        <el-input v-model="q" placeholder="搜索票号 / 票数据 / 圈名 / 备注" clearable style="width:250px" @keyup.enter="reload" @clear="reload">
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <el-button @click="reload">刷新</el-button>
      </div>
      <div class="flex gap-8 mt-12" style="flex-wrap:wrap">
        <el-button type="primary" :icon="Plus" @click="genVisible = true" :disabled="isArchived">批量生成</el-button>
        <el-button :icon="Edit" @click="openManual" :disabled="isArchived">手动添加</el-button>
        <el-button :icon="Setting" @click="typesVisible = true">票种管理</el-button>
        <el-dropdown @command="exportCsv" trigger="click">
          <el-button :icon="Download">导出 CSV<el-icon class="el-icon--right"><ArrowDown /></el-icon></el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="legacy">制票数据（旧版三列，可直接印码）</el-dropdown-item>
              <el-dropdown-item command="full">完整导出（含状态/圈名，可重新导入）</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>

    <!-- 表格 -->
    <div class="nova-card mt-16">
      <el-table :data="rows" v-loading="loading" style="width:100%" row-key="id">
        <el-table-column prop="ticket_number" label="票号" width="120">
          <template #default="{ row }"><b class="mono">{{ row.ticket_number }}</b></template>
        </el-table-column>
        <el-table-column label="票种" width="140">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :style="row.type_color ? { borderColor: row.type_color, color: row.type_color } : {}">
              {{ row.type_name }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="STATE[row.state]?.type" effect="light">{{ STATE[row.state]?.label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="coser_name" label="圈名" min-width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.coser_name || '—' }}</template>
        </el-table-column>
        <el-table-column label="票数据" min-width="180">
          <template #default="{ row }">
            <el-button link class="mono data-btn" @click="showQr(row)">{{ row.ticket_data }}</el-button>
          </template>
        </el-table-column>
        <el-table-column label="入场时间" width="150">
          <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.entry_time) }}</span></template>
        </el-table-column>
        <el-table-column label="来源" width="80">
          <template #default="{ row }">
            <span class="muted" style="font-size:12px">{{ { generated: '生成', imported: '导入', manual: '手动' }[row.source] }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-dropdown trigger="click" @command="(cmd) => onAction(cmd, row)">
              <el-button size="small">操作<el-icon class="el-icon--right"><ArrowDown /></el-icon></el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-if="row.state === 3" command="sell" :disabled="isArchived">售出</el-dropdown-item>
                  <el-dropdown-item v-if="row.state === 0" command="refund" :disabled="isArchived">退票</el-dropdown-item>
                  <el-dropdown-item v-if="row.state === 0" command="check" :disabled="isArchived">手动补检</el-dropdown-item>
                  <el-dropdown-item v-if="row.state === 1" command="uncheck" :disabled="isArchived">撤销检票</el-dropdown-item>
                  <el-dropdown-item v-if="row.state !== 2" command="blacklist" :disabled="isArchived">加入黑名单</el-dropdown-item>
                  <el-dropdown-item v-if="row.state === 2" command="unblacklist" :disabled="isArchived">解除黑名单</el-dropdown-item>
                  <el-dropdown-item divided command="cn">编辑圈名</el-dropdown-item>
                  <el-dropdown-item command="note">编辑备注</el-dropdown-item>
                  <el-dropdown-item command="qr">二维码预览</el-dropdown-item>
                  <el-dropdown-item v-if="row.state === 3" divided command="delete" :disabled="isArchived" style="color:var(--nova-red)">删除</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </el-table-column>
      </el-table>
      <div class="flex justify-between items-center" style="padding:14px 16px">
        <span class="muted" style="font-size:13px">共 {{ total }} 张</span>
        <el-pagination layout="prev, pager, next, sizes" :total="total" v-model:current-page="page"
          v-model:page-size="pageSize" :page-sizes="[20, 50, 100]" @current-change="load" @size-change="reload" />
      </div>
    </div>

    <!-- 批量生成 -->
    <el-dialog v-model="genVisible" title="批量生成门票" width="440px" destroy-on-close>
      <el-form label-width="80px">
        <el-form-item label="票种">
          <el-select v-model="genForm.type_id" style="width:100%">
            <el-option v-for="t in types" :key="t.id" :label="`${t.name} (${t.prefix})`" :value="t.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="数量">
          <el-input-number v-model="genForm.count" :min="1" :max="5000" style="width:100%" />
        </el-form-item>
      </el-form>
      <p class="muted" style="font-size:12.5px">生成的门票为「未售出」状态，票数据为随机安全令牌。导出制票 CSV 后即可印刷二维码。</p>
      <template #footer>
        <el-button @click="genVisible = false">取消</el-button>
        <el-button type="primary" :loading="generating" @click="generate">生成</el-button>
      </template>
    </el-dialog>

    <!-- 手动添加 -->
    <el-dialog v-model="manualVisible" title="手动添加门票" width="460px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="票种" required>
          <el-select v-model="manualForm.type_id" style="width:100%">
            <el-option v-for="t in types" :key="t.id" :label="`${t.name} (${t.prefix})`" :value="t.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="票号"><el-input v-model="manualForm.ticket_number" placeholder="留空自动编号" /></el-form-item>
        <el-form-item label="票数据"><el-input v-model="manualForm.ticket_data" placeholder="留空自动生成随机令牌" /></el-form-item>
        <el-form-item label="初始状态">
          <el-select v-model="manualForm.state" style="width:100%">
            <el-option :value="3" label="未售出" /><el-option :value="0" label="已售未检" />
          </el-select>
        </el-form-item>
        <el-form-item label="圈名"><el-input v-model="manualForm.coser_name" maxlength="64" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="manualVisible = false">取消</el-button>
        <el-button type="primary" @click="addManual">添加</el-button>
      </template>
    </el-dialog>

    <!-- 票种管理 -->
    <el-dialog v-model="typesVisible" title="票种管理" width="640px" destroy-on-close>
      <div class="flex gap-8 mb-16">
        <el-input v-model="typeForm.name" placeholder="票种名称，如 VIP票" style="width:180px" />
        <el-input v-model="typeForm.prefix" placeholder="前缀 如 VIP" style="width:120px" />
        <el-input v-model="typeForm.price" placeholder="价格(可选)" style="width:120px" />
        <el-button type="primary" @click="addType" :disabled="isArchived">添加</el-button>
      </div>
      <el-table :data="types" size="small">
        <el-table-column prop="name" label="名称" />
        <el-table-column prop="prefix" label="前缀" width="90" />
        <el-table-column prop="price" label="价格" width="90">
          <template #default="{ row }">{{ row.price != null ? '¥' + row.price : '—' }}</template>
        </el-table-column>
        <el-table-column prop="ticket_count" label="票数" width="80" />
        <el-table-column label="操作" width="130">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="editType(row)">改名</el-button>
            <el-button size="small" link type="danger" @click="delType(row)" :disabled="isArchived">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-dialog>

    <!-- 二维码预览 -->
    <el-dialog v-model="qrVisible" title="门票二维码" width="360px" destroy-on-close align-center>
      <div class="qr-box" v-if="qrTicket">
        <img v-if="qrUrl" :src="qrUrl" alt="门票二维码" width="220" height="220" />
        <div class="mono" style="font-weight:700;margin-top:10px">{{ qrTicket.ticket_number }}</div>
        <div class="muted mono" style="font-size:11px;word-break:break-all;margin-top:6px">{{ qrTicket.ticket_data }}</div>
        <el-button size="small" class="mt-12" @click="copyData">复制票数据</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus, Edit, Setting, Download, ArrowDown, Search } from '@element-plus/icons-vue';
import QRCode from 'qrcode';
import { api, download } from '../../shared/api';
import { store, currentEvent } from '../store';
import { STATE, fmtTime } from '../../shared/format';

const rows = ref([]);
const types = ref([]);
const loading = ref(false);
const total = ref(0);
const counts = ref({ 0: 0, 1: 0, 2: 0, 3: 0 });
const page = ref(1);
const pageSize = ref(20);
const stateFilter = ref('');
const typeFilter = ref(null);
const q = ref('');

const genVisible = ref(false);
const generating = ref(false);
const genForm = ref({ type_id: null, count: 100 });
const manualVisible = ref(false);
const manualForm = ref({});
const typesVisible = ref(false);
const typeForm = ref({ name: '', prefix: '', price: '' });
const qrVisible = ref(false);
const qrTicket = ref(null);
const qrUrl = ref('');

const totalCount = computed(() => Object.values(counts.value).reduce((a, b) => a + b, 0));
const isArchived = computed(() => currentEvent()?.status === 'archived');

async function loadTypes() {
  const data = await api(`/events/${store.eventId}/types`);
  types.value = data.rows;
  if (!genForm.value.type_id && types.value.length) genForm.value.type_id = types.value[0].id;
}

async function load() {
  if (!store.eventId) return;
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: String(page.value), pageSize: String(pageSize.value) });
    if (stateFilter.value !== '') params.set('state', stateFilter.value);
    if (typeFilter.value) params.set('type_id', String(typeFilter.value));
    if (q.value) params.set('q', q.value);
    const data = await api(`/events/${store.eventId}/tickets?${params}`);
    rows.value = data.rows;
    total.value = data.total;
    counts.value = data.counts;
  } finally {
    loading.value = false;
  }
}

function reload() { page.value = 1; load(); }

async function generate() {
  generating.value = true;
  try {
    const data = await api(`/events/${store.eventId}/tickets/generate`, { method: 'POST', body: genForm.value });
    ElMessage.success(`已生成 ${data.created} 张：${data.first_number} ~ ${data.last_number}`);
    genVisible.value = false;
    reload();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    generating.value = false;
  }
}

function openManual() {
  manualForm.value = { type_id: types.value[0]?.id, ticket_number: '', ticket_data: '', state: 3, coser_name: '' };
  manualVisible.value = true;
}

async function addManual() {
  try {
    await api(`/events/${store.eventId}/tickets`, { method: 'POST', body: manualForm.value });
    ElMessage.success('已添加');
    manualVisible.value = false;
    reload();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function addType() {
  try {
    await api(`/events/${store.eventId}/types`, { method: 'POST', body: typeForm.value });
    typeForm.value = { name: '', prefix: '', price: '' };
    await loadTypes();
    ElMessage.success('票种已添加');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function editType(row) {
  const { value } = await ElMessageBox.prompt('修改票种名称', '票种', { inputValue: row.name });
  await api(`/types/${row.id}`, { method: 'PATCH', body: { name: value } });
  await Promise.all([loadTypes(), load()]);
}

async function delType(row) {
  await ElMessageBox.confirm(`删除票种「${row.name}」？`, '提示', { type: 'warning' });
  try {
    await api(`/types/${row.id}`, { method: 'DELETE' });
    await loadTypes();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function onAction(cmd, row) {
  try {
    if (cmd === 'qr') return showQr(row);
    if (cmd === 'cn') {
      const { value } = await ElMessageBox.prompt('编辑圈名（留空清除）', `票 ${row.ticket_number}`, { inputValue: row.coser_name || '' });
      await api(`/tickets/${row.id}`, { method: 'PATCH', body: { action: 'cn', value } });
    } else if (cmd === 'note') {
      const { value } = await ElMessageBox.prompt('备注', `票 ${row.ticket_number}`, { inputValue: row.note || '' });
      await api(`/tickets/${row.id}`, { method: 'PATCH', body: { action: 'note', value } });
    } else if (cmd === 'delete') {
      await ElMessageBox.confirm(`删除未售票 ${row.ticket_number}？此操作不可恢复。`, '删除门票', { type: 'warning' });
      await api(`/tickets/${row.id}`, { method: 'DELETE' });
    } else {
      await api(`/tickets/${row.id}`, { method: 'PATCH', body: { action: cmd } });
    }
    ElMessage.success('操作成功');
    load();
  } catch (e) {
    if (e !== 'cancel' && e?.message) ElMessage.error(e.message);
  }
}

async function showQr(row) {
  qrTicket.value = row;
  qrUrl.value = '';
  qrVisible.value = true;
  qrUrl.value = await QRCode.toDataURL(row.ticket_data, { width: 440, margin: 2 });
}

async function copyData() {
  await navigator.clipboard.writeText(qrTicket.value.ticket_data);
  ElMessage.success('已复制');
}

async function exportCsv(format) {
  const ev = currentEvent();
  await download(`/api/events/${store.eventId}/export?format=${format}`, `${ev?.name || 'tickets'}_${format}.csv`);
  ElMessage.success('导出成功');
}

watch(() => store.eventId, () => { reload(); loadTypes(); });
onMounted(() => { load(); loadTypes(); });
</script>

<style scoped>
.toolbar { padding: 16px; }
.data-btn { font-size: 12px; color: var(--nova-text-2); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; }
.qr-box { text-align: center; }
</style>