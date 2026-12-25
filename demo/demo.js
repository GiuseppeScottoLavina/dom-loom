import './fonts.css';
import '../src/loom.css';
import './demo.css';
import '../src/index.js';
import { transfer } from '../src/components/transport.js';
import '../src/components/organic.js';
import '../src/components/glass.js';
import '../src/components/magnetic.js';
import { scorch } from '../src/components/material.js';
import '../src/components/portal.js';
import { audio } from '../src/core/audio.js';
import { tried } from './tries.js';

const stage = document.querySelector('#loadout');
const form = document.querySelector('#loadout-form');
const receipt = document.querySelector('[data-view=receipt]');
const altitude = form.elements.altitude;
const altitudeOut = document.querySelector('#altitude-out');
const status = document.querySelector('#status');
const soundButton = document.querySelector('#sound');
const clockText = document.querySelector('#clock').firstChild;

const metres = (value) => `${Number(value).toLocaleString('en-US')} m`;
altitude.addEventListener('input', () => {
  altitudeOut.value = metres(altitude.value);
});
form.addEventListener('reset', () => {
  setTimeout(() => (altitudeOut.value = metres(altitude.value)));
});

soundButton.addEventListener('click', () => {
  const on = !stage.hasAttribute('sound');
  for (const panel of document.querySelectorAll('loom-stage')) panel.toggleAttribute('sound', on);
  if (on) audio();
  soundButton.setAttribute('aria-pressed', String(on));
  soundButton.textContent = on ? 'Sound on' : 'Sound off';
});

stage.ready.then((renderer) => {
  status.textContent = renderer === 'webgpu'
    ? `WebGPU compositor · ${stage.dataset.mode === 'native' ? 'native HTML-in-Canvas' : 'polyfill'}`
    : 'Plain DOM · no WebGPU here';
  status.dataset.state = renderer;
});

let ticking = 0;
let startedAt = null;
const canObserveClock = typeof IntersectionObserver === 'function';
let clockVisible = !canObserveClock;
function updateClock() {
  const tenths = Math.floor((performance.now() - startedAt) / 100);
  const minutes = String(Math.floor(tenths / 600)).padStart(2, '0');
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, '0');
  clockText.data = `T+${minutes}:${seconds}.${tenths % 10}`;
}
function syncClock() {
  clearInterval(ticking);
  if (startedAt !== null && clockVisible && !document.hidden) {
    updateClock();
    ticking = setInterval(updateClock, 100);
  }
}
if (canObserveClock) {
  new IntersectionObserver(([entry]) => {
    clockVisible = entry.isIntersecting;
    syncClock();
  }).observe(stage);
}
document.addEventListener('visibilitychange', syncClock);

function show(view) {
  const toReceipt = view === receipt;
  form.inert = toReceipt;
  receipt.inert = !toReceipt;
  startedAt = toReceipt ? performance.now() : null;
  syncClock();
}

// Each role has its insignia. Choosing another one, the old silhouette flows into the new.
const insignia = document.querySelector('#insignia');
const emblems = {
  Scout: 'M32 14C46 14 58 32 58 32S46 50 32 50 6 32 6 32 18 14 32 14ZM32 23a9 9 0 1 0 .01 0Z',
  Breacher: 'M32 5 55 13V30C55 44 45 54 32 59 19 54 9 44 9 30V13Z',
  Medic: 'M24 7H40V24H57V40H40V57H24V40H7V24H24Z',
  Engineer: 'M52.9 27 60.6 27.5V36.5L52.9 37 50.3 43.2 55.5 49 49 55.5 43.2 50.3 37 52.9 36.5 60.6H27.5L27 52.9 20.8 50.3 15 55.5 8.5 49 13.7 43.2 11.1 37 3.4 36.5V27.5L11.1 27 13.7 20.8 8.5 15 15 8.5 20.8 13.7 27 11.1 27.5 3.4H36.5L37 11.1 43.2 13.7 49 8.5 55.5 15 50.3 20.8ZM32 23a9 9 0 1 0 .01 0Z',
};
const showRole = (role) => insignia.querySelector('path').setAttribute('d', emblems[role] ?? emblems.Scout);
form.addEventListener('change', (event) => {
  if (event.target.name !== 'role') return;
  stage.transition(() => showRole(event.target.value), { scope: insignia, style: 'organic' });
});
form.addEventListener('reset', () => requestAnimationFrame(() => showRole(form.elements.role.value)));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const out = (name) => receipt.querySelector(`[data-out=${name}]`);
  out('callsign').textContent = data.get('callsign');
  out('role').textContent = data.get('role');
  out('altitude').textContent = metres(data.get('altitude'));
  out('nv').textContent = data.has('nv') ? 'On' : 'Off';
  out('comms').textContent = data.has('comms') ? 'Silent' : 'Open';
  // The chosen role's segment flies into the readout.
  for (const label of form.querySelectorAll('.segments label')) {
    label.style.viewTransitionName = label.querySelector('input').checked ? 'role' : '';
  }
  await stage.transition(() => show(receipt));
  if (!receipt.inert) receipt.querySelector('#receipt-title').focus({ preventScroll: true });
});

document.querySelector('#edit').addEventListener('click', async () => {
  await stage.transition(() => show(form));
  if (!form.inert) form.elements.callsign.focus({ preventScroll: true });
});

/* ------------------------------------------------------------- ops panel */
const hull = document.querySelector('#hull');
const shield = document.querySelector('#shield');
const uplink = document.querySelector('#uplink');
const hullOut = document.querySelector('#hull-out');
const shieldOut = document.querySelector('#shield-out');
const uplinkOut = document.querySelector('#uplink-out');
const linkButton = document.querySelector('#link');

const showVitals = () => {
  hullOut.value = `${Math.round(hull.value)} / 100`;
  shieldOut.value = `${shield.value} / 5`;
};
const between = (a, b) => a + Math.random() * (b - a);

document.querySelector('#hit').addEventListener('click', () => {
  // The shield takes a cell first; with no cells left, the hull takes it all.
  const before = hull.value;
  if (shield.value > 0) {
    shield.value -= 1;
    hull.value = Math.max(0, hull.value - Math.round(between(4, 8)));
  } else {
    hull.value = Math.max(0, hull.value - Math.round(between(16, 26)));
  }
  // What reaches the hull heats it: a flash where the bar now ends, and the whole bar warms.
  // Hits close together add up; far apart, it cools in between.
  scorch(hull, { at: hull.value / hull.max, amount: (before - hull.value) / 20 });
  showVitals();
});

document.querySelector('#patch').addEventListener('click', () => {
  hull.value = Math.min(100, hull.value + 15);
  shield.value = Math.min(5, shield.value + 1);
  showVitals();
});

linkButton.addEventListener('click', () => {
  linkButton.disabled = true;
  uplink.removeAttribute('value');
  uplinkOut.value = 'Handshake…';
  setTimeout(() => {
    uplink.value = 0;
    let done = 0;
    const step = () => {
      done = Math.min(100, done + Math.round(between(5, 14)));
      uplink.value = done;
      uplinkOut.value = done < 100 ? `${done} %` : 'Linked · 2.4 MB';
      if (done === 100) tried('uplink');
      if (done < 100) setTimeout(step, between(110, 260));
      else linkButton.disabled = false;
    };
    step();
  }, 1100);
});

/* ---------------------------------------------------------- roster panel */
const roster = document.querySelector('#roster');
const table = document.querySelector('#roster-table');
const pages = document.querySelector('.pages');
const PER_PAGE = 6;
let page = 1;

function paginate() {
  [...table.tBodies[0].rows].forEach((row, i) => {
    row.hidden = Math.floor(i / PER_PAGE) + 1 !== page;
  });
  for (const button of pages.querySelectorAll('button')) {
    if (Number(button.dataset.page) === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
paginate();
// Sorting reorders every row; keep the same page in view.
table.addEventListener('loom-sorted', paginate);

pages.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-page]');
  if (!button) return;
  const next = Number(button.dataset.page);
  if (next === page) return;
  const direction = next > page ? 1 : -1;
  page = next;
  roster.transition(paginate, { scope: table.tBodies[0], direction });
});

/* The mission phase stepper in the ops panel. */
const steps = [...document.querySelectorAll('.steps li')];
document.querySelector('#advance').addEventListener('click', () => {
  const i = steps.findIndex((li) => li.getAttribute('aria-current') === 'step');
  steps[i].removeAttribute('aria-current');
  steps[(i + 1) % steps.length].setAttribute('aria-current', 'step');
});

/* --------------------------------------------------- the install command */
for (const button of document.querySelectorAll('[data-copy]')) {
  let back = 0;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = 'Copied';
    } catch {
      // No clipboard here (a page without HTTPS): select the command, ready to be copied.
      getSelection().selectAllChildren(button.previousElementSibling);
      button.textContent = 'Selected';
    }
    clearTimeout(back);
    back = setTimeout(() => { button.textContent = 'Copy'; }, 1800);
  });
}

/* ----------------------------------------------------- requisition panel */
const reqForm = document.querySelector('#req-form');
const windowOut = document.querySelector('#window-out');
const hour = (h) => `${String(h).padStart(2, '0')}:00`;
reqForm.addEventListener('input', (event) => {
  if (event.target.closest('[interval]')) {
    windowOut.value = `${hour(reqForm.elements.from.value)} – ${hour(reqForm.elements.to.value)}`;
  }
});
reqForm.addEventListener('submit', (event) => event.preventDefault());

const tags = document.querySelector('#tags');
const tagInput = document.querySelector('#tag-input');
const tagHint = tagInput.placeholder;
tagInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const text = tagInput.value.trim();
  if (!text) return;
  const li = document.createElement('li');
  li.setAttribute('removable', '');
  li.textContent = text;
  // The letters you typed leave the field and become the chip. The flight starts from
  // the picture already on the GPU, before the field empties and the list grows.
  // The words of the empty field come back once the letters have left it.
  transfer(tagInput, li, { duration: 950 });
  tagInput.placeholder = '';
  setTimeout(() => (tagInput.placeholder = tagHint), 450);
  tags.append(li);
  tagInput.value = '';
});

const filesOut = document.querySelector('#files-out');
reqForm.elements.intel.addEventListener('change', (event) => {
  const files = [...event.target.files];
  filesOut.value = files.length ? `${files.length} file${files.length > 1 ? 's' : ''}: ${files.map((f) => f.name).join(', ')}` : 'No files yet';
});

/* ----------------------------------------------------------- comms panel */
const comms = document.querySelector('#comms');
const toastList = comms.querySelector('[toasts]');
const unread = document.querySelector('#unread');
const alarm = document.querySelector('#alarm');
const signal = document.querySelector('#signal');
const signalOut = document.querySelector('#signal-out');
const ring = document.querySelector('#decrypt-ring');
const decryptOut = document.querySelector('#decrypt-out');
const intercept = document.querySelector('#intercept');
const decryptButton = document.querySelector('#decrypt');

function toast(text, tone) {
  const li = document.createElement('li');
  li.textContent = text;
  if (tone) li.dataset.tone = tone;
  toastList.append(li);
}

const replies = ['Nightjar: copy that.', 'Kestrel: on the roof, two minutes.', 'Moth: medkits stocked.', 'Grackle: dish is aligned.'];
let replyIndex = 0;
document.querySelector('#ping').addEventListener('click', () => {
  toast('Ping sent to Squad 04');
  setTimeout(() => {
    toast(replies[replyIndex++ % replies.length]);
    unread.textContent = String(Number(unread.textContent) + 1);
  }, 900);
});

const breaches = ['Hull breach on deck 2. Seal the bulkheads.', 'Drone swarm over the relay. Take cover.', 'Comms jammed on channel 4. Switch to 7.'];
let breachIndex = 0;
document.querySelector('#breach').addEventListener('click', () => {
  alarm.textContent = breaches[breachIndex++ % breaches.length];
  alarm.hidden = false;
  signal.value = Math.max(0, signal.value - 1);
  signalOut.value = `${signal.value} / 5`;
  if (signal.value === 0) setTimeout(() => {
    signal.value = 4;
    signalOut.value = '4 / 5';
    toast('Signal restored', 'good');
  }, 2500);
});

decryptButton.addEventListener('click', () => {
  decryptButton.disabled = true;
  ring.removeAttribute('value');
  decryptOut.value = 'Working';
  intercept.setAttribute('aria-busy', 'true');
  setTimeout(() => {
    intercept.innerHTML = `<h3>Intercept 0412</h3>
      <p>"Courier moved to the freight lift. Two guards, no drones."</p>
      <p>Rail yard · 04:12 · 92 % sure</p>`;
    intercept.setAttribute('aria-busy', 'false');
    ring.value = 100;
    decryptOut.value = 'Done';
    decryptButton.disabled = false;
    toast('Intercept 0412 decrypted', 'good');
    tried('decrypt');
  }, 1600);
});

/* --------------------------------------------------------- archive panel */
const archive = document.querySelector('#archive');
const replayOut = document.querySelector('#replay-out');
archive.addEventListener('click', (event) => {
  const button = event.target.closest('.replay');
  if (button) replayOut.value = `Replaying Op ${button.dataset.op}…`;
});

/* -------------------------------------------------------------- overlays */
const abortDialog = document.querySelector('#abort-dialog');
const abortOut = document.querySelector('#abort-out');
document.querySelector('#abort').addEventListener('click', () => abortDialog.showModal());
// Aborting is the one act that cannot be taken back: the live controls of the mission
// crack, hold for a beat and fall apart; then what is left assembles in their place.
// Redeploy cuts them back in.
const opsStage = document.querySelector('#ops');
const vitalsPanel = document.querySelector('#panel-vitals');
const missionLive = document.querySelector('#mission-live');
const aborted = document.querySelector('#aborted');
abortDialog.addEventListener('close', async () => {
  if (abortDialog.returnValue !== 'abort') {
    abortOut.value = abortDialog.returnValue === 'stay' ? 'Holding position.' : 'Relay held.';
    return;
  }
  // Keep the panel's height: the shards fall through the space the controls leave.
  vitalsPanel.style.minHeight = `${vitalsPanel.offsetHeight}px`;
  await opsStage.transition(() => {
    missionLive.hidden = true;
  }, { morph: [missionLive], cut: false, exit: 'shatter', sound: 'remove' });
  aborted.hidden = false;
  tried('abort');
  opsStage.reveal(aborted);
  document.querySelector('#redeploy').focus({ preventScroll: true });
});
document.querySelector('#redeploy').addEventListener('click', async () => {
  await opsStage.transition(() => {
    aborted.hidden = true;
    missionLive.hidden = false;
    abortOut.value = 'Relay held.';
    vitalsPanel.style.minHeight = '';
  }, { scope: vitalsPanel, direction: -1 });
  document.querySelector('#abort').focus({ preventScroll: true });
});
// The same panel without its canvas, and back: `static` is all it takes.
const drawn = document.querySelector('#drawn');
const drawnOut = document.querySelector('#drawn-out');
drawn.addEventListener('change', ({ target }) => {
  const html = target.value === 'html';
  opsStage.toggleAttribute('static', html);
  drawnOut.value = html
    ? 'No canvas. Same elements, same values.'
    : 'Canvas on: light, dents and shocks.';
});
// Nothing to choose where there is no GPU.
stage.ready.then((renderer) => (drawn.hidden = renderer !== 'webgpu'));
const crewDrawer = document.querySelector('#crew-drawer');
document.querySelector('#crew').addEventListener('click', () => crewDrawer.showModal());

/* ------------------------------------------------------------------ menu */
document.querySelector('#resupply').addEventListener('click', () => {
  hull.value = Math.min(100, hull.value + 25);
  shield.value = 5;
  showVitals();
});
document.querySelector('#menu-abort').addEventListener('click', () => setTimeout(() => abortDialog.showModal(), 60));

// Intel: a mark on the roof plan briefs that spot.
const marks = [...document.querySelectorAll('.recon-map .mark')];
const brief = document.querySelector('#recon-brief');
for (const mark of marks) {
  mark.addEventListener('click', () => {
    for (const other of marks) other.setAttribute('aria-pressed', String(other === mark));
    brief.firstElementChild.textContent = `${mark.textContent}.`;
    brief.lastElementChild.textContent = mark.dataset.brief;
  });
}

/* ------------------------------------------------- the archive's glass arrows */
// Two round lenses sit outside the stage (glass-for), astride the two ends of the strip.
const archiveWrap = document.querySelector('.archive-wrap');
const strip = document.querySelector('#ops-strip');
const lenses = archiveWrap.querySelectorAll('.strip-lens');
function placeLenses() {
  const wrap = archiveWrap.getBoundingClientRect();
  const box = strip.getBoundingClientRect();
  if (!box.height) return;
  archiveWrap.style.setProperty('--strip-y', `${box.top - wrap.top + (box.height - lenses[0].offsetHeight) / 2}px`);
  // Out past the strip's ends by up to 22 px, never off the panel.
  const panel = archive.getBoundingClientRect();
  const out = Math.max(0, Math.min(22, box.left - panel.left - 6, panel.right - box.right - 6));
  archiveWrap.style.setProperty('--strip-l', `${box.left - wrap.left - out}px`);
  archiveWrap.style.setProperty('--strip-r', `${wrap.right - box.right - out}px`);
}
new ResizeObserver(placeLenses).observe(strip);
new ResizeObserver(placeLenses).observe(archiveWrap);
// An arrow with nothing left on its side goes away; the keyboard's focus moves to the other.
const stripRoom = () => strip.scrollWidth - strip.clientWidth;
function spendLenses(left = strip.scrollLeft) {
  for (const lens of lenses) {
    const spent = lens.dataset.step < 0 ? left < 8 : left > stripRoom() - 8;
    if (spent && lens === document.activeElement) {
      const other = [...lenses].find((l) => l !== lens);
      other.removeAttribute('data-spent');
      other.focus({ preventScroll: true });
    }
    lens.toggleAttribute('data-spent', spent);
  }
}
// Once the strip has stopped: in Safari the change costs a frame, seen while it moves.
// A click that goes to an end is the exception: its arrow goes at once.
let spendTimer;
let stripTo = null; // where the last click sends the strip, until it stops
strip.addEventListener('scroll', () => {
  clearTimeout(spendTimer);
  spendTimer = setTimeout(() => { stripTo = null; spendLenses(); }, 120);
}, { passive: true });
new ResizeObserver(() => spendLenses()).observe(strip);
for (const lens of lenses) lens.addEventListener('click', () => {
  const slide = strip.firstElementChild;
  const gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = stripTo ?? strip.scrollLeft;
  const to = Math.max(0, Math.min(stripRoom(), from + (slide.getBoundingClientRect().width + gap) * Number(lens.dataset.step)));
  if (Math.abs(to - from) < 1) return;
  stripTo = to;
  strip.scrollTo({ left: to, behavior: reduced ? 'auto' : 'smooth' });
  spendLenses(to);
  archive.play?.('swipe');
});
