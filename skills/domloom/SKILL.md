---
name: domloom
description: Build interfaces with a wow effect in plain HTML, React or Vue with DomLoom - pages that turn like paper, items that fly into place, rows that shatter, charts that pour. Use when a task mentions DomLoom, loom-stage, HTML-in-Canvas controls, WebGPU effects on forms, game-feel or game-style UI, or asks for an app or a page with striking animations.
---

# Build with DomLoom

DomLoom draws real HTML with WebGPU. You write normal buttons, lists and forms inside a `<loom-stage>`; DomLoom moves them. A button is still a `<button>`, and without WebGPU the page works the same, without the effects.

This file is enough for a result that surprises. [reference.md](reference.md) has every control and option: open it only for something that is not here. This guide targets DomLoom 0.9.31.

## New app: copy the starter, then change one file

The starter is a finished app with the recipes below already working (all but 8), on phones too: two pages, a list with amounts, a chart, a window to add things, undo, and a save that lasts (`localStorage`). **Copy it. Do not write it again.**

```sh
npm init -y
npm install dom-loom
npm install -D vite@7.3.8
cp -R node_modules/dom-loom/skills/domloom/starter/. .
npx vite
```

Then, in this order:

1. **Rewrite `content.js`.** It holds all the words and the data. Keep every key and the shape of each value; change only what is after the colon. It suits anything made of parts with an amount: a budget (€), a training week (min), a trip bag (g), a recipe, a study plan (h).
2. **Choose the colours.** In `index.html` set `data-palette` to `ember` (warm), `tide` (cool) or `plum` (playful), and `lang` to the language of your words.
3. **Run it and try it** (the list at the end of this file). Stop here if it does what was asked.
4. Only then change `main.js`, one recipe at a time. Each has its number there.

For a form with a confirmation, start from [the two-file example](reference.md#run-a-complete-interaction).

## Existing app: add the recipes where something happens

Set up once:

```html
<html lang="en" boot="none" fps="60">
```

```js
import 'dom-loom/style.css';
import 'dom-loom';
import 'dom-loom/organic'; // recipe 5
import { flare } from 'dom-loom/material'; // recipe 5
import { transfer } from 'dom-loom/transport'; // recipe 2
import { trail } from 'dom-loom/trail'; // recipe 11
import { glint } from 'dom-loom/glint'; // recipe 11
import { splash } from 'dom-loom/splash'; // recipe 11
```

Wrap each panel in its own `<loom-stage>`: its buttons, fields, lists and tables come alive with no other work. Then pick recipes by what the app does. If there is time for three only, do **1, 2 and 3**.

| The app has… | Recipes |
| --- | --- |
| Pages or sections | 1, 6 |
| A list people add to and remove from (to-do, cart, notes) | 2, 3, 9 |
| Amounts, a budget, a score, a mix | 4, 11 |
| Save, send, confirm | 5, 7, 11 |
| Sorting, filters, a search | 8, 9 |
| A home page or a cover | 10 |

### 1. The page turns like paper, and the title flies to the next page

```html
<loom-stage page id="pages"><main id="view" tabindex="-1">…</main></loom-stage>
```

```js
// name: the page asked for. back: true when going to a page before this one.
function goTo(name, html, back = false) {
  const view = document.querySelector('#view');
  return document.querySelector('#pages').transition(() => {
    view.innerHTML = html;
    scrollTo(0, 0);
  }, { style: 'curl', direction: back ? 1 : -1, view: name });
}
```

- The new page is written **inside** the callback, never before it.
- To make a title fly, give `data-morph="title"` to the text that was pressed (a card's name) and to the `<h1>` of the new page. One of each per page, both with `width: fit-content` in CSS.
- The panels inside the page keep their own `<loom-stage>`.

### 2. A new item flies from the form to its row

```js
// In the submit handler, while the window or the form is still there. mark: a small coloured
// dot or icon in the form. row: the new <li>, with a .dot of its own.
list.append(row);
const dot = row.querySelector('.dot');
const box = dot.getBoundingClientRect();
row.closest('loom-stage').reveal(row, { from: [box.x + box.width / 2, box.y + box.height / 2], color: '#ffb347' });
transfer(mark, dot);
```

- With no form to leave from, one line is enough: `row.closest('loom-stage').reveal(row)`.
- Change the data at once. Never wait for the flight.

### 3. A removed row breaks into shards, with Undo

```html
<li removable="row" exit="shatter" data-id="7">Oat milk</li>
```

```js
list.addEventListener('loom-remove', (event) => {
  removeFromData(event.target.dataset.id); // DomLoom takes the row out of the page by itself
});
```

- DomLoom adds the ✕ button and takes the row away: do not call `remove()`. Only a row with buttons or fields in it needs a ✕ of its own, for its name: `<button type="button" class="loom-remove" aria-label="Remove Oat milk"></button>` at its end.
- Offer Undo in a notice (recipe 7), and put the row back with `list.insertBefore(row, next)` and `stage.reveal(row)`.
- From code: `await stage.discard(row, () => row.remove(), { exit: 'shatter' })`.

### 4. A chart that pours, with the total in the middle

```html
<div class="ring"><div vessel="budget" ring aria-hidden="true"></div><p class="total"><strong>1200</strong> €</p></div>
```

```css
.ring { display: grid; place-items: center; }
.ring > * { grid-area: 1 / 1; }
.ring [vessel] { width: 220px; --vessel-ring: 30px; }
```

```js
// Call it after every change. share: a percentage; all of them make 100.
function pour(parts) {
  document.querySelector('.ring [vessel]').innerHTML = parts
    .map(({ id, share, colour }) => `<i data-key="${id}" style="--share:${share};background:${colour}"></i>`).join('');
}
```

- Keep the same ring in the page and rewrite only its layers: then it pours from the old levels to the new ones. Fill it the first time after `await stage.ready`, so that people see it fill.
- Without `ring` the layers are stacked, like a glass. Show the same numbers as text too.

### 5. When it is saved, the button lights the panel and its icon becomes a check

```html
<button type="button" class="loom-primary" id="save"><svg data-morph="save-icon" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M2 2h16l4 4v16H2zM6 4v6h10V4zM7 15v5h10v-5z"/></svg> Save</button>
```

```js
// After the data is really saved, not at the click.
const save = document.querySelector('#save');
const icon = save.querySelector('svg');
flare(save, { color: '#62dcc0' });
save.closest('loom-stage').transition(() => icon.querySelector('path').setAttribute('d', 'M1 13l3-3 5 5L20 4l3 3L9 21z'), { scope: icon, style: 'organic' });
```

- Icons that change shape are solid, not outlines: thin lines vanish on the way.
- For a light at each click, on the one main action of a panel, `emissive="#f0b45c"` on the button is enough. Give each colour a meaning and keep it: one for "add", one for "done".

### 6. The menu, with a line that runs to the current page

```html
<loom-stage bare fill bleed="inline"><nav aria-label="Pages" current="line">
  <a href="#home" aria-current="page">Home</a>
  <a href="#stats">Stats</a>
</nav></loom-stage>
```

Move `aria-current="page"` to the link of the page asked for, at once, before the page turns.

### 7. One window for every form, one place for every notice

```html
<dialog id="window" aria-labelledby="window-title"><loom-stage overlay><form method="dialog">
  <h2 id="window-title">Add</h2>
  <label>Name <input name="name" required autofocus></label>
  <button type="submit">Add</button>
</form></loom-stage></dialog>

<loom-stage bare><ol id="notices" toasts="viewport" aria-label="Notifications" data-timeout="6s"></ol></loom-stage>
```

```js
document.querySelector('#window').showModal(); // it closes by itself on submit
const notice = document.createElement('li');
notice.dataset.tone = 'good';
notice.textContent = 'Saved.';
document.querySelector('#notices').append(notice); // it leaves by itself
```

Put both at the end of `<body>`, outside the other stages.

### 8. Rows fly to their new place

```js
const stage = list.closest('loom-stage');
const rows = [...list.children];
const sorted = rows.toSorted((a, b) => a.textContent.localeCompare(b.textContent));
stage.transition(() => list.append(...sorted), { morph: rows, cut: false }); // sort
stage.transition(() => list.replaceChildren(...found), { morph: () => list.children, cut: false, exit: 'shatter' }); // filter
```

Move the same rows; do not build them again. For cards directly in the page stage add `stay: true`.

### 9. Letters that glitch in as one types

```html
<label>Name <input name="name" list="known" keystroke="glitch" autocomplete="off"></label>
<datalist id="known"><option>Oat milk</option><option>Rye bread</option></datalist>
```

On the one field that names things or searches, not on every field. The `datalist` becomes a list drawn by DomLoom.

### 10. A cover under moving water

```html
<loom-stage bare fps="30"><header class="cover" water="0.6" fluid="0.6"><h1>Sunday filter</h1></header></loom-stage>
```

The water needs lines or a photo to bend: give `.cover` a background with rings, stripes or a gradient, or put an `<img decoding="sync">` in it. One on a screen, never on lists or fields.

### 11. A light runs from what was pressed to the number it changes

```js
// from: the button or the price that was pressed. to: the element with the number. text: its new value.
trail(from, to, { color: '#f0b45c', power: 1.4, burst: 0.6 }).then((landed) => {
  to.textContent = text; // always: without effects this comes at once
  if (landed) glint(to, { color: '#f0b45c' });
});
```

- The data changes at once, before the light leaves. Only the number on the page waits for it.
- Both must be in sight, in any stage or outside one. Out of a window that closes, call it while the window is still open.
- For the one big moment (it is saved), a larger light that falls in the water of the cover (recipe 10): `trail(save, title, { power: 2.2, burst: 1 }).then((landed) => { if (landed) splash(cover, { at: title, strength: 1.4 }); });`. The starter does this.
- Many things changed together? No trails: `rows.forEach((row, i) => glint(row, { delay: i * 70 }))` is a wave down the list.

### Colours and type

```css
loom-stage {
  --loom-void: #12140f; /* the page */
  --loom-panel: #1b1e17; /* the panels */
  --loom-line: #3a4033;
  --loom-ink: #f1eee2; /* text */
  --loom-dim: #aeb1a0; /* secondary text */
  --loom-holo: #f0b45c; /* the light of the controls */
  --loom-signal: #62dcc0; /* the main action */
  --loom-cut: 0px;
  --loom-radius: 14px;
}
```

A dark page and two bright colours: the light of the effects shows on dark. Never leave the default blue in an app that has colours of its own.

## Rules

1. **One moment, one effect.** Something arrives, leaves, changes page or is saved: that moves. The rest is still.
2. **The change goes inside the callback** of `transition()` or `discard()`. The data changes at once and never waits for an effect.
3. **Write no CSS `animation` or `transition`** on what is inside a stage: DomLoom moves it.
4. **Do not draw your own canvas, particles or cursor.** If a recipe does not cover it, look in [reference.md](reference.md).
5. **Use real elements**: `<button>`, `<label>` with its `<input>`, `<a href>`, `<dialog>`, `<h1>`. No `<div onclick>`.
6. **Text that people type** goes in with `textContent`, or escaped as `esc()` does in the starter's `main.js`.
7. Attributes such as `page`, `bare`, `ring` or `water` are on when they are there. To turn one off, remove it: `ring="false"` is on.

## Check before you say it is done

- The console has no errors, and `await document.querySelector('loom-stage').ready` gives `'webgpu'` (a recent Chrome, Safari or Firefox, on `localhost` or HTTPS).
- Add something, remove it, press Undo, save, change page and come back: the data is right each time. Reload: what was saved is still there.
- Do the same with the keyboard only, and at a width of 360 px: nothing sticks out.
- No effect? The control must be inside a `<loom-stage>`, and its import must be there. Then see [Diagnose the result](reference.md#diagnose-the-result).
