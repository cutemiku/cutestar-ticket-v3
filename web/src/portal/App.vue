<template>
  <div class="portal">
    <header class="hero">
      <div class="nova-logo">
        <span class="mark">✦</span>
        <span class="name">星萌票务<small>NOVA</small></span>
      </div>
      <h1>漫展票务，一站搞定</h1>
    </header>

    <main class="entries">
      <a class="entry" href="/admin">
        <span class="icon" style="--c:#6d5ae0">🗂️</span>
        <span class="t">管理后台</span>
        <span class="d">创建活动</span>
      </a>
      <a class="entry" href="/sell">
        <span class="icon" style="--c:#3b82f6">🎟️</span>
        <span class="t">售票端</span>
        <span class="d">扫码售票</span>
      </a>
      <a class="entry" href="/check/pc">
        <span class="icon terminal-icon" style="--c:#22c55e" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg></span>
        <span class="t">PC 检票台</span>
        <span class="d">双区核验 · 固定结果</span>
      </a>
      <a class="entry" href="/check/mobile">
        <span class="icon" style="--c:#22c55e">📷</span>
        <span class="t">手机检票</span>
        <span class="d">相机扫码 · 全屏提示</span>
      </a>
      <a class="entry" href="/cn">
        <span class="icon" style="--c:#d946ef">✨</span>
        <span class="t">圈名登记</span>
        <span class="d">游客自助 · 无需登录</span>
      </a>
      <a class="entry wide" href="https://www.tianyiclub.xyz" target="_blank" rel="noopener">
        <span class="icon" style="--c:#f59e0b">🌐</span>
        <span class="t">社团官网</span>
        <span class="d">萌星球动漫社</span>
      </a>
      <a class="entry wide" href="https://www.tianyiclub.xyz" style="--c:#565d80">
        <span class="icon">🚧</span>
        <span class="t">敬请期待</span>
        <span class="d">前面的区域以后再来探索吧!</span>
      </a>
    </main>

    <footer class="foot muted">
      萌星球动漫社 2017-2027
    </footer>
  </div>
</template>

<style scoped>
.portal {
  min-height: 100vh;
  display: flex; flex-direction: column; align-items: center;
  padding: 48px 20px 24px;
  background:
    radial-gradient(900px 420px at 15% -10%, rgba(109, 90, 224, .28), transparent 60%),
    radial-gradient(800px 420px at 90% 0%, rgba(217, 70, 239, .18), transparent 55%),
    #0b0e1a;
  color: #eef0ff;
}
.hero { text-align: center; margin-bottom: 40px; }
.hero .nova-logo { justify-content: center; }
.hero .name { color: #eef0ff; font-size: 20px; }
.hero .name small { color: #8b91b5; }
.hero h1 {
  font-size: clamp(26px, 5vw, 40px);
  margin: 26px 0 10px;
  background: linear-gradient(90deg, #c4b5fd, #f0abfc);
  -webkit-background-clip: text; background-clip: text; color: transparent;
}
.hero p { color: #8b91b5; margin: 0; font-size: 14px; }
.entries {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
  width: 100%; max-width: 960px;
}
.entry.wide { grid-column: span 2; }
@media (max-width: 860px) {
  .entries { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 480px) {
  .entries { grid-template-columns: 1fr; }
  .entry.wide { grid-column: span 1; }
}
.entry.placeholder { cursor: default; opacity: .75; }
.entry.placeholder:hover { transform: none; border-color: #232849; box-shadow: none; }
.entry {
  display: flex; flex-direction: column; gap: 6px;
  padding: 24px 22px;
  background: rgba(20, 24, 48, .8);
  border: 1px solid #232849;
  border-radius: 16px;
  text-decoration: none; color: inherit;
  transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease;
}
.entry:hover {
  transform: translateY(-3px);
  border-color: var(--c);
  box-shadow: 0 12px 32px rgba(0, 0, 0, .35);
}
.entry .icon {
  width: 46px; height: 46px;
  display: flex; align-items: center; justify-content: center;
  font-size: 22px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--c) 18%, transparent);
  margin-bottom: 8px;
}
.terminal-icon svg { width: 25px; height: 25px; fill: none; stroke: currentColor; stroke-width: 1.7; }
.entry .t { font-size: 28px; font-weight: 700; }
.entry .d { font-size: 16px; color: #8b91b5; }
.foot { margin-top: auto; padding-top: 40px; font-size: 12px; color: #565d80; text-align: center; }
</style>