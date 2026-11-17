import successUrl from './assets/sounds/success.wav';
import warningUrl from './assets/sounds/warning.wav';
import errorUrl from './assets/sounds/error.wav';

const cache = {};
function load(url) {
  if (!cache[url]) {
    const a = new Audio(url);
    a.preload = 'auto';
    cache[url] = a;
  }
  return cache[url];
}

// 播放提示音（复用旧版音效）。浏览器自动播放策略要求先有用户交互，
// 终端页面在首次点击/扫码时解锁音频。
export function playSound(kind) {
  const url = kind === 'success' ? successUrl : kind === 'warning' ? warningUrl : errorUrl;
  try {
    const a = load(url);
    a.currentTime = 0;
    a.play().catch(() => {});
  } catch { /* 忽略音频错误 */ }
}

export function unlockAudio() {
  for (const url of [successUrl, warningUrl, errorUrl]) {
    const a = load(url);
    a.play().then(() => { a.pause(); a.currentTime = 0; }).catch(() => {});
  }
}