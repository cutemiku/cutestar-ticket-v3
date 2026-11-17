import { createRouter, createWebHistory } from 'vue-router';

const routes = [
  { path: '/', name: 'dashboard', component: () => import('./views/Dashboard.vue'), meta: { title: '概览' } },
  { path: '/events', name: 'events', component: () => import('./views/Events.vue'), meta: { title: '活动管理' } },
  { path: '/tickets', name: 'tickets', component: () => import('./views/Tickets.vue'), meta: { title: '门票管理' } },
  { path: '/ticket-requests', name: 'ticket-requests', component: () => import('./views/TicketRequests.vue'), meta: { title: '发券审批' } },
  { path: '/import', name: 'import', component: () => import('./views/Import.vue'), meta: { title: '旧票导入' } },
  { path: '/cn', name: 'cn', component: () => import('./views/Cn.vue'), meta: { title: '圈名管理' } },
  { path: '/logs', name: 'logs', component: () => import('./views/Logs.vue'), meta: { title: '检票日志' } },
  { path: '/keys', name: 'keys', component: () => import('./views/Keys.vue'), meta: { title: '设备密钥' } },
  { path: '/users', name: 'users', component: () => import('./views/Users.vue'), meta: { title: '账号管理' } },
  { path: '/settings', name: 'settings', component: () => import('./views/Settings.vue'), meta: { title: '设置' } },
];

export const router = createRouter({
  history: createWebHistory('/admin'),
  routes,
});