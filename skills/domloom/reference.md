# DomLoom reference

The rest of the [DomLoom skill](SKILL.md): read that first, it holds the starter and the recipes. Come here for one section at a time:

| You need | Section |
| --- | --- |
| A form with a confirmation, in two files | [Run a complete interaction](#run-a-complete-interaction) |
| The markup of a control: tabs, select, slider, table, file drop, menu, meter, tooltip-like popover… | [Pick the markup that activates the effect](#pick-the-markup-that-activates-the-effect) |
| Forms on phones and tablets, the on-screen keyboard | [Build reliable mobile forms](#build-reliable-mobile-forms) |
| The options of `transition`, `reveal`, `discard` | [Choose the motion by what changes](#choose-the-motion-by-what-changes) |
| React or Vue | [Let the framework own its data](#let-the-framework-own-its-data) |
| New colours, a skin, an effect of your own | [Art direction and custom effects](#art-direction-and-custom-effects) |
| Something does not work | [Diagnose the result](#diagnose-the-result) |

Start with a working HTML interaction. Put the controls that belong together inside one `<loom-stage>`. DomLoom draws the controls, animates their states and maps input back to the live elements. The application owns the data, validation rules, navigation and focus destinations. A button is still a `<button>`.

## Choose a starting point

| If the user wants… | Do this first |
| --- | --- |
| A form or a small widget | Use the two-file example below. Change the fields and keep the native submit event. |
| To enhance an existing screen | Wrap one coherent panel, import the stylesheet and features, and exercise the existing actions. Keep existing names, labels and event handlers. |
| An app with several views | Wrap the main view in `<loom-stage page>` and change views with `stage.transition(update, { style: 'curl' })`: plain HTML at rest, drawn only for the transition, whatever the view's height; the stages inside it keep working, and `data-morph` titles fly between views. Name the view asked for, `{ view: 'stock' }`: when the reader taps several links in a row only the last view is built, and the promise says whether this one shows. Put independent panels in separate stages, and give below-the-fold panels `loading="lazy"`. |
| React or Vue | Use the adapter recipes below for state updates. Both adapters need a stylesheet and component registrations. |
| A layout element (a nav in a header, a toolbar) | Wrap it in `<loom-stage bare fill>`: `bare` drops the panel and lets the page show through, `fill` makes the content take the height the parent gives the stage. |
| An app in another language | Set `lang` on the page. English and Italian names are built in; call `defineStrings(lang, words)` before the stages start for another language. Labels the page sets win. |
| A new visual effect | Try a built-in interaction, a matched morph or Holo color tokens first. Use the extension APIs when the requested visual requires its own drawing or input mapping. |

## Run a complete interaction

This guide targets DomLoom 0.9.31. Check the installed package version before relying on the touch select focus fix. In an existing app, use its installed DomLoom package and bundler. For a blank app, use Node 22.12+ and run `npm init -y` in the app directory, then `npm install dom-loom` and `npm install -D vite@7.3.8`. npm installs the HTML-in-Canvas polyfill DomLoom depends on. Serve the app on localhost or HTTPS for WebGPU.

Create these two files side by side. In a blank app run `npx vite` from that directory and open the URL it prints.

**`index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Boarding pass</title>
    <style>
      :root { color-scheme: dark; background: #0a0e24; }
      body { max-width: 32rem; margin: 8vh auto; padding: 0 1rem; }
      #booking [hidden] { display: none !important; }
    </style>
    <script type="module" src="./main.js"></script>
  </head>
  <body>
    <main>
      <loom-stage id="booking">
        <form id="booking-form">
          <h1 data-morph="title">Reserve a seat</h1>
          <label>Passenger <input id="passenger" name="passenger" autocomplete="name" required></label>
          <button type="submit" data-morph="action">Issue pass</button>
        </form>
        <section id="receipt" aria-labelledby="receipt-title" hidden>
          <p>Boarding pass</p>
          <h1 id="receipt-title" data-morph="title" tabindex="-1">Seat reserved</h1>
          <p>Passenger <strong id="printed-name"></strong></p>
          <button id="edit" type="button" data-morph="action">Edit passenger</button>
        </section>
      </loom-stage>
    </main>
  </body>
</html>
```

**`main.js`**

```js
import 'dom-loom/style.css';
import 'dom-loom';

const stage = document.querySelector('#booking');
const form = stage.querySelector('#booking-form');
const passenger = stage.querySelector('#passenger');
const receipt = stage.querySelector('#receipt');
const title = stage.querySelector('#receipt-title');
const printedName = stage.querySelector('#printed-name');
const edit = stage.querySelector('#edit');

function showReceipt(open) {
  return stage.transition(() => {
    if (open) printedName.textContent = new FormData(form).get('passenger');
    form.hidden = open;
    receipt.hidden = !open;
    (open ? title : passenger).focus();
  }, { direction: open ? 1 : -1 });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  void showReceipt(true);
});
edit.addEventListener('click', () => void showReceipt(false));
```

Try submitting an empty field. The browser should keep the form open and identify the required field. Enter “Ada” and press Enter. The confirmation should show Ada and focus its heading. Activate **Edit passenger**. The input should regain focus and still contain Ada. These outcomes also apply with `<loom-stage static>`.

## Pick the markup that activates the effect

The full `dom-loom` entry registers every row of this table. For a smaller bundle, keep `import 'dom-loom/style.css'` and replace `import 'dom-loom'` with imports for the features you use, e.g. `import 'dom-loom/forms'` and `import 'dom-loom/tabs'`. Each feature imports core. `dom-loom/forms` groups exactly `choice`, `field`, `number` and `range`. The entries below are relative to `dom-loom/`.

| Interaction | Markup and application contract | Entry |
| --- | --- | --- |
| Press, focus, hold to confirm | Use a button or a link with an actual destination. Add `hold="900ms"` to a button for a deliberate action. Keep its ordinary click or submit handler. A content button (a suggestion, a cancel in a toast) with class `loom-plain` keeps the page's look; the skin's rules have no specificity, so the page's own CSS always wins without `!important`. | `core` |
| Text, number and step buttons | Label an `input` or `textarea`. To add a step button for `<input id="qty" type="number">`, use `<button type="button" aria-controls="qty" data-step="1">+</button>`. With `step="any"` on the input, `data-step` is the amount in its units (`data-step="0.5"`) and `data-step-by="0.1"` on the input sets the arrow-key and wheel amount (1 by default). The digits that change turn like the wheels of a counter. When your own code sets the number (a preset, a text field with its own buttons), do it inside `stage.roll(input, () => { input.value = next; }, next - previous)` for the same effect, and give a text field `font-variant-numeric: tabular-nums`. | `field`, `number` |
| Checkbox, switch, radio, stars | Wrap each input in a label. Use `role="switch"` on a checkbox, a shared `name` on related radios, or `<fieldset rating>` around labeled radios with a legend. | `choice`, `rating` |
| Slider or interval | Use a labeled `input[type=range]`. For an interval put two range inputs directly inside one `<div interval>`. Give them distinct accessible names, matching bounds and ordered initial values. | `range` |
| Select or searchable list | Use a native `select` with options for a single choice, or `<input list="stops">` paired with `<datalist id="stops">` for suggestions. | `select`, `combobox` |
| File drop | Put a real `input[type=file]` inside `<label dropzone>`. Handle files on the input's `change` event. | `dropzone` |
| Disclosure or tabs | Use `details` + `summary`. For tabs, put `button[type=button][role=tab]` in a named `[role=tablist]`. Give each tab an ID and `aria-controls` pointing to its panel. Give each panel `role="tabpanel"` and `aria-labelledby`. Start with one selected tab and hide inactive panels. | `details`, `tabs` |
| Current page or step | Use `aria-current="page"` on the active link or `aria-current="step"` on the active step. Update that attribute when the application navigates. For the app's own navigation (a topbar) put `current="line"` on the `nav`: the links keep the app's look and the current one gets a line on its bottom edge; wrap that nav in `<loom-stage bare fill>`, and add `bleed` to that stage so the reticle around the first and last link has room. The reticle follows the pointer and the keyboard there as elsewhere; `reticle="focus"` on the nav (or on any element, or the stage) keeps it to keyboard focus. | `current` |
| Sortable table | Use `<table sortable>` with a `thead` and a `tbody`. The first header row controls sorting of the first body. Use `th[nosort]` to skip a column and `td[data-value]` for a machine-sortable value. | `table` |
| Removable chip or row | Put `removable` on a chip, `removable="row"` on a row that keeps its own look. DomLoom supplies the remove control, unless the item has its own `button.loom-remove` (its label and icon are kept). Handle `loom-remove` if the application owns the list. Add `exit="shatter"` for shards instead of a crumble. | `removable`, `shatter` |
| Meter or progress | Use `meter` for a measurement and `progress` for work. Set `value` and `max`, or omit `value` for indeterminate progress. Add `ring` for a dial or `segments="5"` on a meter. | `gauge` |
| Toast, alert, badge or busy state | Append a direct child to `<ol toasts>` for a toast in the corner of its stage. For a page's notifications use `<loom-stage bare><ol toasts="viewport" aria-label="Notifications"></ol></loom-stage>` once, outside the other stages: it sits at the bottom centre of the viewport; `--loom-toasts-bottom` on that stage raises it above a bar the page keeps at the bottom. A child can set `data-tone="good"` and `data-timeout="4s"`. Change text inside `[role=alert]` or a number inside `[badge]`. Set and clear `aria-busy="true"` around real work. | `toast`, `alert`, `badge`, `busy` |
| Tilt, carousel or splitter | Put `tilt` on a card. Put `carousel` on a scroll container with slides and target its ID with `button[aria-controls][data-step]`. Put a pane, an `hr` and a pane directly inside `[split]`. With a `carousel`, write no `:active` rule that matches the strip or its slides (`.card:active`): in Safari each press on one makes the drag that follows stutter. | `tilt`, `carousel`, `split` |
| Magnifying glass | Put `loupe` on a table or a block of small text; `loupe="3"` sets the magnification (default 2) and `loupe-size="160"` the glass diameter. The glass follows the mouse; on touch it is press and hold. A click inside it reaches the magnified element. | `loupe` |
| Letters that glitch in while typing | Put `keystroke="glitch"` on an `input` or a `textarea`: a code name, a callsign, a search, a note. One or two fields, not every field of a form. It draws in the accent colour, valid or not. To enable a button during typing use `form.matches(':valid')`, not `checkValidity()`, which fires `invalid` and plays the error glitch at every key. | `field` |
| Pointer as a light | Put `lit` on a bordered panel with text or borders to emboss; `lit="0.6"` sets the intensity. It moves no pixel, so inputs inside keep working. | `lit` |
| Water under the pointer | Put `fluid` on a readout panel, not on a region that is mostly sliders or inputs, which a drag would fight; `fluid="0.5"` sets the strength. Dragging stirs the content and it settles. The element needs `touch-action: pan-y pinch-zoom` so a finger stirs sideways and still scrolls (holo sets it). | `fluid` |
| Something under moving water | Put `water` on a header or a picture, at most one on a screen, and `fps="30"` on `<html>`: it is the one effect that moves by itself. `water="0.5"` sets the strength. It rests after `water-idle` seconds (20) without the user, off screen and behind a modal dialog. Add `fluid` for the pointer to stir it. Not on a panel of doses, lists or fields. | `water` |
| A composition as a stacked chart | Put `vessel="name"` and `aria-hidden="true"` on a box, and in it one `<i data-key style="--share: 30; background: …">` per part, the bottom one first; the shares are percentages of its height. Show the same numbers as text. Change or redraw the layers and they pour to the new levels: keep the stage in the page while they change, since a new stage starts at rest. A chart that shows two measures of the same things has `vessel-by="weight"`, then `vessel-by="cost"`, changed together with the shares: then nothing is poured. | `vessel` |
| A composition as a ring, with the total in the middle | The same `vessel` with `ring`: `<div vessel="trip" ring aria-hidden="true">`, its layers clockwise from twelve o'clock. Set its `width`, and `--vessel-ring` (a length) for how thick it is. Put the total over it, in the same grid cell, as text. DomLoom places the layers from their `--share`: write no offsets. | `vessel` |
| Less GPU and battery | Put `fps="30"` on `<html>` (or on one stage). The motion keeps its speed, with fewer frames. | (core) |
| Modal dialog, popover or menu | Put the native `dialog` or `[popover]` outside the ordinary stage. Place a separate `<loom-stage overlay>` directly inside it (`overlay="zoom"` to open at scale, `"right"` for a drawer); one dialog whose content changes on every opening works too: after changing it, `if (dialog.open) stage.reopen(); else dialog.showModal();` (`stage` is the overlay's: a dialog is still `open` while it shuts, and would close with the new content in it; that time no `close` event comes). Use `showModal()`, a form with `method="dialog"`, or a native `popovertarget` trigger. For a menu put a named `[role=menu]` and buttons with `role="menuitem"` inside the overlay stage. While one of these, or a select's list, shuts with motion, presses go to the page under it and a double click counts once: add no guard or delay of your own. | `dialog`, `popover`, `menu` |

Use native `input`, `change`, `click`, `submit` and `reset` events for application logic. Keep labels, field names, button types and keyboard operation. DomLoom boolean HTML attributes use **presence**. To turn off `static`, `sound` or `haptics`, remove the attribute. From 0.9.0 `static` also works on a running stage (`stage.toggleAttribute('static', on)`, for a setting such as "reduce graphics"); read `stage.ready` again after it. Enable sound and haptics when the experience calls for them. On a touch screen Holo makes controls about 44 px: check the layout there, and set your own padding only where that does not fit. Do not use a positive `tabindex`: keep the reading order in the markup.

### Experimental effects

These effects came with 0.8.0 and may still change. The full `dom-loom` entry leaves them out: check that the installed package exports the entry, then import it by name. They are visual only. The application state changes at once and never waits for them; with reduced motion or on the DOM renderer nothing is drawn. Use one for one moment that means something, not as decoration on every control.

| Moment | Markup and application contract | Entry |
| --- | --- | --- |
| A value goes where it will live (a tag from its field to the list) | Call `transfer(from, to, { duration: 950 })` **before** the DOM change, then append `to` and clear `from` in the same task. `from` belongs to a stage; `to` can be in the same one, in another or outside any (from a dialog that closes to a row of the page: append the row, call `transfer` while the dialog is still open; `delay` for several in a row, or while the page scrolls to the row). A `[removable]` row just added, or one given to `stage.reveal(row, { from })`, waits hidden until it lands. The promise gives `false` when the flight is cancelled or unavailable: no logic depends on it. | `transport` |
| A press changes a number somewhere else (a price and the total, Save and the title) | `trail(from, to, { color, duration, delay, power, burst, signal })`: a light runs across stages, and out of a dialog that is still open when you call it. It resolves `true` as it lands and `false`, mostly at once, when there is nothing to see: write the new number in both cases, the data before the call. `power` (0.4 to 2.5) is its size and `burst` (0 to 1) how hard it lands; the large ones are for one moment, such as a save. | `trail` |
| A number, a row or a card has just changed where it is | `glint(el, { color, direction, duration, delay, cover })`: a light passes over it, and nothing moves. A growing `delay` makes a wave over many rows; `cover: 0.62` stops at the end of a bar that is 62 % full. Quick calls do not start it over. | `glint` |
| Something falls in the water, on a picture or in a `vessel` | `splash(el, { at, strength, color })`: rings run out from `at` (an element, or `[x, y]` in the window) and bend what `el` shows. On a plain colour there is nothing to bend. It goes well with `fluid` and `water` on the same element, and as the landing of a strong `trail`. | `splash` |
| An icon becomes another | Put `data-morph="name"` on the `svg` and change its shape in `stage.transition(update, { scope: box, style: 'organic' })`. Solid silhouettes on a plain background; thin strokes vanish on the way. | `organic` |
| Round controls over moving content (carousel arrows) | Place ordinary buttons over the stage, outside it, with a pixel `border-radius` and `glass-thickness="22"`, and name their ids on the stage: `glass-for="prev next"`. Give them `background: transparent` (the browser's own button background hides the lens) and a small dark core behind the icon. | `glass` |
| The one action that weighs most in a panel | Put `magnetic` on that button (`magnetic="0.6"`, from 0 to 0.8, default 0.42). The panel around it is drawn in on hover and focus, and the button stays put. One in a panel, as wide as its label with room around it: a button as wide as the panel pinches the panel's edges. | `magnetic` |
| Damage or load that builds with its pace | Call `scorch(meter, { at: meter.value / meter.max, amount: 0.8 })` after each hit, `amount` 1 for a hard one. Hits close together heat the filled part up to white; it cools by itself. | `material` |
| A signal sent, or a plan shown | Put `emissive` (or `emissive="#ff8a3d"`) on a button: each click lights the panel around it. For a light when the work is done (saved, sent), leave the attribute out and call `flare(button, { color: '#ff8a3d' })` then. Put `hologram` on a line drawing: its planes float and land each time a tab or panel shows it. | `material` |
| A detail of a larger picture | Put `portal="map" portal-zoom="2.4" portal-focus="[aria-pressed=true]"` and `aria-hidden="true"` on an empty box in the stage of `#map`. It shows that part live and follows the match. Hide the box unless the stage has `data-renderer="webgpu"`. | `portal` |

`dom-loom/physics` and `dom-loom/history` are earlier prototypes: do not reach for them. The limits of each effect are in [the effects guide](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/docs/material-engines.md).

## Build reliable mobile forms

- Include every control that should use DomLoom in an appropriate stage, including a language picker in a header. A page stage only handles view transitions, so wrap its interactive panels separately. For a header selector use `<loom-stage bare><label>Language <select name="lang">…</select></label></loom-stage>` and import `dom-loom/select` or the full entry.
- Keep the native field and its name, options, constraints and application event handlers. A searchable text suggestion emits input/change immediately and can also produce a native text-field change on blur; keep updates idempotent and add records on explicit submission. A single select in 0.7.4 opens the custom list on touch, but keyboard accessory navigation on iPad can still invoke the system picker. DomLoom 0.7.5 makes the native select inert on touch and generates a focusable combobox (`[data-loom-select-trigger]`). Target the visible combobox for interaction and read the original select for its value. Do not remove the trigger, call `showPicker()`, clear inert or write focus/blur hacks for individual selects. For programmatic focus, use the adjacent generated trigger if present: `(select.nextElementSibling?.matches('[data-loom-select-trigger]') ? select.nextElementSibling : select).focus()`. From 0.9.2 a list opens when the finger lifts, so a scroll that starts on a select opens nothing, and an `<input list>` opens on a click, typing or an arrow key, not on focus alone: tests must tap or click, not only `focus()` or send `pointerdown`. Verify which version is installed. Multiple selects and `size > 1` remain native.
- Preserve the focused node and raw editing string when updating application state. Don't replace its markup or reset its value/selection during typing. For exact caret handling with decimal input, use `type="text" inputmode="decimal"` and implement parsing, validation and step controls. Native number inputs lack `selectionStart`, `selectionEnd` and `setSelectionRange()`; DomLoom's number stepping requires `type="number"`. For editing names, place the initial caret deliberately and avoid selecting everything each time the field receives focus.

### On-screen keyboard and scrolling

The application owns the scroll containers and layout. DomLoom does not globally reposition forms above the on-screen keyboard. Keep the dialog in its own overlay stage and scroll the dialog content, independently of the page.

On real iPad Safari with the keyboard open, `scrollY = 411`, `visualViewport.pageTop = 411` and `visualViewport.offsetTop = 411` were reported together. Counting that offset again caused a second scroll which hid the input. Use document coordinates to compute the visible area for a layout-relative DOM rectangle.

```js
function visibleInViewport(field, view = window.visualViewport) {
  if (!view) return true;
  const top = view.pageTop - window.scrollY;
  const rect = field.getBoundingClientRect();
  return rect.top >= top && rect.bottom <= top + view.height;
}
```

For document scrolling, when the keyboard has shrunk the viewport and a focused field is hidden, measure its rectangle against these bounds and scroll the document enough to reveal it. For a modal or nested scroller intersect the container with the visible viewport and scroll that container.

- Schedule on `focusin` and viewport resize, including when both keyboard accessory arrows change focus without changing keyboard height. Keep a pending reveal for the same field if a compatibility pointer/click follows focus.
- Do not let continuous scroll notifications postpone the first correction indefinitely. After it, recheck actual visibility using `pageTop - scrollY`. Correct a genuinely hidden field at most once more in a bounded settling window. In the tested BoilieLab document layout, the initial settling delay is 300 ms capped at 650 ms and follow-up checks run on notifications with a 120 ms delay within a 1.2 s window. Adapt these timings to the layout. Cancel on manual drag, wheel or a stale focus destination; never create a scroll/resize feedback loop.
- Provide temporary bottom scroll range outside stage capture when necessary. Use a page-owned spacer rather than overriding the stage's `.loom-source::after`. Keep it while moving between fields with the keyboard open and release it when the keyboard closes. Use the actual viewport height; distinguish keyboard opening from pinch zoom.
- Validate the behaviour with the real on-screen keyboard on the physical target device. The [mobile form integration guide](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/README.md#mobile-forms-and-the-on-screen-keyboard) includes a document-scroll calculation, integration guidance and the regression checklist.

## Choose the motion by what changes

| What changes | How to animate it |
| --- | --- |
| A user presses, types, chooses, drags or opens a built-in control | Use its markup and feature import. Its behavior supplies the motion. |
| Two views replace one another | Call `stage.transition(update)` on their common stage. Give corresponding elements the same `data-morph` value or CSS `view-transition-name`. Each key should occur once per **visible** view. Hide the old view or remove it inside the callback. |
| Only one region needs a cut | Pass `{ scope: panel }` or `{ scope: panel, direction: -1 }`. A scoped cut skips automatic key matching. Add an explicit `morph` list if elements persist and move. |
| Existing items move | Capture the actual nodes **before** the change. Pass them as `{ morph: nodes, cut: false }`. Keep each node's identity across the update. If the update also adds or removes items, pass a function, `{ morph: () => list.children, cut: false }`: the new ones assemble and the removed ones crumble. |
| One item of a long view changes (cards in a page stage) | Add `stay: true` to the options above, so the page keeps its scroll; `stage.discard(card)` already does. |
| Something is measured, scrolled to or tested after a change | `await stage.atRest()` first: for a few frames after a change the content is on its way, or stretched. Do not wait for a fixed time. |
| An item appears or disappears | For plain DOM call `stage.reveal(item)` after insertion (`{ from: [clientX, clientY] }` spreads it from a press or from where something lands, `{ after: promise }` keeps its place and hides it until then; it returns `false` where nothing is drawn and the item is simply there; what the item leads down can be pressed all the way, where it is seen), or `await stage.discard(item)` to remove it. Newly added removable items and toasts already have entry effects. For a removal as shards, add `exit="shatter"` to a `[removable]`, or pass `{ exit: 'shatter' }` to `discard(item, update, { exit })` or to `transition` with `morph` (entry `dom-loom/shatter`). |
| The cut itself should look different | Pass `{ style: 'curl' }` for a page turn that peels the old view away (`dom-loom/curl`; `direction: -1` peels from the other side) or `{ style: 'melt' }` for an old view that drips down (`dom-loom/melt`). They work unscoped or with `scope`, and the new view stays live underneath. The default is the blade. |

Example for a vanilla list with `id="queue"` inside the stage. Call this from a button's click handler. The stage and the list stay mounted.

```js
function reverseQueue(stage) {
  const list = stage.querySelector('#queue');
  const rows = Array.from(list.children);
  const reversed = rows.slice().reverse();
  return stage.transition(() => list.append(...reversed), {
    morph: rows,
    cut: false,
  });
}
```

Put the actual DOM or state change **inside** the callback. Finish network requests before starting it when possible. The same callback must deliver the correct result with reduced motion, while offscreen and on the DOM renderer. Keep normal input handlers attached. The effects host already maps clicks to live controls at their drawn positions and excludes the old snapshot. For a custom probe, `stage.mapPoint({ x, y })` takes stage-local CSS pixels and returns a source point or `null` where the rendered effect has no live target.

## Let the framework own its data

Keep a stable HTML root inside the stage and use stable data keys for repeated items. Query descendants through the stage ref. The stage moves its content into a source wrapper when it connects. For server-rendered screens, initialize the enhancement on the client after the framework has hydrated the subtree, or use the framework's client-only boundary.

**React.** Use the wrapper and hooks from `dom-loom/react`. This component reorders the same keyed nodes and removes a tag from React state on pointer or keyboard input.

```jsx
import React, { useRef, useState } from 'react';
import { LoomStage, useLoomDiscard, useLoomEvent, useLoomTransition } from 'dom-loom/react';
import 'dom-loom/removable';
import 'dom-loom/style.css';

export default function Tags() {
  const stage = useRef(null);
  const [tags, setTags] = useState(['Window', 'Aisle']);
  const discard = useLoomDiscard(stage);
  const transition = useLoomTransition(stage);
  function reverseTags() {
    const rows = Array.from(stage.current.querySelectorAll('li[data-tag]'));
    return transition(() => setTags(current => current.slice().reverse()), {
      morph: rows, cut: false,
    });
  }
  useLoomEvent(stage, 'loom-remove', event => {
    event.preventDefault();
    const item = event.target;
    const tag = item.dataset.tag;
    if (item.contains(document.activeElement)) {
      const neighbor = item.nextElementSibling ?? item.previousElementSibling;
      const destination = neighbor?.querySelector('button') ?? stage.current.querySelector('h2');
      destination.focus();
    }
    void discard(item, () => setTags(current => current.filter(value => value !== tag)));
  });
  return (
    <LoomStage ref={stage}>
      <section>
        <h2 tabIndex={-1}>Seat preferences</h2>
        <ul aria-label="Seat preferences">
          {tags.map(tag => <li key={tag} data-tag={tag} removable="">{tag}</li>)}
        </ul>
        <button type="button" onClick={reverseTags} disabled={tags.length < 2}>Reverse order</button>
      </section>
    </LoomStage>
  );
}
```

Use `useLoomTransition(stage)` for other state changes. For a state-owned sortable table, listen for `loom-sort`, call `event.preventDefault()` synchronously, read `event.detail.column` and `event.detail.direction` (`ascending` or `descending`), collect the existing rows, then update ordered state inside the transition with `{ morph: rows, cut: false }`. Update the header's `aria-sort` as part of that state. Vanilla tables that accept the default sort can observe `loom-sorted` afterward.

**Vue 3.** In the Vite config, import `isCustomElement` from `dom-loom/vue` and pass `vue({ template: { compilerOptions: { isCustomElement } } })` to the existing Vue plugin setup. Merge that predicate with any custom-element test the application already uses. For runtime-compiled templates, install `DomLoom` from `dom-loom/vue` via `app.use(DomLoom)`. Here is a complete single-file component.

```vue
<script setup>
import { ref } from 'vue';
import { useLoomStage } from 'dom-loom/vue';
import 'dom-loom/core';
import 'dom-loom/style.css';

const stage = ref(null);
const boarding = ref(false);
const { transition } = useLoomStage(stage);
function changeStatus() {
  return transition(() => { boarding.value = !boarding.value; });
}
</script>

<template>
  <loom-stage ref="stage">
    <section>
      <h2 v-if="boarding" data-morph="flight">Boarding now</h2>
      <p v-else data-morph="flight">Awaiting boarding</p>
      <button type="button" @click="changeStatus">Change boarding status</button>
    </section>
  </loom-stage>
</template>
```

The Vue composable waits for `nextTick`. For state-owned removal, intercept `@loom-remove.prevent` and call its `discard(item, updateState)`. For other frameworks, use the element directly and make the transition callback await the framework's DOM commit.

## Art direction and custom effects

The linked files ship in DomLoom. If this skill was copied elsewhere, open the same `src/` and `types/` paths under the installed `node_modules/dom-loom/` directory.

1. Give each interaction a purpose. A seat selector can use radios for the moving choice indicator, a shared title for the jump to the ticket, and `[badge]` for a changing seat count. Motion then communicates selection, continuity and change using three ordinary controls.
2. To recolor Holo, keep the default skin and set tokens on the stage in the initial stylesheet. For the example use `#booking { --loom-holo: #91ffb5; --loom-signal: #ff795d; --loom-panel: #101d20; }`. Style layout in CSS. A per-frame CSS animation inside captured content can force a new capture each frame.
3. For a new skin, register `defineSkin({ name, tokens, roles, draw, sounds })` before using that name in `skin`. Supply its resting-state CSS too. Holo's stylesheet selects only the default and `skin="holo"`. `extendSkin(name, draw, sounds)` changes hooks for every stage using that skin. For a working draw hook and its inputs, read the [Holo choice implementation](../../src/skins/holo/choice.js).
4. For a new behavior, follow [the behavior contract](../../types/index.d.ts) and [a built-in implementation](../../src/behaviors/tilts.js). Register with `defineBehavior(name, Class, order)`. Let `step(now, dt)` return true while frames are needed and false at rest. For where a press lands on its element use `stage.pointOn(event, el)`, not `stage.pointOf(event)`: a portal or a loupe passes the pointer on to an element drawn elsewhere. Emit existing primitives before writing a shader. Import a primitive from the full entry or its exact module, e.g. `import { PILL } from 'dom-loom/primitives/pill'`.
5. For a new deformation, use `definePrimitive` with a unique kind and follow [the tilt primitive](../../src/primitives/tilt.js) and [registry contract](../../src/core/primitives.js). Match the JS input mapping to the WGSL drawing at the same frame. For a custom cut, return `null` over the old snapshot and `undefined` over the live picture in its JS mapping. Test with a real pointer at a visibly displaced target.

**Recipe for a signature press.** To light the bottom edge as a button sinks under the pointer, add `data-lit-edge` to that button. Load this module once at app startup. It keeps Holo's press and release animations and adds a strip only on marked controls. The strip paints light, so the existing input mapping still applies.

```js
import { ADD, PILL, extendSkin, getSkin } from 'dom-loom';

const drawHoloPress = getSkin('holo').draw.press;
extendSkin('holo', {
  press(scene, state, context) {
    drawHoloPress(scene, state, context);
    if (context.reduced || !state.el.hasAttribute('data-lit-edge')) return;
    const depth = Math.min(1, Math.max(0, state.depth));
    if (depth === 0) return;
    const [x, y, width, height] = state.rect;
    const edge = [x, y + height - 3, width * depth, 3];
    scene.push(PILL, edge, [1, 0, 2, depth], context.colors.signal, ADD);
  },
});
```

## Diagnose the result

| Symptom | First check |
| --- | --- |
| The controls look like unstyled HTML | Verify the entry actually imports `dom-loom/style.css` and the bundle served its CSS. Verify the controls are descendants of the stage. |
| Styled controls, no expected effect | Inspect `await stage.ready` on the affected, visible stage. `'webgpu'` is the compositor and `stage.dataset.mode` identifies `native`, `native-bridged` (an earlier native draft completed by the polyfill) or `polyfill`. `'dom'` is expected with `static`, forced colors, or unavailable WebGPU. Reduced motion can suppress a transition even on WebGPU. Also check the feature import and markup in the table. |
| Two views cut but their elements never morph | Keep the same stage, check equal visible keys on both sides, and use an unscoped transition for automatic key matching. For reordered nodes, check that each old node survives the update. |
| An automated click immediately after startup misses | `ready` reports the renderer. Holo can still be revealing the control. For a settled-state pointer test, `await stage.atRest()`, then check that its visible position maps to the intended live control (`stage.mapPoint`) before clicking. |
| An automated click during a motion misses, a finger does not | Playwright's `locator.click()` presses where the element is in the layout, and while it moves it is seen elsewhere. Press the middle of `stage.rectOf(el)` (px from the stage's canvas), where a user would, or `await stage.atRest()` first. |
| A page stage's turn looks soft on the polyfill (Safari, Firefox) | By design: on the polyfill its canvas has 1 pixel per CSS pixel during a transition, so the pictures of the views cost less of the main thread that the other stages need. `transition-dpr="2"` on the page stage for a sharper turn on a fast device. |
| A gap appeared above or below a page stage's view | A page stage keeps its content's margins inside (`display: flow-root`), so they no longer collapse with the margins outside it. Remove one of the two margins; do not set `.loom-source` back to `display: block`, or the view moves at each transition. |
| In Safari or Firefox a page stage shows the top of the page during a transition | The app's CSS hides `.loom-source::after` with `display: none`: the polyfill reads that pseudo-element to know the scroll. Remove the skin's decoration with `content: none` instead. |
| In Safari a large photo in a stage is missing from its first picture | It is a CSS background: Safari leaves a large one out of the stage's first picture. Use an `<img decoding="sync">` for it. |
| A select shows the native popup on iPad | Check that its group is inside a stage with the select feature: the stage gives it a combobox trigger, which takes the focus in its place. |
| A focused field is hidden by the keyboard or the page scrolls back | Check the application reveal logic and the scroll container. On iPad compare `visualViewport.pageTop - scrollY` with `offsetTop`; the latter can repeat the document scroll. |
| A removed row reappears | Cancel the request event and remove the row from framework state inside the adapter's `discard` callback. |
| A lazy page initializes every stage immediately | Reading `stage.ready` or passing React's `onReady` explicitly starts a lazy stage. Read readiness only for the stage you intend to activate. |
| GPU enhancement fails unexpectedly | Listen for `loom-fallback` and inspect `event.detail.error`. Check the secure context and the packaged polyfill. Keep the form usable when `data-renderer="dom"`. |

Before delivering a screen, use real pointer and keyboard actions for its primary interaction, reverse/dismissal path and data persistence. Repeat with reduced motion and with a static stage. For a custom morph, click during the motion and check the identity of the activated control.

For touch forms, test the actual tap and the visible option instead of using `selectOption()` or direct value assignment as proof of interaction. Assert value and event count, then dismiss an open list with one navigation tap. Append to `100`, delete individual characters and the whole value, and type a decimal; verify validation and persistence. In a long form test the first tap on inputs at several scroll positions, forward/back keyboard focus navigation, keyboard dismissal and manual scrolling. Simulate repeated viewport notifications, a late native pan and the inconsistent iPad `pageTop`/`offsetTop` report above. Assert that the field is visible after settling and that the recorded duplicated offset causes only one scroll. Test phone and tablet layouts and the relevant native, polyfill and DOM paths.

Report the installed versions, renderer and exact paths tested. Playwright touch and viewport simulations are regression checks; actual iPadOS keyboard, system picker and accessibility interactions still need a physical-device check before claiming they work.
