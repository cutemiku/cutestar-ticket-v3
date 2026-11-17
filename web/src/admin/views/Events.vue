<template>
  <div>
    <div class="flex items-center justify-between mb-16">
      <el-radio-group v-model="filter" @change="load">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button value="active">进行中</el-radio-button>
        <el-radio-button value="draft">草稿</el-radio-button>
        <el-radio-button value="archived">已归档</el-radio-button>
      </el-radio-group>
      <el-button type="primary" :icon="Plus" @click="openCreate">创建活动</el-button>
    </div>

    <div class="nova-card">
      <el-table :data="rows" v-loading="loading" style="width:100%">
        <el-table-column prop="name" label="活动名称" min-width="180">
          <template #default="{ row }"><b>{{ row.name }}</b></template>
        </el-table-column>
        <el-table-column prop="venue" label="场馆" min-width="140" show-overflow-tooltip />
        <el-table-column label="时间" min-width="200">
          <template #default="{ row }">
            <span class="muted" style="font-size:12.5px">{{ fmtTime(row.start_time) }}<br />~ {{ fmtTime(row.end_time) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" effect="light" round>{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="门票" width="110">
          <template #default="{ row }">
            <span class="mono">{{ row.checked_count }} / {{ row.ticket_count }}</span>
            <div class="muted" style="font-size:11px">已检 / 总数</div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="260" fixed="right">
          <template #default="{ row }">
            <el-button size="small" @click="openEdit(row)">编辑</el-button>
            <el-button v-if="row.status === 'draft'" size="small" type="success" @click="activate(row)">激活</el-button>
            <el-button v-if="row.status === 'active'" size="small" type="warning" @click="archive(row)">归档</el-button>
            <el-button v-if="row.status === 'archived'" size="small" @click="restore(row)">恢复</el-button>
            <el-button size="small" type="primary" link @click="viewTickets(row)">门票</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑活动' : '创建活动'" width="520px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="活动名称" required>
          <el-input v-model="form.name" placeholder="如：萌星球27冬" maxlength="100" />
        </el-form-item>
        <el-form-item label="场馆">
          <el-input v-model="form.venue" placeholder="如：XX会展中心" maxlength="200" />
        </el-form-item>
        <el-form-item label="开始时间">
          <el-date-picker v-model="form.start_time" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width:100%" />
        </el-form-item>
        <el-form-item label="结束时间">
          <el-date-picker v-model="form.end_time" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width:100%" />
          <div class="muted" style="font-size:12px;line-height:1.5;margin-top:4px">结束后系统自动归档，历史门票保留可翻阅，无需手动删除。</div>
        </el-form-item>
        <el-form-item label="默认称呼">
          <el-input v-model="form.default_coser_name" placeholder="星际旅人" maxlength="64" />
          <div class="muted" style="font-size:12px;margin-top:4px">未登记圈名的游客入场时的称呼</div>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus } from '@element-plus/icons-vue';
import { api } from '../../shared/api';
import { store, loadEvents, setEvent } from '../store';
import { EVENT_STATUS, fmtTime } from '../../shared/format';

const router = useRouter();
const rows = ref([]);
const loading = ref(false);
const filter = ref('');
const dialogVisible = ref(false);
const saving = ref(false);
const form = ref({});

function statusType(s) { return EVENT_STATUS[s]?.type || 'info'; }
function statusLabel(s) { return EVENT_STATUS[s]?.label || s; }

async function load() {
  loading.value = true;
  try {
    const data = await api('/events' + (filter.value ? `?status=${filter.value}` : ''));
    rows.value = data.rows;
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  form.value = { name: '', venue: '', start_time: null, end_time: null, default_coser_name: '星际旅人', description: '' };
  dialogVisible.value = true;
}
function openEdit(row) {
  form.value = { ...row };
  dialogVisible.value = true;
}

async function save() {
  if (!form.value.name?.trim()) { ElMessage.warning('请输入活动名称'); return; }
  saving.value = true;
  try {
    if (form.value.id) {
      await api(`/events/${form.value.id}`, { method: 'PATCH', body: form.value });
    } else {
      await api('/events', { method: 'POST', body: form.value });
    }
    ElMessage.success('已保存');
    dialogVisible.value = false;
    await Promise.all([load(), loadEvents()]);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

async function activate(row) {
  await api(`/events/${row.id}/activate`, { method: 'POST' });
  ElMessage.success(`「${row.name}」已激活，检票/售票端现在可用`);
  await Promise.all([load(), loadEvents()]);
}

async function archive(row) {
  await ElMessageBox.confirm(`归档后「${row.name}」的门票将变为只读历史数据，可随时翻阅但不再检票。确定归档？`, '归档活动', { type: 'warning' });
  await api(`/events/${row.id}/archive`, { method: 'POST' });
  ElMessage.success('已归档');
  await Promise.all([load(), loadEvents()]);
}

async function restore(row) {
  await api(`/events/${row.id}/restore`, { method: 'POST' });
  ElMessage.success('已恢复为草稿，可重新激活');
  await Promise.all([load(), loadEvents()]);
}

function viewTickets(row) {
  setEvent(row.id);
  router.push('/tickets');
}

onMounted(load);
</script>