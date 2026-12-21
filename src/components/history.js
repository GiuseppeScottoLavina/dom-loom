import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';

class HistoryOwner {
  constructor() { this.clients = new Set(); }
  step() { return false; }
  emit() {}
  dispose() {
    for (const client of this.clients) client.dispose();
  }
}

defineComponent('historyOwner', HistoryOwner, 81);

// Explicit, local visual checkpoints. No timer captures content, no DOM state
// is restored. The caller displays frames in a separate, noninteractive canvas.
export function createHistory(stage) {
  const owner = stage.behavior('historyOwner');
  if (!owner || !stage.isConnected) throw new Error('Connect a non-page loom-stage before creating history');
  const frames = [];
  let generation = 0, bytes = 0, timer, pending = false, disposed = false;
  const limit = 16 * 1024 * 1024;
  const sensitive = () => stage.matches('[private]') ||
    stage.source.querySelector('input, textarea, select, [contenteditable], [private], iframe, video');
  function drop() {
    const { image } = frames.shift();
    bytes -= image.width * image.height * 4;
    image.width = image.height = 0;
  }
  function clear() {
    generation++;
    clearTimeout(timer);
    while (frames.length) drop();
  }
  function expire() {
    clearTimeout(timer);
    const now = performance.now();
    while (frames.length && frames[0].until <= now) drop();
    if (frames.length) timer = setTimeout(expire, Math.ceil(frames[0].until - now));
  }
  const size = () => [stage.clientWidth, stage.clientHeight].join('/');
  let previous = size();
  const resize = new ResizeObserver(() => {
    if (previous !== size()) clear();
    previous = size();
  });
  resize.observe(stage);
  const changes = new MutationObserver(() => {
    if (!stage.isConnected || !stage.gpu || sensitive()) clear();
  });
  changes.observe(stage, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['private', 'contenteditable', 'data-renderer'] });
  const visibility = () => { if (document.hidden) clear(); };
  document.addEventListener('visibilitychange', visibility);
  const api = {
    get length() { return frames.length; },
    get bytes() { return bytes; },
    async capture() {
      const canvas = stage.querySelector(':scope > canvas');
      if (disposed || pending || !stage.isConnected || !stage.gpu || document.hidden || sensitive() ||
          !canvas || canvas.width * canvas.height * 4 > limit) return false;
      const token = generation;
      pending = true;
      try {
        const image = await stage._still();
        if (!image) return false;
        const cost = image.width * image.height * 4;
        if (token !== generation || !stage.isConnected || !stage.gpu || sensitive() || cost > limit || !cost) {
          image.width = image.height = 0;
          return false;
        }
        while (frames.length >= 8 || bytes + cost > limit) drop();
        bytes += cost;
        frames.push({ image, until: performance.now() + 15000 });
        expire();
        return true;
      } finally { pending = false; }
    },
    show(canvas, age = 0) {
      expire();
      const f = frames[frames.length - age - 1];
      if (!f || !stage.isConnected || !stage.gpu || sensitive() || stage.contains(canvas)) return false;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(f.image, 0, 0, canvas.width, canvas.height);
      return true;
    },
    clear,
    dispose() {
      if (disposed) return;
      owner.clients.delete(api);
      disposed = true;
      clear();
      resize.disconnect();
      changes.disconnect();
      document.removeEventListener('visibilitychange', visibility);
    },
  };
  owner.clients.add(api);
  return api;
}
