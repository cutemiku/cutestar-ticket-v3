<template>
  <div v-if="!store.eventId" class="nova-card empty-card">
    <el-empty description="还没有活动，请先到「活动管理」创建并激活一个活动" />
  </div>
  <div v-else>
    <div class="stat-grid">
      <div class="nova-card stat" v-for="s in statCards" :key="s.label">
        <div class="stat-num" :style="{ color: s.color }">{{ s.value }}</div>
        <div class="stat-label muted">{{ s.label }}</div>
        <div class="stat-bar"><i :style="{ width: s.pct + '%', background: s.color }"></i></div>
      </div>
    </div>

    <div class="dash-grid mt-16">
      <div class="nova-card pane">
        <div class="flex items-center justify-between mb-16">
          <h3>入场趋势</h3>
          <el-tag type="success" effect="plain" round>今日入场 {{ stats.today_checked || 0 }}</el-tag>
        </div>
        <div ref="chartEl" class="chart"></div>
      </div>
      <div class="nova-card pane">
        <h3>最近检票</h3>
        <div class="recent-list">
          <div v-for="r in stats.recent || []" :key="r.id" class="recent-item">
            <span class="state-dot" :style="{ background: resultColor(r.result) }"></span>
            <span class="mono num">{{ r.ticket_number || '无效票' }}</span>
            <span class="muted flex-1 ellipsis">{{ r.coser_name || resultLabel(r.result) }}</span>
            <span class="muted time">{{ shortTime(r.created_at) }}</span>
          </div>
          <div v-if="!(stats.recent || []).length" class="muted" style="font-size:13px">暂无检票记录</div>
        </div>
      </div>
    </div>

    <div class="nova-card pane mt-16">
      <h3>票种分布</h3>
      <el-table :data="stats.by_type || []" style="width:100%">
        <el-table-column label="票种" min-width="160">
          <template #default="{ row }">
            <span class="state-dot" :style="{ background: row.color || '#6d5ae0' }"></span>
            <b>{{ row.name }}</b> <span class="muted mono">({{ row.prefix }})</span>
          </template>
        </el-table-column>
        <el-table-column prop="total" label="总数" width="90" />
        <el-table-column label="已检" width="90">
          <template #default="{ row }"><span style="color:var(--nova-green);font-weight:600">{{ row.checked || 0 }}</span></template>
        </el-table-column>
        <el-table-column label="已售未检" width="100">
          <template #default="{ row }"><span style="color:var(--nova-blue)">{{ row.sold_unchecked || 0 }}</span></template>
        </el-table-column>
        <el-table-column label="未售出" width="90">
          <template #default="{ row }"><span class="muted">{{ row.unsold || 0 }}</span></template>
        </el-table-column>
        <el-table-column label="黑名单" width="90">
          <template #default="{ row }"><span style="color:var(--nova-red)">{{ row.blacklist || 0 }}</span></template>
        </el-table-column>
        <el-table-column label="入场率" min-width="160">
          <template #default="{ row }">
            <el-progress :percentage="row.total ? Math.round((row.checked / row.total) * 100) : 0" :stroke-width="8" />
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { api } from '../../shared/api';
import { store } from '../store';
import { CHECK_RESULT, fmtShortTime } from '../../shared/format';

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

const stats = ref({});
const chartEl = ref(null);
let chart = null;
let timer = null;

const total = computed(() => Object.values(stats.value.counts || {}).reduce((a, b) => a + b, 0));
const statCards = computed(() => {
  const c = stats.value.counts || {};
  const t = total.value || 1;
  return [
    { label: '门票总数', value: total.value, color: '#6d5ae0', pct: 100 },
    { label: '已检票', value: c[1] || 0, color: '#22c55e', pct: ((c[1] || 0) / t) * 100 },
    { label: '已售未检', value: c[0] || 0, color: '#3b82f6', pct: ((c[0] || 0) / t) * 100 },
    { label: '未售出', value: c[3] || 0, color: '#94a3b8', pct: ((c[3] || 0) / t) * 100 },
    { label: '黑名单', value: c[2] || 0, color: '#ef4444', pct: ((c[2] || 0) / t) * 100 },
  ];
});

function resultColor(r) { return (CHECK_RESULT[r] || CHECK_RESULT.error).color; }
function resultLabel(r) { return (CHECK_RESULT[r] || CHECK_RESULT.error).label; }
function shortTime(v) { return fmtShortTime(v); }

async function load() {
  if (!store.eventId) return;
  try {
    stats.value = await api(`/events/${store.eventId}/stats`);
    await nextTick();
    renderChart();
  } catch { /* ignore */ }
}

function renderChart() {
  if (!chartEl.value) return;
  if (!chart) chart = echarts.init(chartEl.value);
  const tl = stats.value.timeline || [];
  chart.setOption({
    grid: { left: 40, right: 16, top: 20, bottom: 30 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: tl.map((x) => x.hour.slice(5, 13) + '时'), axisLine: { lineStyle: { color: '#d9dbe8' } }, axisLabel: { color: '#6b7280' } },
    yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#eef0f6' } }, axisLabel: { color: '#6b7280' } },
    series: [{
      type: 'line', smooth: true, symbol: 'circle', symbolSize: 7,
      data: tl.map((x) => x.c),
      lineStyle: { width: 3, color: '#6d5ae0' },
      itemStyle: { color: '#6d5ae0' },
      areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: 'rgba(109,90,224,.28)' }, { offset: 1, color: 'rgba(109,90,224,.02)' },
      ]) },
    }],
  });
}

watch(() => store.eventId, load);
onMounted(() => {
  load();
  timer = setInterval(load, 10000);
  window.addEventListener('resize', resize);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  window.removeEventListener('resize', resize);
  chart?.dispose();
});
function resize() { chart?.resize(); }
</script>

<style scoped>
.empty-card { padding: 40px; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 14px; }
.stat { padding: 18px 20px; }
.stat-num { font-size: 30px; font-weight: 800; line-height: 1.1; }
.stat-label { font-size: 13px; margin-top: 4px; }
.stat-bar { height: 4px; border-radius: 4px; background: #eef0f6; margin-top: 12px; overflow: hidden; }
.stat-bar i { display: block; height: 100%; border-radius: 4px; transition: width .4s ease; }
.dash-grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 14px; }
@media (max-width: 900px) { .dash-grid { grid-template-columns: 1fr; } }
.pane { padding: 20px; }
.pane h3 { margin: 0 0 14px; font-size: 15px; }
.chart { height: 260px; }
.recent-list { display: flex; flex-direction: column; gap: 8px; }
.recent-item { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 7px 10px; background: #fafaff; border-radius: 9px; }
.recent-item .num { font-weight: 600; }
.recent-item .time { font-size: 11.5px; }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>