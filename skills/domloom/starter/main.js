// The behaviour of the page. It reads its words and its data from content.js: change that file, and
// leave this one as it is until the page works. The numbers are those of the recipes in SKILL.md.
import 'dom-loom';
import 'dom-loom/organic';
import { flare } from 'dom-loom/material';
import { splash } from 'dom-loom/splash';
import { trail } from 'dom-loom/trail';
import { transfer } from 'dom-loom/transport';
import { content } from './content.js';

const $ = (selector, root = document) => root.querySelector(selector);
const pages = $('#pages');
const view = $('#view');
const css = getComputedStyle(document.documentElement);
const accent = css.getPropertyValue('--accent').trim();
const second = css.getPropertyValue('--second').trim();

// Text that a person typed always goes through esc() before it enters the page.
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const say = (text, name) => (text ?? '{name}').replace('{name}', name);
const number = (value) => value.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });
const middle = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

// ---------------------------------------------------------------- the data
let lastId = 0;
const part = ([name, amount], index) => ({ id: ++lastId, name, amount, colour: `var(--part-${(index % 8) + 1})` });
const thing = ({ name, parts }) => ({ id: ++lastId, name, parts: parts.map(part) });
// What is saved stays in this browser. It opens with the last one saved.
const place = `${content.app}: shelf`;
const kept = (() => { try { return JSON.parse(localStorage.getItem(place)); } catch { return null; } })();
const shelf = (kept ?? content.shelfStart ?? []).map(thing);
const copyOf = (one) => ({ ...one, parts: one.parts.map((each) => ({ ...each })) });
let current = kept?.length ? copyOf(shelf[0]) : thing(content.first);
function keep() {
  const plain = shelf.map(({ name, parts }) => ({ name, parts: parts.map((one) => [one.name, one.amount]) }));
  try { localStorage.setItem(place, JSON.stringify(plain)); } catch { /* no storage here: it lasts for this visit */ }
}
const total = (of) => of.parts.reduce((sum, { amount }) => sum + amount, 0);
const share = (of, amount) => (total(of) ? (amount / total(of)) * 100 : 0);

// ---------------------------------------------------------------- the page where things are made
const shapes = {
  save: 'M2 2h16l4 4v16H2zM6 4v6h10V4zM7 15v5h10v-5z',
  check: 'M1 13l3-3 5 5L20 4l3 3L9 21z',
};

function rowOf({ id, name, amount, colour }) {
  const row = document.createElement('li');
  row.dataset.id = id;
  row.setAttribute('removable', 'row');
  row.setAttribute('exit', 'shatter');
  row.innerHTML = `<i class="dot" style="background:${colour}"></i><span class="part-name">${esc(name)}</span>
    <span class="amount"><button type="button" aria-controls="amount-${id}" data-step="${-content.step}" aria-label="${esc(name)} −${content.step}">−</button>
      <input id="amount-${id}" type="number" min="0" step="any" data-step-by="${content.step}" value="${amount}" aria-label="${esc(name)}, ${content.unit}">
      <button type="button" aria-controls="amount-${id}" data-step="${content.step}" aria-label="${esc(name)} +${content.step}">+</button></span>
    <span class="share"></span><button type="button" class="loom-remove" aria-label="${esc(say(content.remove, name))}"></button>`;
  return row;
}

// RECIPE 10 is the cover, .hero-water.
function drawMake() {
  const words = content.make;
  view.innerHTML = `
    <loom-stage class="hero" bare fps="30"><div class="hero-water" water="0.6" fluid="0.6">
      <p class="kicker">${words.kicker}</p><h1 data-morph="title">${esc(current.name)}</h1></div></loom-stage>
    <div class="columns">
      <loom-stage class="panel"><section><h2>${words.parts}</h2>
        <ul class="parts"></ul><p class="empty">${words.empty}</p>
        <button type="button" class="add" emissive="${accent}">${words.add}</button></section></loom-stage>
      <loom-stage class="panel"><section><h2>${words.chart}</h2>
        <div class="ring"><div vessel="parts" ring aria-hidden="true"></div><p class="total"><strong></strong>${content.unit}</p></div>
        <button type="button" class="save loom-primary"><svg data-morph="save-icon" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${shapes.save}"/></svg>${words.save}</button></section></loom-stage>
    </div>`;
  $('.parts', view).append(...current.parts.map(rowOf));
  $('.add', view).onclick = openAddPart;
  $('.save', view).onclick = save;
  count();
}

// Everything that follows from the amounts. It runs again after each change.
function count() {
  $('.total strong', view).textContent = number(total(current));
  $('.empty', view).hidden = current.parts.length > 0;
  for (const { id, amount } of current.parts) $(`[data-id="${id}"] .share`, view).textContent = `${Math.round(share(current, amount))}%`;
  fillRing($('[vessel]', view));
}

// RECIPE 4. The ring pours to its new levels each time its layers are written again. The first time
// they are written when the ring comes into sight, so that the reader sees it fill.
function fillRing(ring) {
  const write = () => {
    ring.innerHTML = current.parts.map(({ id, amount, colour }) => `<i data-key="${id}" style="--share:${share(current, amount)};background:${colour}"></i>`).join('');
  };
  if (ring.dataset.seen) return write();
  new IntersectionObserver((entries, observer) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    ring.closest('loom-stage').ready.then(() => { ring.dataset.seen = 'yes'; write(); });
  }).observe(ring);
}

view.addEventListener('input', (event) => {
  const changed = current.parts.find(({ id }) => `amount-${id}` === event.target.id);
  if (!changed) return;
  changed.amount = Math.max(0, event.target.valueAsNumber || 0);
  count();
});

// RECIPE 3. What leaves breaks into shards (exit="shatter" on the row): DomLoom takes the row out of
// the page. The data changes at once, and a notice offers to undo.
view.addEventListener('loom-remove', (event) => {
  const index = current.parts.findIndex(({ id }) => String(id) === event.target.dataset.id);
  if (index < 0) return;
  const owner = current;
  const [gone] = owner.parts.splice(index, 1);
  count();
  notify(say(content.removed, gone.name), content.undo, () => {
    owner.parts.splice(index, 0, gone);
    if (owner !== current || !$('.parts', view)) return;
    const row = rowOf(gone);
    $('.parts', view).insertBefore(row, $(`[data-id="${owner.parts[index + 1]?.id}"]`, view));
    row.closest('loom-stage').reveal(row);
    count();
  });
});

// RECIPE 2, and 9 for the letters. What is new flies from the window that closes to its row, and the
// row takes shape from the point where it lands.
function openAddPart() {
  const words = content.addPart;
  openWindow(`<div class="window-title"><i class="dot" style="background:var(--part-${(current.parts.length % 8) + 1})"></i><h2 id="window-title">${words.title}</h2></div>
    <label>${words.name}<input name="name" list="suggestions" keystroke="glitch" autocomplete="off" required autofocus></label>
    <datalist id="suggestions">${(content.suggestions ?? []).map((name) => `<option>${esc(name)}</option>`).join('')}</datalist>
    <label>${words.amount} (${content.unit})<input name="amount" type="number" min="0" step="any" value="${content.step * 10}" required></label>`,
  words.submit, (data, form) => {
    const added = part([data.get('name').trim(), Number(data.get('amount'))], current.parts.length);
    current.parts.push(added);
    const row = rowOf(added);
    $('.parts', view).append(row);
    count();
    row.scrollIntoView({ block: 'nearest' });
    const mark = $('.dot', row);
    row.closest('loom-stage').reveal(row, { from: middle(mark), color: accent });
    void transfer($('.dot', form), mark);
  });
}

// RECIPE 5. The light comes when the work is done, and the icon becomes a check.
// RECIPE 11. It also runs to the title, and falls in the water under it.
function save() {
  const copy = copyOf(current);
  const index = shelf.findIndex(({ id }) => id === copy.id);
  if (index >= 0) shelf.splice(index, 1);
  shelf.unshift(copy); // the last one saved comes first
  keep();
  const button = $('.save', view);
  const icon = $('svg', button);
  flare(button, { color: second });
  void button.closest('loom-stage').transition(() => $('path', icon).setAttribute('d', shapes.check), { scope: icon, style: 'organic' });
  const title = $('h1', view);
  void trail(button, title, { color: second, power: 2.2, burst: 1 }).then((landed) => {
    if (landed) void splash($('.hero-water', view), { at: title, color: second, strength: 1.4 });
  });
  notify(say(content.saved, copy.name));
}

// ---------------------------------------------------------------- the page of what is saved
function drawShelf() {
  const words = content.shelf;
  view.innerHTML = `<div class="shelf-head"><h1>${words.title}</h1>
      <loom-stage bare><button type="button" class="create" emissive="${accent}">${words.create}</button></loom-stage></div>
    ${shelf.length ? '' : `<p class="empty">${words.empty}</p>`}
    <ul class="cards">${shelf.map((one) => `<li><button type="button" class="card" data-open="${one.id}"><strong>${esc(one.name)}</strong>
      <span class="bar" aria-hidden="true">${one.parts.map(({ amount, colour }) => `<i style="--share:${amount};background:${colour}"></i>`).join('')}</span>
      <small>${one.parts.map(({ name }) => esc(name)).join(', ')} · ${number(total(one))} ${content.unit}</small></button></li>`).join('')}</ul>`;
  $('.create', view).onclick = openNew;
}

// RECIPE 1. The page turns, and the title of the card flies to the top of the page it opens.
view.addEventListener('click', (event) => {
  const card = event.target.closest('[data-open]');
  if (!card) return;
  const chosen = shelf.find(({ id }) => String(id) === card.dataset.open);
  $('strong', card).setAttribute('data-morph', 'title');
  open(copyOf(chosen));
});

function openNew() {
  const words = content.newOne;
  openWindow(`<h2 id="window-title">${words.title}</h2><label>${words.name}<input name="name" keystroke="glitch" autocomplete="off" required autofocus></label>`,
    words.submit, (data) => open(thing({ name: data.get('name').trim(), parts: [] })));
}

function open(next) {
  current = next;
  location.hash = '#make';
}

// ---------------------------------------------------------------- pages, window, notices
const draw = { make: drawMake, shelf: drawShelf };
const order = Object.keys(draw);
const asked = () => (order.includes(location.hash.slice(1)) ? location.hash.slice(1) : order[0]);
let shown;

function show(name) {
  shown = name;
  draw[name]();
}
// RECIPE 6. The line runs to the link of the page asked for.
function markLink(name) {
  for (const link of document.querySelectorAll('.topbar nav a')) {
    if (link.hash === `#${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
addEventListener('hashchange', () => {
  const next = asked();
  markLink(next);
  // The new page is written inside the callback, never before it.
  void pages.transition(() => { show(next); scrollTo(0, 0); view.focus({ preventScroll: true }); }, {
    style: 'curl',
    direction: order.indexOf(next) > order.indexOf(shown) ? -1 : 1,
    view: next,
  });
});

// RECIPE 7. One window for every form: only its content changes.
const shell = $('#window');
function openWindow(html, submit, done) {
  const form = $('form', shell);
  form.innerHTML = `${html}<div class="window-actions"><button type="button" class="cancel">${content.cancel}</button><button type="submit" emissive="${second}">${submit}</button></div>`;
  $('.cancel', form).onclick = () => (shell.requestClose ? shell.requestClose() : shell.close());
  form.onsubmit = () => done(new FormData(form), form);
  shell.showModal();
}

// A notice leaves by itself. With an action it has a button.
function notify(text, action, run) {
  const notice = document.createElement('li');
  notice.dataset.tone = 'good';
  notice.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  $('#notices').append(notice);
  if (action) $('button', notice).onclick = () => { run(); void notice.closest('loom-stage').discard(notice); };
}

document.title = content.app;
$('.brand').textContent = content.app;
for (const link of document.querySelectorAll('.topbar nav a')) link.textContent = content[link.hash.slice(1)].link;
markLink(asked());
show(asked());
