<template>
  <div class="import-page">
    <el-steps :active="step" finish-status="success" class="mb-16" style="max-width:640px">
      <el-step title="上传旧票数据" />
      <el-step title="确认映射" />
      <el-step title="导入完成" />
    </el-steps>

    <!-- 步骤 1 -->
    <div v-if="step === 0" class="nova-card pane fade-in">
      <h3>导入旧版门票数据</h3>
      <p class="muted desc">
        兼容旧版检票平台导出的门票数据表：制票 CSV（ticket_data / ticket_number / ticket_name）、
        数据库完整导出 CSV（含 ticket_state / coser_name 等）、phpMyAdmin SQL dump，以及每行一个二维码内容的纯文本。
        以 <b>ticket_data 文本精确匹配</b> 兼容已印刷的二维码。
      </p>
      <el-form label-width="90px" style="max-width:560px">
        <el-form-item label="目标活动">
          <el-select v-model="targetEvent" style="width:100%" placeholder="选择要导入的活动">
            <el-option v-for="e in importableEvents" :key="e.id" :label="e.name" :value="e.id">
              {{ e.name }} <el-tag size="small" :type="e.status === 'active' ? 'success' : 'info'">{{ e.status === 'active' ? '进行中' : '草稿' }}</el-tag>
            </el-option>
          </el-select>
        </el-form-item>
      </el-form>
      <el-upload drag :auto-upload="false" :limit="1" accept=".csv,.txt,.sql,.tsv" :on-change="onFile" :on-remove="() => (file = null)">
        <el-icon size="40" color="#a5a0c8"><UploadFilled /></el-icon>
        <div class="el-upload__text">拖拽文件到此处，或 <em>点击选择</em></div>
        <template #tip><div class="el-upload__tip">支持 CSV / TSV / TXT / SQL，UTF-8 或 GBK 编码，≤30MB</div></template>
      </el-upload>
      <el-divider>或粘贴文本</el-divider>
      <el-input v-model="pasteText" type="textarea" :rows="5" placeholder="直接粘贴 CSV 内容或票数据列表（每行一个二维码内容）" class="mono-input" />
      <el-button type="primary" size="large" class="mt-16" :loading="previewing" @click="preview">解析预览</el-button>
    </div>

    <!-- 步骤 2 -->
    <div v-if="step === 1" class="nova-card pane fade-in">
      <h3>确认导入映射</h3>
      <div class="summary">
        <el-tag effect="plain">格式：{{ previewData.format.toUpperCase() }}</el-tag>
        <el-tag effect="plain" type="success">共 {{ previewData.total }} 行</el-tag>
        <el-tag v-for="(c, s) in previewData.state_counts" :key="s" effect="plain" type="info">
          {{ s === 'unknown' ? '未知状态' : STATE[s]?.label }} {{ c }}
        </el-tag>
      </div>

      <el-form label-width="110px" class="mt-16" style="max-width:640px">
        <el-form-item label="票数据列" required>
          <el-select v-model="mapping.data" style="width:100%">
            <el-option v-for="(c, i) in previewData.columns" :key="i" :label="c || `第${i + 1}列`" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item label="票号列">
          <el-select v-model="mapping.number" clearable style="width:100%">
            <el-option v-for="(c, i) in previewData.columns" :key="i" :label="c || `第${i + 1}列`" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item label="票种名称列">
          <el-select v-model="mapping.name" clearable style="width:100%">
            <el-option v-for="(c, i) in previewData.columns" :key="i" :label="c || `第${i + 1}列`" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态列">
          <el-select v-model="mapping.state" clearable style="width:100%">
            <el-option v-for="(c, i) in previewData.columns" :key="i" :label="c || `第${i + 1}列`" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item label="入场时间列">
          <el-select v-model="mapping.entry_time" clearable style="width:100%">
            <el-option v-for="(c, i) in previewData.columns" :key="i" :label="c || `第${i + 1}列`" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item label="圈名列">
          <el-select v-model="mapping.coser_name" clearable style="width:100%">
            <el-option v-for="(c, i) in previewData.columns" :key="i" :label="c || `第${i + 1}列`" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item label="导入后状态">
          <el-radio-group v-model="defaultState">
            <el-radio value="keep">保留原状态</el-radio>
            <el-radio value="0">全部已售未检</el-radio>
            <el-radio value="3">全部未售出</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="重复票数据">
          <el-switch v-model="skipDup" active-text="跳过（推荐）" inactive-text="视为错误" />
        </el-form-item>
      </el-form>

      <template v-if="typeMap.length">
        <h4>票种映射</h4>
        <el-table :data="typeMap" size="small" style="max-width:640px">
          <el-table-column prop="name" label="旧票种名" />
          <el-table-column prop="count" label="行数" width="70" />
          <el-table-column label="前缀" width="110">
            <template #default="{ row }"><el-input v-model="row.prefix" size="small" /></template>
          </el-table-column>
          <el-table-column label="导入为" min-width="180">
            <template #default="{ row }">
              <el-select v-model="row.type_id" size="small" clearable placeholder="自动新建票种">
                <el-option v-for="t in existingTypes" :key="t.id" :label="`${t.name} (${t.prefix})`" :value="t.id" />
              </el-select>
            </template>
          </el-table-column>
        </el-table>
      </template>

      <h4 class="mt-16">数据预览（前 {{ previewData.sample.length }} 行）</h4>
      <div class="preview-table-wrap">
        <table class="preview-table">
          <thead><tr><th v-for="(c, i) in previewData.columns" :key="i">{{ c }}</th></tr></thead>
          <tbody>
            <tr v-for="(row, ri) in previewData.sample" :key="ri">
              <td v-for="(c, ci) in previewData.columns" :key="ci" :class="{ hl: ci === mapping.data }">{{ row[ci] }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex gap-12 mt-24">
        <el-button size="large" @click="step = 0">上一步</el-button>
        <el-button type="primary" size="large" :loading="committing" @click="commit">开始导入</el-button>
      </div>
    </div>

    <!-- 步骤 3 -->
    <div v-if="step === 2" class="nova-card pane result-pane fade-in">
      <el-result icon="success" title="导入完成" :sub-title="`成功导入 ${result.imported} 张门票`">
        <template #extra>
          <div class="result-stats">
            <el-tag type="success" effect="plain">导入 {{ result.imported }}</el-tag>
            <el-tag type="warning" effect="plain">重复跳过 {{ result.skipped_duplicate }}</el-tag>
            <el-tag type="info" effect="plain">无效跳过 {{ result.skipped_invalid }}</el-tag>
            <el-tag effect="plain">新建票种 {{ result.types_created }}</el-tag>
          </div>
          <div class="flex gap-12 mt-24" style="justify-content:center">
            <el-button type="primary" @click="$router.push('/tickets')">查看门票</el-button>
            <el-button @click="reset">继续导入</el-button>
          </div>
        </template>
      </el-result>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { UploadFilled } from '@element-plus/icons-vue';
import { api } from '../../shared/api';
import { store } from '../store';
import { STATE } from '../../shared/format';

const step = ref(0);
const file = ref(null);
const pasteText = ref('');
const targetEvent = ref(store.eventId);
const previewing = ref(false);
const previewData = ref(null);
const mapping = ref({});
const typeMap = ref([]);
const existingTypes = ref([]);
const defaultState = ref('keep');
const skipDup = ref(true);
const committing = ref(false);
const result = ref(null);

const importableEvents = computed(() => store.events.filter((e) => e.status !== 'archived'));

function onFile(f) { file.value = f.raw; }

async function preview() {
  if (!targetEvent.value) { ElMessage.warning('请选择目标活动'); return; }
  if (!file.value && !pasteText.value.trim()) { ElMessage.warning('请上传文件或粘贴文本'); return; }
  previewing.value = true;
  try {
    let data;
    if (file.value) {
      const form = new FormData();
      form.append('file', file.value);
      data = await api('/import/preview', { method: 'POST', formData: form });
    } else {
      data = await api('/import/preview', { method: 'POST', body: { text: pasteText.value } });
    }
    previewData.value = data;
    mapping.value = { ...data.mapping };
    typeMap.value = data.distinct_names.map((n) => ({ ...n, type_id: null }));
    const t = await api(`/events/${targetEvent.value}/types`);
    existingTypes.value = t.rows;
    // 同名票种自动匹配
    for (const item of typeMap.value) {
      const match = existingTypes.value.find((x) => x.name === item.name);
      if (match) item.type_id = match.id;
    }
    step.value = 1;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    previewing.value = false;
  }
}

async function commit() {
  committing.value = true;
  try {
    result.value = await api('/import/commit', {
      method: 'POST',
      body: {
        import_id: previewData.value.import_id,
        event_id: targetEvent.value,
        mapping: mapping.value,
        type_map: typeMap.value.map((t) => ({ name: t.name, prefix: t.prefix, type_id: t.type_id })),
        default_state: defaultState.value,
        skip_duplicates: skipDup.value,
      },
    });
    step.value = 2;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    committing.value = false;
  }
}

function reset() {
  step.value = 0;
  file.value = null;
  pasteText.value = '';
  previewData.value = null;
  result.value = null;
}

onMounted(() => {
  if (!importableEvents.value.some((e) => e.id === targetEvent.value)) {
    targetEvent.value = importableEvents.value[0]?.id ?? null;
  }
});
</script>

<style scoped>
.import-page { max-width: 900px; }
.pane { padding: 26px; }
.pane h3 { margin: 0 0 8px; }
.pane h4 { margin: 20px 0 10px; font-size: 14px; }
.desc { font-size: 13.5px; line-height: 1.8; margin: 0 0 18px; }
.summary { display: flex; gap: 8px; flex-wrap: wrap; }
.mono-input :deep(textarea) { font-family: Consolas, monospace; font-size: 12.5px; }
.preview-table-wrap { overflow-x: auto; border: 1px solid var(--nova-border); border-radius: 10px; }
.preview-table { border-collapse: collapse; font-size: 12px; width: 100%; }
.preview-table th, .preview-table td { padding: 6px 10px; border-bottom: 1px solid var(--nova-border); text-align: left; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
.preview-table th { background: #fafaff; font-weight: 600; }
.preview-table td.hl { background: var(--el-color-primary-light-9); font-family: Consolas, monospace; }
.result-pane { text-align: center; }
.result-stats { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
</style>