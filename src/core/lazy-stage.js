// Share observation across all pending stages, including stages in scroll containers.
const documents = new WeakMap();
const QUIET_MS = 120;
const START_GAP_MS = 120;
// How long a start on screen may keep those out of sight waiting.
const FIRST_MS = 3000;

// The stages that are starting, by document, each with the time it began.
const starting = new WeakMap();

/** A stage is starting until `done` settles: while it is on screen, the lazy ones out of sight wait for it. */
export function noteStart(stage, done) {
  const doc = stage.ownerDocument;
  if (!doc) return;
  const running = starting.get(doc) ?? new Map();
  starting.set(doc, running);
  running.set(stage, doc.defaultView?.performance.now() ?? 0);
  const over = () => {
    running.delete(stage);
    documents.get(doc)?.look();
  };
  done.then(over, over);
}

function queueFor(doc) {
  let queue = documents.get(doc);
  if (queue) return queue;
  const win = doc.defaultView;
  const starts = new Map();
  const nearby = new Set();
  let lastScroll = -Infinity;
  let lastStart = -Infinity;
  let ranked = [];
  let timer = null;

  function update(entries) {
    for (const entry of entries) {
      if (!starts.has(entry.target)) continue;
      if (entry.isIntersecting) {
        if (!nearby.has(entry.target)) ranked = [];
        nearby.add(entry.target);
      } else nearby.delete(entry.target);
    }
  }

  // Live rectangles, read together: IO rectangles can be from before the scroll.
  function measure(stages) {
    const w = win.innerWidth;
    const h = win.innerHeight;
    return stages.map(stage => {
      const r = stage.getBoundingClientRect();
      const visible = r.right > 0 && r.left < w && r.bottom > 0 && r.top < h;
      const x = (r.left + r.right - w) / 2;
      const y = (r.top + r.bottom - h) / 2;
      return { stage, visible, distance: x * x + y * y };
    });
  }

  // The next one to start, nearest first; none while those nearby wait for the page stage around
  // them. While the page scrolls only stages out of sight start: one on screen would change from
  // HTML to canvas under the eyes, so it waits for the scroll to pause.
  function nextStage(quiet) {
    const ready = [...nearby].filter(stage => !stage._held);
    if (!quiet) {
      const hidden = measure(ready).filter(c => !c.visible).sort((a, b) => a.distance - b.distance);
      return hidden[0]?.stage;
    }
    if (ready.length < 2) return ready[0];
    ranked = ranked.filter(stage => ready.includes(stage));
    if (!ranked.length) {
      // Once after the scroll settles, before any enhancement changes layout.
      const candidates = measure(ready);
      candidates.sort((a, b) => Number(b.visible) - Number(a.visible) || a.distance - b.distance);
      ranked = candidates.map(c => c.stage);
    }
    return ranked.shift();
  }

  // The stage on screen comes first: started next to it, one out of sight took the main thread from
  // it (Safari on an iPad Pro: 150 ms more before its first picture).
  function firstWait(stage, now) {
    const running = [...starting.get(doc) ?? []].filter(([other, at]) => other !== stage && now < at + FIRST_MS);
    if (!running.length) return 0;
    const [next, ...others] = measure([stage, ...running.map(([other]) => other)]);
    if (next.visible) return 0;
    return Math.max(0, ...others.map((other, i) => (other.visible ? running[i][1] + FIRST_MS - now : 0)));
  }

  function arm(delay) {
    if (timer !== null) return;
    timer = win.setTimeout(() => {
      timer = null;
      update(observer.takeRecords());
      flush();
    }, Math.ceil(delay));
  }

  function flush() {
    if (!nearby.size) {
      ranked = [];
      win.clearTimeout(timer);
      timer = null;
      return;
    }
    const now = win.performance.now();
    if (now < lastStart + START_GAP_MS) {
      arm(lastStart + START_GAP_MS - now);
      return;
    }
    const quiet = now >= lastScroll + QUIET_MS;
    const stage = nextStage(quiet);
    const wait = stage ? firstWait(stage, now) : 0;
    if (wait) {
      ranked = [];
      arm(wait);
      return;
    }
    if (stage) starts.get(stage)();
    else if (!quiet) {
      arm(lastScroll + QUIET_MS - now);
      return;
    }
    if (nearby.size) arm(START_GAP_MS);
  }

  const observer = new win.IntersectionObserver(entries => {
    update(entries);
    flush();
  // Three screens ahead and behind, out of sight even while the page scrolls: a stage is ready
  // before it is seen, so its line of light crosses it as it comes in, even after a flick.
  // Across, 240 px.
  }, { rootMargin: '300% 240px' });
  const onScroll = () => {
    lastScroll = win.performance.now();
    ranked.length = 0;
  };
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });

  queue = {
    add(stage, start) {
      starts.set(stage, start);
      observer.observe(stage);
    },
    // A start is over: whoever waited for it need not wait for the timer.
    look() {
      win.clearTimeout(timer);
      timer = null;
      flush();
    },
    started() { lastStart = win.performance.now(); },
    remove(stage) {
      starts.delete(stage);
      nearby.delete(stage);
      observer.unobserve(stage);
      if (!nearby.size) {
        ranked = [];
        win.clearTimeout(timer);
        timer = null;
      }
      if (!starts.size) {
        observer.disconnect();
        doc.removeEventListener('scroll', onScroll, true);
        documents.delete(doc);
      }
    },
  };
  documents.set(doc, queue);
  return queue;
}

/** The page has a long frame of its own now: the next start waits, as it does after another one. */
export function putOffStarts(doc) {
  documents.get(doc)?.started();
}

/** Schedule automatic enhancement and return the same immediate start used by input and ready. */
export function scheduleLazyStage(stage, start, connectionSignal) {
  if (connectionSignal.aborted) return () => {};
  const queue = queueFor(stage.ownerDocument);
  let waiting = true;
  function cancel() {
    if (!waiting) return;
    waiting = false;
    queue.remove(stage);
    stage.removeEventListener('focusin', onInput, true);
    stage.removeEventListener('pointerdown', onInput, true);
    connectionSignal.removeEventListener('abort', cancel);
  }
  function startNow() {
    if (!waiting) return;
    queue.started();
    cancel();
    start();
  }
  // In a view that is turning it waits all the same (see _held): its content is live HTML, and takes
  // the press. A canvas that started there stayed empty in WebKit after the turn too.
  function onInput() {
    if (!stage._held) startNow();
  }
  connectionSignal.addEventListener('abort', cancel, { once: true });
  stage.addEventListener('focusin', onInput, true);
  stage.addEventListener('pointerdown', onInput, { capture: true, passive: true });
  queue.add(stage, startNow);
  return startNow;
}
