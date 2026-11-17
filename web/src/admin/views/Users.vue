<template>
  <div>
    <div class="flex items-center justify-between mb-16">
      <p class="muted" style="margin:0;font-size:13.5px">管理员可访问管理端；售票员使用售票端；检票员使用检票端。</p>
      <el-button type="primary" :icon="Plus" @click="openCreate">创建账号</el-button>
    </div>
    <div class="nova-card">
      <el-table :data="rows" v-loading="loading">
        <el-table-column prop="username" label="用户名" width="150">
          <template #default="{ row }"><b class="mono">{{ row.username }}</b></template>
        </el-table-column>
        <el-table-column prop="display_name" label="显示名" min-width="130" />
        <el-table-column label="角色" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="{ admin: 'danger', seller: 'primary', checker: 'success' }[row.role]">
              {{ ROLE[row.role] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="最近登录" width="160">
          <template #default="{ row }"><span class="muted" style="font-size:12.5px">{{ fmtTime(row.last_login) }}</span></template>
        </el-table-column>
        <el-table-column label="操作" width="170">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button size="small" link type="warning" @click="resetPwd(row)">重置密码</el-button>
            <el-button size="small" link type="danger" @click="del(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="visible" :title="form.id ? '编辑账号' : '创建账号'" width="440px" destroy-on-close>
      <el-form label-width="80px">
        <el-form-item label="用户名" required>
          <el-input v-model="form.username" :disabled="!!form.id" placeholder="3-32位字母/数字/下划线" />
        </el-form-item>
        <el-form-item v-if="!form.id" label="密码" required>
          <el-input v-model="form.password" type="password" show-password placeholder="至少6位" />
        </el-form-item>
        <el-form-item label="显示名">
          <el-input v-model="form.display_name" placeholder="如：东门检票组" />
        </el-form-item>
        <el-form-item label="角色">
          <el-select v-model="form.role" style="width:100%">
            <el-option value="admin" label="管理员" />
            <el-option value="seller" label="售票员" />
            <el-option value="checker" label="检票员" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="form.id" label="启用">
          <el-switch v-model="form.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus } from '@element-plus/icons-vue';
import { api } from '../../shared/api';
import { ROLE, fmtTime } from '../../shared/format';

const rows = ref([]);
const loading = ref(false);
const visible = ref(false);
const saving = ref(false);
const form = ref({});

async function load() {
  loading.value = true;
  try {
    const data = await api('/users');
    rows.value = data.rows;
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  form.value = { username: '', password: '', display_name: '', role: 'checker' };
  visible.value = true;
}
function openEdit(row) {
  form.value = { ...row, enabled: !!row.enabled };
  visible.value = true;
}

async function save() {
  saving.value = true;
  try {
    if (form.value.id) {
      await api(`/users/${form.value.id}`, { method: 'PATCH', body: form.value });
    } else {
      await api('/users', { method: 'POST', body: form.value });
    }
    ElMessage.success('已保存');
    visible.value = false;
    load();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

async function resetPwd(row) {
  const { value } = await ElMessageBox.prompt(`为「${row.username}」设置新密码（至少6位）`, '重置密码', { inputType: 'password' });
  await api(`/users/${row.id}`, { method: 'PATCH', body: { password: value } });
  ElMessage.success('密码已重置');
}

async function del(row) {
  await ElMessageBox.confirm(`删除账号「${row.username}」？`, '删除账号', { type: 'warning' });
  try {
    await api(`/users/${row.id}`, { method: 'DELETE' });
    ElMessage.success('已删除');
    load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

onMounted(load);
</script>