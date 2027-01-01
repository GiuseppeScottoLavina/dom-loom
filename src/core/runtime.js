// Loads the polyfill (only where it has to run) and its effects host, once per page,
// when a stage first asks for them. On a browser with its own HTML-in-Canvas the
// polyfill's core is never downloaded: the loader decides first.
let pending = null;
let loadedMode = null;

/** The mode of the loaded runtime ('polyfill', 'native', ...), or null before it has loaded. */
export function runtimeMode() {
  return loadedMode;
}

let refused = () => {};
/** @internal What to call when the page's policy refuses the polyfill's pictures, with the error. */
export function onRefused(tell) {
  refused = tell;
}

/**
 * The polyfill draws from `data:` images. Where the page's Content-Security-Policy refuses them a
 * stage has no picture, and would count as drawn all the same: at the first refusal the stages go
 * back to plain HTML, and no other one starts. (One that was starting is told by its own.)
 */
function watchPolicy() {
  let error = null;
  document.addEventListener('securitypolicyviolation', (e) => {
    if (e.disposition !== 'enforce' || e.effectiveDirective !== 'img-src' || !e.blockedURI.startsWith('data')) return;
    if (!error) {
      error = new Error("The page's Content-Security-Policy refuses data: images, which DomLoom draws from: add data: to img-src");
      pending = Promise.reject(error);
      pending.catch(() => {});
    }
    refused(error);
  });
}

export function loadRuntime() {
  pending ??= (async () => {
    const [{ load }, effects] = await Promise.all([
      import('@giuseppe-scotto-lavina/html-in-canvas-polyfill/loader'),
      import('@giuseppe-scotto-lavina/html-in-canvas-polyfill/effects'),
    ]);
    const loaded = await load();
    if (loaded.status === 'error' || loaded.status === 'refused') {
      throw loaded.error ?? new Error(loaded.reason ?? `HTML-in-Canvas is not available (${loaded.status})`);
    }
    loadedMode = loaded.mode ?? loaded.status;
    if (!String(loadedMode).startsWith('native')) watchPolicy();
    return {
      api: effects.installEffects(),
      mode: loadedMode,
      definePlugin: effects.definePlugin,
      NO_TARGET: effects.NO_TARGET,
    };
  })().catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}

let device = null;
let requesting = null;
/** How long an adapter and a device may take to come (ms): some browsers never answer. */
const DEVICE_MS = 5000;

/** @internal The device as it is now: null before a stage has asked for it, and after a loss. */
export function presentDevice() {
  return device;
}

/**
 * The page's one GPUDevice, shared by every stage (one device per stage costs memory
 * and, on some GPUs, stability). Hosts call this again after a device loss: a new
 * device is requested then.
 */
export function sharedDevice() {
  if (device) return device;
  if (requesting) return requesting;
  const asked = (async () => {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('No WebGPU adapter');
    const next = await adapter.requestDevice();
    next.lost.then(() => {
      if (device === next) device = null;
    });
    device = next;
    return next;
  })();
  let timer = 0;
  const late = new Promise((_, reject) => (timer = setTimeout(reject, DEVICE_MS, new Error('WebGPU did not answer'))));
  requesting = Promise.race([asked, late]).finally(() => {
    clearTimeout(timer);
    requesting = null;
  });
  return requesting;
}
