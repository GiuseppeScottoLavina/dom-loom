// The suggestions beside each panel tick themselves when you do them. This listens to the
// page's own events; the few things that end later call tried() from demo.js.
const $ = (selector) => document.querySelector(selector);
const items = new Map([...document.querySelectorAll('[data-try]')].map((li) => [li.dataset.try, li]));
const lists = [...document.querySelectorAll('.try')];
const total = $('#tried');
const touch = matchMedia('(hover: none)');
// The effect first, then the tick.
const BEAT = 450;

const shown = (li) => getComputedStyle(li).display !== 'none';

function count() {
  let done = 0, all = 0;
  for (const list of lists) {
    const visible = [...list.children].filter(shown);
    const ticked = visible.filter((li) => 'done' in li.dataset).length;
    const text = `${ticked} / ${visible.length}`;
    const out = list.previousElementSibling.querySelector('.try-count');
    if (out.textContent !== text) out.textContent = text;
    done += ticked;
    all += visible.length;
  }
  total.textContent = !done ? '' : done < all ? `You have tried ${done} of ${all}.` : `All ${all} tried. It is all plain HTML underneath.`;
}

export function tried(name) {
  const li = items.get(name);
  if (!li || li.dataset.done !== undefined) return;
  setTimeout(() => {
    if ('done' in li.dataset) return;
    li.dataset.done = '';
    const said = document.createElement('span');
    said.className = 'for-readers';
    said.textContent = 'Done: ';
    li.prepend(said);
    count();
  }, BEAT);
}

const on = (selector, type, act, options) => $(selector).addEventListener(type, act, options);

// Loadout
const callsign = $('[name=callsign]');
callsign.addEventListener('input', () => { if (callsign.value.length > 2) tried('type'); });
callsign.addEventListener('invalid', () => { if (callsign.validity.valueMissing) tried('empty'); });
on('#loadout-form', 'change', ({ target }) => {
  if (target.name === 'role') tried('role');
  if (target.name === 'altitude') tried('altitude');
});
on('#loadout-form', 'submit', () => tried('hold'));
on('#loadout-form', 'keyup', (e) => { if (e.key === 'Tab') tried('tab'); });

// Ops
let hits = [];
on('#hit', 'click', () => {
  tried('hit');
  hits = [...hits.filter((at) => performance.now() - at < 2500), performance.now()];
  if (hits.length > 2) tried('heat');
});
const tabs = $('#ops [role=tablist]');
let arrow = false;
tabs.addEventListener('keydown', (e) => { arrow = e.key.startsWith('Arrow'); });
tabs.addEventListener('pointerdown', () => { arrow = false; });
new MutationObserver(() => {
  if (arrow || touch.matches) tried('tabs');
  if ($('#tab-intel').getAttribute('aria-selected') === 'true') tried('intel');
}).observe(tabs, { subtree: true, attributeFilter: ['aria-selected'] });

const ops = $('#ops');
let plain = false;
new MutationObserver(() => {
  if (ops.hasAttribute('static')) plain = true;
  else if (plain && ops.dataset.renderer === 'webgpu') tried('html');
}).observe(ops, { attributeFilter: ['static', 'data-renderer'] });

// Roster
const health = $('#roster-table th:last-child');
let sorts = 0;
on('#roster-table', 'loom-sort', ({ detail }) => {
  if (detail.header === health && ++sorts > 1) tried('sort');
});
on('#roster-table', 'keydown', (e) => { if (e.key === 'Enter' && e.target.closest('th')) tried('header'); });
on('.pages', 'click', (e) => { if (e.target.closest('[data-page="2"]')) tried('page'); });

// Supply
const tags = $('#tags');
new MutationObserver((records) => {
  if (records.some((r) => [...r.addedNodes].some((n) => n.matches?.('[removable]')))) tried('add');
}).observe(tags, { childList: true });
tags.addEventListener('loom-remove', () => tried('remove'));
on('#req-form', 'click', (e) => { if (e.target.closest('[aria-controls=crates][data-step="1"]')) tried('crates'); });
on('[name=exfil]', 'input', () => tried('exfil'));
on('[name=intel]', 'change', (e) => { if (e.target.files.length) tried('file'); });

// Comms
on('#ping', 'click', () => setTimeout(tried, 900, 'ping'));
on('#breach', 'click', () => tried('alarm'));

// Archive
const strip = $('#ops-strip');
strip.addEventListener('click', (e) => { if (e.target.closest('.replay')) tried('replay'); });
for (const lens of document.querySelectorAll('.strip-lens')) lens.addEventListener('click', () => tried('arrows'));
let from = null; // where a finger took the strip
strip.addEventListener('touchstart', () => { from = strip.scrollLeft; }, { passive: true });
strip.addEventListener('scroll', () => { if (from !== null && Math.abs(strip.scrollLeft - from) > 40) tried('swipe'); }, { passive: true });
strip.addEventListener('scrollend', () => { from = null; });
let held = null; // where the mouse did: each step of its drag has a scrollend of its own
strip.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') held = strip.scrollLeft; });
addEventListener('pointerup', () => {
  if (held !== null && Math.abs(strip.scrollLeft - held) > 40) tried('swipe');
  held = null;
}, { capture: true });
const bar = $('#archive [split] > hr');
new MutationObserver(() => {
  const at = Number(bar.getAttribute('aria-valuenow'));
  if (at <= 25 || at >= 75) tried('split');
}).observe(bar, { attributeFilter: ['aria-valuenow'] });

touch.addEventListener('change', count);
count();
