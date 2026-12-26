// A link to a part of the page glides there, the same way in every browser. Safari's own smooth
// scroll takes 0.2 s whatever the distance: over a page this long, that is still a jump.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
let frame = 0;

/** Slow at the start, then a long landing. */
const ease = (t) => {
  const k = t ** 0.7;
  return k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
};

const stop = () => cancelAnimationFrame(frame);

function glide(target) {
  const padding = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  // Read again at every frame: an example that starts on the way may change its height a little.
  const there = () => Math.max(0, Math.min(target.getBoundingClientRect().top + scrollY - padding, root.scrollHeight - innerHeight));
  const from = scrollY;
  const ms = Math.max(350, Math.min(15 * Math.sqrt(Math.abs(there() - from)), 1000));
  let last = performance.now();
  let gone = 0;
  const step = (now) => {
    // A frame that comes late slows the glide down: it never makes it leap.
    gone += Math.max(0, Math.min(now - last, 34));
    last = now;
    const t = Math.min(gone / ms, 1);
    scrollTo(0, from + (there() - from) * ease(t));
    if (t < 1) frame = requestAnimationFrame(step);
    // The browser lands: the target is `:target`, and Tab goes on from there.
    else location.replace(`#${target.id}`);
  };
  frame = requestAnimationFrame(step);
}

/** Has the page's links to its own parts glide. `chosen(target)` is told of each as it starts. */
export function glideLinks(chosen) {
  // After the listeners of the page's examples, which keep some of these clicks for themselves.
  addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href^="#"]');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    chosen(target);
    // The link that skips the menus is for the keyboard: it goes at once, as with reduced motion.
    if (still.matches || link.matches('.skip')) return;
    event.preventDefault();
    stop();
    // Now, not on landing: Back returns to where the reader was.
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    glide(target);
  });
  // The reader's own scroll wins.
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'popstate']) addEventListener(type, stop, { passive: true });
}
