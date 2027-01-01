<div align="center">

<img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/deploy.webp" width="520" alt="A game-style loadout form: a callsign is typed and each letter tears into place, the role selection slides between options while its icon melts from one shape to the next, the altitude slider sloshes like liquid, a switch lights up, and a held Deploy button bursts and cuts to the deployed receipt while the values fly into place.">

# DomLoom

**Game-feel UI for plain HTML, drawn by WebGPU.**

Presses dent the button. Panels shatter. Tabs cut like a blade. A scope reads a map.<br>
Underneath, it is still a real, accessible `<form>`.

[![CI](https://github.com/GiuseppeScottoLavina/dom-loom/actions/workflows/ci.yml/badge.svg)](https://github.com/GiuseppeScottoLavina/dom-loom/actions/workflows/ci.yml)
[![Licence: MIT](https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/badges/licence-mit.svg)](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/LICENSE)
[![WebGPU compositor](https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/badges/webgpu.svg)](#how-it-works)
[![HTML-in-Canvas, native and polyfill](https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/badges/html-in-canvas.svg)](https://github.com/WICG/html-in-canvas)

**[Live demo](https://giuseppescottolavina.github.io/dom-loom/)** · **[Guide](https://giuseppescottolavina.github.io/dom-loom/guide/)** · [Quick start](#quick-start) · [Elements](#what-each-element-does) · [Transitions](#transitions) · [Browsers](#browser-support) · [FAQ](#faq) · [How it works](#how-it-works)

</div>

DomLoom is a library of web components that draws ordinary HTML controls through one WebGPU compositor, with the motion and light of a game interface. A press dents the button under the finger, a radio selection slides to the new choice, a reticle locks onto what you point at or tab to, a hold-to-confirm button charges and fires, an invalid field glitches, and a page changes with a blade that cuts across it. The controls underneath remain HTML form elements. DomLoom also provides custom popups and focus targets for some controls.

It is built on [HTML-in-Canvas](https://github.com/WICG/html-in-canvas) and on the effects host of [`@giuseppe-scotto-lavina/html-in-canvas-polyfill`](https://github.com/GiuseppeScottoLavina/html-in-canvas-polyfill). It runs on Chrome's own implementation (Chrome 157 and later) and, through the polyfill, in the browsers the polyfill supports that have WebGPU; anywhere else the same markup works as plain HTML. See [Browser support](#browser-support).

## Why DomLoom

- **For interfaces that should feel like a game:** web games and their menus, launch and event sites, dashboards meant to impress, portfolios, tools for players. Every interaction answers with motion, light and sound.
- **What CSS cannot do.** CSS moves, scales and clips whole boxes. DomLoom works per pixel on a picture of the live page: a shock front bends the lines of text it crosses, the old page breaks into blocks ahead of a blade, a removed panel shatters into shards that carry its own pixels, a magnifying glass really magnifies, and the new page stays clickable while the old one is still on screen.
- **Still HTML.** You write `<form>`, `<button>`, `<meter>`, `<details>`, ARIA tabs. No new component API to learn: DomLoom recognises the standard elements inside a `<loom-stage>`. Accessibility, form validation, autofill and frameworks keep working, and without WebGPU the same markup falls back to plain CSS.
- **Light at rest.** One canvas per stage, a shader built from the effects the page imports, and no frame rendered while nothing moves. Every component together: about 100 KB of JavaScript, minified and gzipped.

## See it

<table>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/ops.webp" alt="A tactical panel: Take a hit drops the hull bar at once, a shock bends the panel and a white trail drains; the shield loses a cell; Open uplink sweeps then fills; tabs change with a slanted blade cut." width="100%"></td>
<td width="50%"><img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/abort.webp" alt="A confirmed Abort mission: the panel's controls crack, hold for a beat, break into large shards that fall carrying their bars and labels, then ABORTED assembles in their place." width="100%"></td>
</tr>
<tr>
<td><b>Damage you can read.</b> <code>&lt;meter&gt;</code> and <code>&lt;progress&gt;</code> become game bars: a hit cuts the bar, shakes the panel and leaves a trail. ARIA tabs cut with a blade.</td>
<td><b>Irreversible, and it shows.</b> <code>exit: 'shatter'</code> breaks what an update removes into shards made of its own pixels.</td>
</tr>
<tr>
<td><img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/roster.webp" alt="A sortable table: clicking a column header sorts it and the rows fly on arcs to their new places, leaving streaks." width="100%"></td>
<td><img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/scope.webp" alt="A dense tactical map too small to read: a magnifying scope follows the pointer and enlarges labels, drone times and coordinates." width="100%"></td>
</tr>
<tr>
<td><b>Sort it, watch it move.</b> <code>&lt;table sortable&gt;</code>: the rows fly to their new places, and a click on a flying row reaches it.</td>
<td><b>Read what is too small.</b> <code>[loupe]</code> magnifies the live picture; a click inside the glass lands on what it shows.</td>
</tr>
<tr>
<td><img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/archive.webp" alt="A strip of cards: one turns under the pointer and its foil catches the light, round glass lenses move the strip and bend what is under them, a mouse throws it back, and a splitter is pulled to one side." width="100%"></td>
<td><img src="https://raw.githubusercontent.com/GiuseppeScottoLavina/dom-loom/main/docs/media/comms.webp" alt="A comms panel: a coded message is swept by a scan line and becomes readable, toasts slide in with a countdown, and an alarm sends a red shock that bends every line of text it crosses." width="100%"></td>
</tr>
<tr>
<td><b>Material you can handle.</b> <code>tilt</code> cards, a <code>carousel</code> that bends like film, <code>glass-for</code> lenses that refract the panel under them, and a splitter that gives.</td>
<td><b>News that lands.</b> Toasts, badges, ring gauges and <code>role="alert"</code>: an alarm shakes the panel it arrives in.</td>
</tr>
</table>

## Quick start

```sh
npm install dom-loom
```

For AI agents building a screen, the [DomLoom skill](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/skills/domloom/SKILL.md) has a finished app to copy, where only the words, the data and the colours change, and ten recipes for the moments that count: a page that turns, an item that flies to its row, a row that shatters, a chart that pours. It is short, so that a small local model can follow it too; the markup of every control and the framework recipes are in its [reference](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/skills/domloom/reference.md).

Import the stylesheet and the library once, in your app's entry module (with a bundler such as Vite), and serve the page from `localhost` or HTTPS, which WebGPU needs:

```js
import 'dom-loom/style.css';
import 'dom-loom';
```

Then put the controls that belong together in a stage:

```html
<loom-stage sound>
  <form>
    <label>Callsign <input name="callsign" required></label>
    <label><input type="radio" name="role" value="scout" checked> Scout</label>
    <label><input type="radio" name="role" value="medic"> Medic</label>
    <label>Altitude <input type="range" name="altitude" min="300" max="3000"></label>
    <label><input type="checkbox" role="switch" name="nv"> Night vision</label>
    <button hold="900ms">Deploy</button>
  </form>
</loom-stage>
```

There is nothing else to learn for the controls themselves: DomLoom recognises the standard elements inside a stage. **[The guide](https://giuseppescottolavina.github.io/dom-loom/guide/)** shows every feature with a live example and its code, and its [reference](https://giuseppescottolavina.github.io/dom-loom/guide/reference.html) lists every attribute, event, entry and function.

### Only what you use

`import 'dom-loom'` brings every component. To pay only for some, import the core and the components you use; each brings its behaviour, its drawing in the default skin and the compositor primitives it needs, and the shader is built from those primitives only.

```js
import 'dom-loom/core';     // <loom-stage>, transitions, buttons and hold, the focus reticle
import 'dom-loom/forms';    // choices, ranges, text fields, numbers
import 'dom-loom/table';
import 'dom-loom/tabs';
```

```css
@import 'dom-loom/base.css';
@import 'dom-loom/skins/holo/base.css';      /* standard HTML */
@import 'dom-loom/skins/holo/toast.css';     /* and the attribute components you use */
@import 'dom-loom/skins/holo/removable.css'; /* (a toast's dismiss button) */
```

| Entry (JavaScript, minified, gzip) | |
| --- | --- |
| `dom-loom/core` | 48 KB |
| `dom-loom/core` + `dom-loom/tabs` | 50 KB |
| `dom-loom/forms` | 54 KB |
| `dom-loom` (all) | 101 KB |

Measured with esbuild (`--bundle --minify`) and `gzip -9`, without the polyfill, which the first stage loads in its own chunk.

The stylesheets of the components that are not standard HTML: `toast.css` (with `removable.css`, which draws the dismiss button), `removable.css`, `badge.css`, `busy.css`, `rating.css`, `dropzone.css`, `combobox.css` (also used by `select`), `carousel.css`, `split.css`, `tilt.css`, `loupe.css`, `lit.css`, `fluid.css`, `vessel.css`, `overlay.css` (`dialog`, `popover`) and `menu.css` (with `overlay.css`). `base.css` covers the standard elements.

### What each element does

Components: `choice`, `range`, `field`, `number`, `forms` (the four), `dialog`, `popover`, `menu`, `select`, `gauge`, `tabs`, `details`, `table`, `current`, `rating`, `dropzone`, `removable`, `combobox`, `toast`, `alert`, `badge`, `busy`, `tilt`, `carousel`, `split`, `loupe`, `lit`, `fluid`, `water`, `vessel`. Cuts and exits: `curl`, `melt`, `shatter` (see Transitions). A component imported later (a lazy chunk) joins the stages already running. The polyfill and the effects host are loaded by the first stage that starts, in their own chunks.

| You write | What happens |
| --- | --- |
| `<button>`, `<summary>`, a link, a label of a radio or checkbox | Pressing dents it around the contact point (a small one, under about 48 px, around its centre); releasing sends a ring through it. A finger dents it after 60 ms, or as it lifts if sooner, and one that scrolls the page instead leaves no ring and no sound. A button with class `loom-plain` keeps the page's look (the skin does not style it) and still dents |
| `<button hold="900ms">` | The button only fires after a hold (pointer, or Space / Enter on it). It charges, shakes, and bursts when it fires; a tap is refused with a shake. An activation that nobody pressed (a screen reader's, Enter in a field) arms it instead, says "activate again to confirm", and a second one within 4 seconds confirms, so the button works for assistive technology that can only send a click. Screen readers hear "Press and hold, or activate twice, to confirm", in the page's language (see [Languages](#languages)) |
| Radios with the same name | The selection is a slanted fill that slides to the new choice, front edge first |
| `<input type="checkbox" role="switch">` | A knob that stretches as it travels; the track lights up |
| `<input type="checkbox">` | The box fills from the centre |
| `<input type="range">` | A liquid fill that sloshes with the thumb's speed, and a diamond thumb that brightens while dragged |
| Text fields, `<textarea>`, `<select>` | A scan line on focus, an underline that pulses while typing, a glitch when the field is invalid |
| `<input keystroke="glitch">`, `<textarea keystroke="glitch">` | Each character typed tears and settles into its letter, on its own line where the text wraps, in the accent colour and without a sound: the signal colour stays for errors. Off with reduced motion |
| Anything focusable | Lock-on brackets that fly to the hovered or keyboard-focused control. The last input wins: Tab takes the reticle from the mouse. The reticle stays inside the stage, pulled in where a control touches its edge (`bleed` on the stage gives it room). `reticle="focus"` (on the stage, or on any element in it) keeps it to keyboard focus: the pointer gets none there, for a page that marks the pointer its own way |
| `<meter>`, `<progress>` | A game bar. A drop cuts the bar at once, sends a shock through the whole stage and leaves a white trail that drains after a beat; a gain shows where the bar is going and fills toward it. A `<progress>` without a value sweeps; reaching the end flashes. Meters are cut into chips (`segments="5"` sets how many, `segments="0"` none) and take the colour of their region: `low`, `high` and `optimum` as HTML defines them |
| `<details>` | Opening slides what is below down and uncovers the body behind a scan line; closing shuts it upward and its last rows crumble. Clicks during the slide reach what is shown, including controls as they enter the picture. In an exclusive accordion (`name`) one body shuts while the other opens. The panel's height follows |
| `[role=tablist]` with `[role=tab][aria-controls]` and `[role=tabpanel]` | Tabs that work: click, arrow keys, Home and End select; panels are shown with `hidden`. The indicator stretches to the new tab, and the panel changes with a cut that runs the way you moved. Use `<button type="button" role="tab">` |
| Radio selection, tab indicator | While they move they are glass: the labels they slide over bend at their edges |
| `<table sortable>` | Every header of the first `<thead>` row becomes a sort button (`nosort` on a `<th>` opts out). Rows sort by `data-value` or their text, numbers as numbers, and fly to their new places on arcs; rows that leave the visible set crumble. `loom-sort` fires first (cancelable, to sort on a server), `loom-sorted` once the rows are in order |
| `<input type="number">` | Stepping turns the digits like the wheels of a counter: only those that change, each on a wheel of its own, the units first and the carry after them. Quick steps keep them turning, and at `min` or `max` the last one gives a little and comes back. Arrow keys and the wheel step it; so does a `<button aria-controls="its-id" data-step="1">` (or `-1`). With `step="any"`, `data-step` is an amount in the field's units and `data-step-by` on the field sets what an arrow key or a wheel notch adds (1 by default); the value lands on that amount's grid (105 + 10 is 110), within `min` and `max` |
| `[interval]` holding two `<input type="range">` | One track with two thumbs that cannot cross; the liquid runs between them |
| `<input list>` with its `<datalist>` | The browser's popup cannot be drawn into a canvas, so the stage opens its own listbox under the field (the ARIA combobox pattern: arrow keys, Enter, Escape). It opens on a click, on typing and on an arrow key, not when the field only gets the focus. It unfolds and folds with a scan line. When the stage has no room under the field, the list opens over the page instead, as for a `<select>` |
| `[removable]` (a tag, a chip, a list item) | Gets a remove button (also Delete or Backspace on it). Removing crumbles it and the rest flies into the gap; `loom-remove` fires first (cancelable). A removable element that is added assembles block by block. `removable="row"` does the same for an element that is not a chip (a table row, a grid row): it keeps its own look, and only the remove button is styled. A remove button the page supplies (`button.loom-remove` inside the element) keeps its label and its content |
| `[removable][exit="shatter"]` (`dom-loom/shatter`) | The removed element breaks into Voronoi shards that fly off instead of crumbling; the rest still flies into the gap |
| `[dropzone]` holding an `<input type="file">` | Files dragged over it pull the panel into a vortex at the pointer; dropped, they go to the input (its `change` fires) and the vortex collapses |
| `[rating]` around a radio group | Stars: pointing previews, choosing lights them up one after another |
| `[toasts]` (a list or a box) | Each child is a toast: it assembles, counts down (`data-timeout`, 5 s by default) with a bar of light, holds while pointed at or focused, and crumbles when the time is up or it is dismissed. Toasts whose time runs out while others are leaving wait for them, then leave together. `data-tone` is `good`, `warn` or `bad`. The region is made a polite live region. `toasts="viewport"` is for a page's notifications: in a `<loom-stage bare>` of its own, the list sits at the bottom centre of the viewport, above the page, across the width of a phone; `--loom-toasts-bottom` (16px) raises it above a bar the page keeps at the bottom |
| `role="alert"` | When an alert appears or its text changes, it lands with a shock and its text tears for a moment |
| `[badge]` | When its number changes, it pings (up and down sound and light differently) |
| `aria-busy="true"` | The placeholder content is drawn as blocks and a scan passes over it while busy; when it is no longer busy the real content assembles block by block |
| `<progress ring>`, `<meter ring>` | A ring instead of a bar, with the same damage trail, gain preview, segments and sweep |
| `[tilt]` (a card) | Turns toward the pointer in perspective, with a shadow and a glare; in holo its foil lights up the edges of the content as it turns. Its content stays clickable where it is drawn. It settles flat without swinging back, and in a scroller it shows only where the scroller shows it; when the scroller moves under a still pointer, the card under the pointer turns |
| `[carousel]` (a scroll container) | Scroll-snapping strip that the mouse can drag; buttons with `aria-controls` and `data-step` move it a slide. While it moves it curves like film, the more the faster. At its ends it bounces where the system does (iOS); `overscroll-behavior-x: none` on it in your CSS makes it stop there. Without native HTML-in-Canvas (Safari), avoid `:active` rules that match the strip or its slides (`.card:active`): a press there redraws the strip, and the drag that follows stutters. Rules for other elements do no harm. |
| `[split]` holding a pane, an `<hr>` and a pane | The `<hr>` is a window splitter: drag it, or focus it and use the arrow keys, Home and End (`aria-valuemin`, `aria-valuemax`, `aria-valuenow` in %). Pulled past a limit, the panes stretch like rubber and spring back |
| `[loupe]` (a table, a block of small text; `dom-loom/loupe`) | A magnifying glass follows the mouse over the element: `loupe="3"` sets the magnification (default 2), `loupe-size="160"` its diameter. The glass really magnifies the picture, and a click inside it lands on the magnified element. On touch, press and hold shows the glass above the finger; a plain tap is left alone |
| `[lit]` (a bordered panel; `dom-loom/lit`) | The pointer is a point light: text and borders emboss under it. `lit="0.6"` sets the intensity |
| `[fluid]` (a readout panel; `dom-loom/fluid`) | Dragging the pointer across it stirs the content like water, and it settles. `fluid="0.5"` sets the strength. The holo skin sets `touch-action: pan-y pinch-zoom` on it, so a finger stirs sideways and still scrolls and zooms the page; give the element the same in a custom skin |
| `[water]` (a header, a picture; `dom-loom/water`) | It lies under water: a slow swell bends it by a pixel or two, and caustics wander over it. `water="0.5"` sets the strength. It is the one effect that moves without the user, so it rests by itself (no frames): after `water-idle` seconds (20; `0` for never) without a pointer, a key or a scroll, off screen, in a hidden page and behind a modal dialog; the next move wakes it. Set `fps` with it. `fluid` on the same element lets the pointer stir it too |
| `[vessel]` (a stacked chart; `dom-loom/vessel`) | Its children are layers of liquid, the first at the bottom: `<i data-key="corn" style="--share: 30; background: #8ea37b"></i>` is 30 % of the height. A new layer is poured in: the others make room, a stream falls through what floats on it, heaps up and spreads, and the waves settle. One that goes runs off while the rest sinks into its place. When only the shares change, the layer that grows most is poured; when `vessel-by` changes with them (`weight` to `cost`) nothing is, and the layers go to their new places. At rest, and without WebGPU, plain CSS draws them. A vessel that the page draws again goes on from the old levels when it has the same name (`vessel="mix"`), and `data-key` names a layer across changes. Give the numbers in text next to it and `aria-hidden="true"` to the vessel |
| `[vessel][ring]` | The same chart rolled up into a ring: it fills clockwise from twelve o'clock, and what is poured runs down from there. `--vessel-ring` (a length, 24 px) is how thick it is; it is 160 px wide unless you give it a width. The middle is free for a total, over the ring in the same grid cell. The empty part has the vessel's `background`: lighten it where it can stay empty, it is nearly invisible on a dark panel |
| `<dialog>` or `[popover]` holding `<loom-stage overlay>` | The stage is transparent around its panel (cut corners are cut out) and opens from a line of light; `overlay="left"`, `"right"`, `"top"` or `"bottom"` opens it from that edge (a drawer), and `overlay="zoom"` opens the whole panel at scale, from 94 % as it fades in (the compositor scales it, so clicks land where they are seen; without WebGPU it fades in). An overlay is as wide as its content unless the page gives its stage a width, and an overlay that waited in a closed dialog starts to open only once its first picture at its own size is drawn. A dialog closed by Escape, a `<form method="dialog">` or a `command="close"` button shuts first, then closes, with its `returnValue`; a popover shuts first when a `command="hide-popover"` button or a menu closes it. `dialog.close()` and `hidePopover()` from a script close at once, and so does a popover dismissed by a click outside. While an overlay shuts, the page under it takes the presses, but for the second press of a double click, which goes nowhere: a button that closes a dialog submits its form once |
| `[role=menu]` in a popover's overlay stage | The ARIA menu pattern: the first item takes the focus; arrows, Home, End and a letter move it (a light follows); `menuitemcheckbox` and `menuitemradio` toggle; choosing shuts the menu with motion, and so do Escape and Tab; the focus returns to the button; a double click chooses once. A popover opened by a `popovertarget` button is anchored under it (above if there is no room) and opens from that side |
| `<select>` | A pointer opens the stage's own list (the browser's popup cannot be drawn into a canvas), a mouse as it presses, a finger as it lifts, so that a scroll that starts on a select opens nothing: inside the stage when it fits under the select, otherwise over the page, in a popover in the top layer with an overlay stage of its own, anchored to the select (above it when the viewport has no room below). The page never moves, and the list unfolds and folds, or opens and shuts like an overlay; from the pick on, a press goes to what is under it, so the next select opens at the first tap. The popover is a child of the stage, next to its canvas: a style the page gives to the stage's descendants reaches it too. On touch browsers the select gets a combobox trigger (see [Mobile forms](#mobile-forms-and-the-on-screen-keyboard)). Desktop keyboard navigation uses the native select until the stage list opens |
| `aria-current` in a list | The current page of a `<nav>` list, the place in a `nav[aria-label=breadcrumb]`, or the step of an `<ol>` with `aria-current="step"`: the marker stretches over when it moves, and a stepper's beam runs up to the current step. `current="line"` on a page's own navigation (on the `nav` or its list) keeps the links' look and marks the current one with a line on its bottom edge, which slides to the next |

### Experimental effects

Since 0.8.0, and they may still change. The full `dom-loom` entry leaves them out: import each one by name. They are visual only, and draw nothing with reduced motion or without WebGPU. The demo shows each at one moment.

| Entry | What it does |
|---|---|
| `dom-loom/transport` | `transfer(from, to)`: the pixels of an element fly to where its value goes, also from a dialog that shuts to the page under it |
| `dom-loom/trail` | `trail(from, to, { color, duration, delay, power, burst, signal })`: a streak of light runs from one element to another, across stages and out of a dialog that shuts, and lands with a ring and sparks. Resolves `true` as it lands, `false` when there is nothing to see |
| `dom-loom/glint` | `glint(el, { color, direction, duration, delay, cover })`: a light passes over a number, a row or a card that has just changed; letters, bars and edges catch it |
| `dom-loom/splash` | `splash(el, { at, strength, color })`: a drop falls on what an element shows, and its rings bend the picture. `[fluid]` swirls too, and the layers of a `[vessel]` rock |
| `dom-loom/organic` | `stage.transition(update, { scope, style: 'organic' })`: one solid shape flows into another |
| `dom-loom/glass` | `<loom-stage glass-for="prev next">`: buttons above the stage become lenses over its content |
| `dom-loom/magnetic` | `[magnetic]`: the panel is drawn in around a control on hover and focus |
| `dom-loom/material` | `scorch(el)`: a bar heats with the pace of the hits. `[emissive]`: a click lights the panel around the button, `flare(el)` when something is done. `[hologram]`: a line drawing floats in planes and lands |
| `dom-loom/portal` | `[portal="id"]`: a live inset of another element of the stage, with `portal-zoom` and `portal-focus` |

Each has a live example in [the guide's page on material effects](https://giuseppescottolavina.github.io/dom-loom/guide/materials.html); their markup, limits and tests are in [the material engines notes](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/docs/material-engines.md).

### Transitions

```js
const stage = document.querySelector('loom-stage');
await stage.transition(() => showReceipt());
```

It works like `document.startViewTransition(update)`. The compositor keeps a picture of the old content, runs `update`, then cuts to the new content with a slanted blade; ahead of the blade the old page breaks into blocks that are blown away. Elements with the same `view-transition-name` (or `data-morph`) in both states fly on an arc from the old place to the new one, leave a streak, and reassemble line by line. Unlike a native view transition, the new page is live while this plays: a click on a flying element reaches that element, and the old page takes no input.

`stage.transition(update, { scope: element, direction: -1 })` cuts only the region of `scope` (an element or a list of them, measured before and after the update), right to left.

`stage.transition(update, { morph: elements, cut: false })` has no blade: the listed elements fly from where they were to where they are after `update` (a reorder, a move to another column), and those that are no longer shown crumble where they were. Pass a function that returns the list, `morph: () => list.children`, when `update` also adds elements: it is read before and after, and the new ones assemble block by block.

`stage.transition(update, { style: 'curl' })` (`dom-loom/curl`) swaps the blade for a page turn: the old page peels away from one side, over the new one, which is live underneath. `scope` and `direction` work as for the blade (`direction: -1` peels from the right). `{ style: 'melt' }` (`dom-loom/melt`) drips the old page down and reveals the new one from the top. Without the entry the style is not registered and the blade is used.

`stage.transition(update, { morph: elements, exit: 'shatter' })` (`dom-loom/shatter`) breaks the elements that `update` removes into shards instead of crumbling them.

#### A page stage, for an app's views

`<loom-stage page>` wraps an app's main view (the content of `<main>`, whatever its height) to change views with a transition:

```html
<main>
  <loom-stage page id="views">…the current view…</loom-stage>
</main>
```

```js
await views.transition(() => renderView('recipes'), { style: 'curl', direction: 1 });
```

- At rest it is plain HTML: no canvas, no compositor, no skin, and no cost when the view changes with the user's input. The stages inside it work as usual (a stage can hold stages).
- `transition()` moves the visible part of the view, from the stage's top (or the top of the screen) to the bottom of the viewport, into a canvas of that size, whatever the height of the view. The blade, `curl` or `melt` cut runs over it with the stages inside shown as they are, `data-morph` elements visible in both views fly (only `data-morph` is read in a page stage), and the new view takes clicks during the cut.
- The stages inside the view hold still while it turns: a gauge, a pool of water or a line of light would have the whole view drawn again at each of its frames. They go on as soon as the turn is over.
- When the view is the page's again, each stage in it stays visible, and a narrow light scan crosses its existing content. It does not hide the picture. Reduced motion, `boot="none"` and a skin with `boot: null` suppress the scan.
- For a change within the view (a card removed, added or moved), `{ morph: () => view.querySelectorAll('.card'), cut: false, stay: true }` leaves the page where it is scrolled; only the elements on screen move. `discard(card)` does it for a removal.
- Without `stay`, the new view shows from its top. The page scrolls to its top for a stage in the first screen (an app's main view), else to the stage's top, as far as the new view lets it, and nothing moves when the transition ends.
- `update` waits for a press under way, on the view or elsewhere in the page (a nav), so its click is not lost: 1.2 s at most.
- With reduced motion, without WebGPU, or with `static`, `update` runs at once.
- On the polyfill the pictures of the old and the new view are made on the main thread, where they compete with the other stages of the page (a nav's press). There the canvas has one pixel per CSS pixel for the transition, a quarter of the pixels of a DPR-2 screen: `transition-dpr="2"` asks for more, `transition-dpr="0.5"` for fewer. On Chrome's own HTML-in-Canvas, which makes them on the GPU, it has the screen's density. At rest the view is plain HTML, at the screen's density.
- While its canvas comes in, the stages outside the page stage (a nav) stay live. On the polyfill the old view stays too, as the HTML it is: a press, typing or a scroll there still works, and the view changes after it. On Chrome's own HTML-in-Canvas a view transition holds the view for those frames: the stage's own where Chrome has `Element.startViewTransition()`, else the document's, and then the whole page draws no frame while Chrome takes its picture.
- On the polyfill the canvas and its GPU memory (about 20 MB, 80 at `transition-dpr="2"`) are kept for 30 s after a transition, so the next one starts sooner.

### Attributes and API

| | |
| --- | --- |
| `sound` | Procedural interface sounds (WebAudio, no files), after the first gesture in the stage |
| `haptics` | Short vibrations where the device has them: toggles, tabs, ratings, a completed hold, a hit or a gain on a bar, an alert, a file drop |
| `static` | No compositor: plain DOM styling only. Put on or taken off at any time, the content leaves the canvas or goes back in with its values, focus and listeners, and `stage.ready` follows |
| `bare` | No panel: no background, padding or frame, and the canvas is transparent, so the page shows through. For a stage around a layout element (a nav in a header) or a page's toasts |
| `page` | A page stage, around an app's main view: plain HTML at rest, drawn only for its transitions (see [A page stage](#a-page-stage-for-an-apps-views)) |
| `transition-dpr` | On a page stage: the canvas pixels per CSS pixel of its transitions, at most the screen's and 2. Default 1 on the polyfill, the screen's density on Chrome's own HTML-in-Canvas. `stage.transitionDpr` reads the value in use and sets the attribute |
| `boot="none"` | The stage starts without the boot sweep: its content shows at once when the compositor takes over. It also suppresses the light scan after a page transition. On the stage, or on an element around stages (`<html>` while an app starts, so that it opens still; stages that start after it is removed sweep as usual) |
| `bleed` | Room around the content for what the stage draws past its controls (the reticle around the first and last link of a nav), without moving the layout: the stage reaches `--loom-bleed` (12px) past its box on each side and pads its content by as much. `bleed="inline"` or `bleed="block"` does it on one axis. Set it in the markup: a stage that sizes to its content measures it when it starts |
| `fps` | The most frames a second the stage draws: `fps="30"` on it, or on the nearest element around it (on `<html>` for a whole app), to spare the GPU and the battery. The motion keeps its speed. A stage's own value is followed as it changes; one around it is read when the stage starts. Without it a moving stage draws at the display's rate |
| `fill` | The stage's parent sets its height (a stretched flex or grid item, a fixed height) and its content takes all of it: one child (a nav, a toolbar) fills the box. Not for a stage that should shrink with its content |
| `loading="lazy"` | Keeps the HTML interactive and starts the GPU within three screens of the viewport (240 CSS pixels across), one stage at a time, nearest first, after those on screen, so that it is ready before it is seen however fast the page scrolls. A stage out of sight starts even while the page scrolls; one already on screen waits for scrolling to pause. Focus, a pointer press or switching to `eager` starts it immediately. The default is eager. |
| `stage.ready` | Resolves with `'webgpu'` or `'dom'`. Reading it explicitly starts a lazy stage, as does supplying React's `onReady`. |
| `stage.transition(update, {scope, direction, morph, cut, style, exit, stay, view})` | See above; `morph` is a list of elements or a function that returns it; `stay` keeps a page stage's scroll; `style` is `'curl'` or `'melt'` (a cut drawn in place of the blade), `exit` is `'shatter'`; `view`, a name, on a page stage: of the views asked for by name while the page turns only the last one is built. Resolves when the transition has ended, with `view` to whether that view is the one that shows |
| `stage.atRest()` | A promise for the moment when nothing moves the content any more and it has its own size: measure, scroll or test then |
| `skin` | The skin that draws the stage (default `holo`) |
| `stage.discard(el, update?, {exit})` | Removes an element with motion: it crumbles (`exit: 'shatter'` breaks it into shards), and what follows it flies into the space it leaves. A framework passes `update`, which removes it from its state. A list of elements goes in one motion |
| `stage.roll(input, update, direction?)` | Changes the value of a field with its digits turning, as a step of an `<input type="number">` does: for a field that your code sets or steps (a preset, a text field with its own buttons). `update` sets the value, and is the place for your events; a `direction` under 0 turns the other way. With `font-variant-numeric: tabular-nums` on a text field only the digits that change turn. Resolves with whether the value has changed |
| `stage.reopen()` | On the stage of a dialog or a popover (`overlay`) that is shutting: it opens back from where it is, and does not close. For a dialog that asks one thing after another: it is still `open` while it shuts, so `showModal()` does nothing then. Returns whether it was shutting |
| `stage.reveal(el, { from, after, color })` | Has an element that was just added assemble block by block, `from` the point where something lands on it, once `after` (a promise) settles, with a front of light in `color`. What it leads down takes presses all the way, where it is seen. Returns whether the stage draws it |
| `stage.mapPoint({x, y})` | The point of the live content shown at a visible point of the stage (CSS px), `null` where no element is shown |
| `data-renderer`, `data-mode` | `webgpu` / `loading` / `dom`; and, while the compositor runs, `native` (Chrome's own HTML-in-Canvas), `native-bridged` (an earlier native draft that the polyfill completes) or `polyfill` |
| `loom-fallback` event | The compositor failed and the stage went back to plain DOM; `detail.error` says why |

### Languages

DomLoom names the controls it adds and announces holds for screen readers: "Remove Garlic", "Dismiss", "Sort by Level", "Resize panes", "Press and hold, or activate twice, to confirm". Each name is in the language of its element (its nearest `lang`, else the page's). English and Italian are built in; `defineStrings` adds a language or changes some of its words, and the words a language leaves out are English. A label or description the page sets itself always wins.

```js
import { defineStrings } from 'dom-loom';

defineStrings('de', {
  remove: (label) => `${label} entfernen`,
  dismiss: 'Schließen',
  sortBy: (label) => `Nach ${label} sortieren`,
  resizePanes: 'Bereiche anpassen',
  holdHint: 'Gedrückt halten oder zweimal aktivieren, um zu bestätigen',
  holdArmed: (label) => `${label}: zum Bestätigen erneut aktivieren`,
});
```

## Browser support

| Path | Where | What you get |
| --- | --- | --- |
| Native HTML-in-Canvas + WebGPU | Chrome 157 and later | Every effect. The polyfill's core is not downloaded. |
| Polyfill + WebGPU | Where the polyfill runs and the browser has WebGPU: Chrome 130 to 156, Safari 27+ on macOS, Safari on iPadOS 26+, Firefox 155+, Chrome for Android 130+ | Every effect, through the polyfill's snapshots. DomLoom is tested on Chrome (native and polyfill paths), Safari and Firefox on macOS, Safari on an iPad and Chrome on an Android phone. Edge is not tested yet. |
| No WebGPU, a GPU failure, forced colours | Any browser | The same HTML, styled in plain CSS. Holds, validation, tabs, sorting and transitions (as an instant swap) still work. |

With `prefers-reduced-motion`, springs snap, transitions swap at once and nothing shakes.

## Security

DomLoom sends nothing anywhere, stores nothing, and never turns text into markup or code. It works under a strict Content-Security-Policy, with no `'unsafe-inline'` or `'unsafe-eval'`:

```text
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'
```

- `data:` in `img-src` is for the pictures DomLoom draws from. Without it a stage on the polyfill path stays plain HTML.
- `connect-src` is for the polyfill, which reads the page's own stylesheets, fonts and images again to draw them. When they come from another host, name that host here too, and have it answer with CORS.
- A picture from `URL.createObjectURL()` inside a stage needs `blob:` in `img-src`. Put it in `connect-src` too: the polyfill reads the picture again. Without it the browser reports a refusal in the console, and the polyfill draws a copy of what the page shows, of 4 million pixels at most and with an animation as one still frame. (Before polyfill 1.1.27 the picture was missing from the drawing.)
- `require-trusted-types-for 'script'` works as well.
- Safari 27 reports a refused inline style in the console for a `<select>`, on any page with `style-src 'self'`, with or without DomLoom. Nothing is missing from the page.
- A `style="…"` attribute in your own markup, such as the `--of` of a vessel's layers, needs `'unsafe-inline'` in `style-src`, or `el.style.setProperty()` from your script.

This is the policy the test suite runs under, in Chrome (both paths), Firefox and Safari (`npm run test:csp`). What people type is yours to handle: put it in the page with `textContent`, or escape it. The dots of a password field are drawn as dots. To report a problem, see [SECURITY.md](SECURITY.md).

## Mobile forms and the on-screen keyboard

DomLoom manages the interaction and rendering of controls inside a stage. The application manages field values, validation rules, focus destinations, layout and scrolling of the page or modal. On-screen keyboard visibility depends on the application's scroll containers, fixed or sticky regions and the browser's visual viewport. There is no global keyboard-scrolling controller in DomLoom.

### Use the actual form controls

- Wrap every group that should use DomLoom, including toolbars, header selectors and dialogs. A page stage alone only enhances transitions between views. For example, use a small bare stage for the language selector.

  ```html
  <loom-stage bare>
    <label>Language
      <select name="language">
        <option value="it">Italiano</option>
        <option value="en">English</option>
      </select>
    </label>
  </loom-stage>
  ```

- Import `dom-loom/select` for single selects and `dom-loom/combobox` for searchable `input[list]` controls, or import the full entry. Keep the native labels, names, options and `input`/`change` listeners. Choosing a searchable text suggestion emits input and change immediately; the browser can also emit its native text-field change on blur. Keep updates idempotent and perform one-time actions such as adding a recipe line on explicit form submission.
- Preserve the identity of editable elements when updating results, totals or validation. Replacing a focused node, assigning its value on every keystroke or repeatedly forcing its selection can destroy the caret, including when a framework re-renders. Preserve the raw editing string until a valid value can be committed.
- Use `type="number"` for native numeric stepping when its editing behaviour suits the form. It does not expose `selectionStart`, `selectionEnd` or `setSelectionRange()`. If precise caret editing and partially entered decimal values are required, use `type="text" inputmode="decimal"` and implement parsing, validation and any step buttons in the application. DomLoom's built-in `data-step` behaviour targets number inputs. Set `enterkeyhint` according to the form's intended action, and test that action rather than intercepting all Enter keys.
- Use `focus()` for an intentional focus destination. Avoid selecting an entire existing value on every focus when users need to append or delete a few characters. With a native text field, an initial caret at the end can be set using `setSelectionRange(value.length, value.length)`.

### Touch select focus and release compatibility

When a select takes the focus on an iPad, also from the arrows over the keyboard, the operating system opens its own picker. So on touch browsers DomLoom takes the native single select out of the focus order and supplies a focusable combobox trigger (`[data-loom-select-trigger]`). The original select remains in the form and keeps its value, options, constraints and name; input and change events are delivered on that original element. Desktop keyboard activation can still use the native popup before a DomLoom list opens.

Applications using the new trigger should target the visible combobox for user interaction and read the original select for its value. Do not remove the generated trigger, clear its inert state, invoke `showPicker()` or add per-field focus/blur workarounds to suppress the operating system picker. An explicit focus on the original select is ineffective while it is inert. If an application needs to focus this control programmatically, use the generated adjacent combobox trigger when present, for example `(select.nextElementSibling?.matches('[data-loom-select-trigger]') ? select.nextElementSibling : select).focus()`. Multiple selects and selects with a visible list (`size > 1`) retain their browser behaviour.

### Keep the focused field visible

On a touch device, the keyboard may shrink `visualViewport.height` while the layout viewport retains its height. Focus can move between inputs without a keyboard resize, and Safari may report viewport scroll notifications after the first page scroll. On a physical iPad, a scroll from 0 to 411 CSS pixels produced both `visualViewport.pageTop = 411` and `visualViewport.offsetTop = 411`. Adding the latter to the document scroll counted the same movement twice and caused an unwanted reverse scroll. In the physical-device retest, the focused quantity moved to 168–198 CSS pixels within the 320-pixel-high visible area with one document scroll.

For DOM rectangles measured with `getBoundingClientRect()`, compute the visible top from document coordinates. For a document-scrolling form, a geometry helper can be written as follows.

```js
function revealDelta(field, view = window.visualViewport) {
  if (!view || field !== document.activeElement) return 0;
  const top = view.pageTop - window.scrollY;
  const rect = field.getBoundingClientRect();
  const bottom = top + view.height;
  if (rect.top >= top && rect.bottom <= bottom) return 0;
  const available = Math.max(0, view.height - rect.height);
  return Math.round(rect.top - top - available * 0.58);
}
```

Call this after the on-screen keyboard has actually reduced the visible area and the focus and layout have settled. The calculation is for a document-scrolling form with a field small enough to fit in the viewport. For a modal or a nested scroller, intersect its visible bounds with the visual viewport and scroll that container.

- Schedule the reveal on `focusin` as well as keyboard resize, including when accessory arrows change the field while the keyboard stays open. A compatibility click following focus must not discard the pending reveal.
- Allow the first reveal to proceed within a bounded time even if viewport scroll events keep arriving. After scrolling, remeasure the actual focused field using the same coordinate system. Correct a genuinely hidden field at most once more during the settling window. A working document-scroll policy in BoilieLab uses a 300 ms settling delay capped at 650 ms, then checks at 120 ms intervals on notifications for up to 1.2 seconds. Treat these timings as a starting point for the application layout. Never scroll indefinitely in response to your own scroll events.
- Keep sufficient document scroll range, for example a temporary bottom spacer in the page layout after the main content, outside the stage canvas. Do not repurpose the stage's own `.loom-source::after` pseudo-element. Retain it while focus moves between fields with the keyboard open, remove it when the keyboard closes and cancel pending corrections on manual drag or wheel input.
- Keep native dialogs in the top layer with their own overlay stage. Size and position the dialog against the visual viewport, then reveal a field by scrolling the dialog content. Avoid adding a competing document scroll handler for fields in an open dialog.
- Avoid hard-coded keyboard heights or treating a pinch zoom as keyboard appearance. Test the actual layout and browser geometry. The sample calculation is part of an application-level reveal policy, not an automatic scroll controller.

### Regression checks

Exercise user actions, not just equivalent value assignments. A test using `selectOption()` or assigning `input.value` can verify data processing while missing a broken tap, native picker, caret or focus transition.

- Tap the visible select, choose an option, verify the value and a single change event, reopen it and navigate away with one tap. Exercise keyboard focus and activation as well.
- Enter `100`, append a zero using the caret, delete one digit at a time, clear the field and type a new decimal. Verify validation, selection, submission and that the focused node survives state updates.
- With a long form, tap fields near the bottom with the keyboard closed, navigate forward and backward between fields with it open, close it and scroll manually. Verify the focused field stays within the actual visual viewport and that the scroll settles without oscillation.
- Simulate delayed resize, repeated scroll notifications and reordered focus/pointer events. Replay the inconsistent `pageTop`/`offsetTop` report above and assert that the field remains visible after a single scroll. Run the application tests on phone and tablet layouts and with a static stage.
- For rendering regressions, compare the affected control on the native and polyfill paths with the DOM fallback. Record the browser, package versions, renderer and exact user action. A simulated visual viewport or touch profile cannot verify the real operating system keyboard. Confirm keyboard opening, both accessory arrows, picker dismissal and manual scrolling on a physical iPad when iPadOS is a target.

## FAQ

**Why not CSS animations, or the View Transitions API?**
They animate boxes: move, scale, fade, clip. DomLoom's effects work on the pixels of the live page (bending text under a shock, shattering a panel into shards of itself, refracting labels under moving glass, magnifying), and they stay interactive while they play: the input mapper sends a click to the element drawn under the pointer, even mid-flight. A view transition shows a screenshot that takes no input until it ends.

**Is it accessible?**
The browser's form controls remain the source of values, form validation and submission. Some controls use DomLoom's custom listbox and focus management, so test keyboard and assistive activation on the target device. A hold-to-confirm button also confirms with a double activation, for assistive technology that can only send a click. Reduced motion and forced colours are honoured. The browser suite compares the accessibility tree with and without the GPU.

**What does it cost?**
About 100 KB of JavaScript (minified, gzip) for every component, 48 KB for the core; import only the components you use and the shader is built from their primitives alone. One canvas per stage, one GPU device for the page, and no frame at rest. On Chrome 157+ the whole demo loads about 160 KB of JavaScript, gzipped.

**Does it work with React, Vue, Svelte?**
Yes: `<loom-stage>` is a custom element. React and Vue have small helpers (`dom-loom/react`, `dom-loom/vue`) that flush your state updates inside a transition. See [Frameworks](#frameworks).

**Can it look different?**
The look is a skin: draw hooks that turn each control's state into compositor primitives, plus a stylesheet for the controls at rest. `holo` is the default; you can theme it with CSS custom properties or [write your own](#skins).

**I build with an AI agent.**
Point it at [the DomLoom skill](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/skills/domloom/SKILL.md). It is in the package too, in `node_modules/dom-loom/skills/domloom/`: a finished app to copy, ten recipes, a reference and the checks to run in a browser. A small local model does best with the copy: it only rewrites `content.js`.

## Frameworks

`<loom-stage>` is a custom element and works in any framework. Two things need care. A transition keeps a picture of the page before your update, so the update must be in the DOM when it returns. And DomLoom changes the DOM of a sorted table or a removed chip only when nobody else owns it: in a framework, cancel `loom-sort` and `loom-remove` and change your state instead, inside a transition or a discard.

**React** (`dom-loom/react`). React owns the rows here, so the component cancels DomLoom's own sort and sorts its state inside a transition:

```jsx
import { useRef, useState } from 'react';
import { LoomStage, useLoomEvent, useLoomTransition } from 'dom-loom/react';
import 'dom-loom/style.css';
import 'dom-loom/table';

const PLAYERS = [['Ivy', 12], ['Bram', 31], ['Osei', 7]];

export function Roster() {
  const stage = useRef(null);
  const [players, setPlayers] = useState(PLAYERS);
  const [sort, setSort] = useState(null);
  const transition = useLoomTransition(stage); // flushes your update inside the cut

  useLoomEvent(stage, 'loom-sort', (event) => {
    event.preventDefault();
    const { column, direction } = event.detail;
    const sign = direction === 'ascending' ? 1 : -1;
    const rows = [...stage.current.querySelectorAll('tbody tr')]; // before the update
    transition(() => {
      setSort({ column, direction });
      setPlayers((list) => [...list].sort((a, b) => (a[column] > b[column] ? sign : a[column] < b[column] ? -sign : 0)));
    }, { morph: rows, cut: false });
  });

  return (
    <LoomStage ref={stage} sound>
      <table sortable="">
        <thead>
          <tr>
            <th aria-sort={sort?.column === 0 ? sort.direction : undefined}>Player</th>
            <th aria-sort={sort?.column === 1 ? sort.direction : undefined}>Level</th>
          </tr>
        </thead>
        <tbody>
          {players.map(([name, level]) => <tr key={name}><td>{name}</td><td>{level}</td></tr>)}
        </tbody>
      </table>
    </LoomStage>
  );
}
```

`useLoomDiscard(stage)` does the same for a removal: cancel `loom-remove`, then `discard(element, () => setItems(…))`. Write DomLoom's attributes as strings in JSX (`sortable=""`, `hold="900ms"`); the types in `dom-loom/react` declare them.

**Vue** (`dom-loom/vue`). Tell Vue that `<loom-stage>` is a custom element, in the app (runtime templates) or in the compiler (single-file components), and use the composable in a component:

```js
// main.js
import { createApp } from 'vue';
import { DomLoom } from 'dom-loom/vue';
createApp(App).use(DomLoom).mount('#app');

// vite.config.js
import vue from '@vitejs/plugin-vue';
import { isCustomElement } from 'dom-loom/vue';
export default { plugins: [vue({ template: { compilerOptions: { isCustomElement } } })] };

// a component's <script setup>, with <loom-stage ref="stage"> in its template
import { ref } from 'vue';
import { useLoomStage } from 'dom-loom/vue';
const stage = ref(null);
const { transition, discard } = useLoomStage(stage); // waits for nextTick inside the cut
```

Svelte, Solid, Angular (with `CUSTOM_ELEMENTS_SCHEMA`) and plain HTML use the element directly. TypeScript types ship with the package.

## Skins

A skin's rules have no specificity (they are written with `:where()`), so any rule of the page wins over them without `!important`, and a button with class `loom-plain` keeps the page's look altogether. A skin decides how a stage looks, moves and sounds. The behaviours (pressing, holding, selecting, sorting, validating) are the same for every skin: they compute what a control is doing and hand that state to the skin's draw hooks, which turn it into compositor primitives. `holo`, the holo-kinetic material above, is the default skin.

```js
import { defineSkin, PILL, RING, ADD } from 'dom-loom';

defineSkin({
  name: 'mine',
  tokens: { accent: ['--mine-accent', '#ffcc00'], bg: ['--mine-panel', '#ffffff'] },
  roles: { hot: 'accent', rim: 'accent', bg: 'bg', void: 'bg' },
  shader: { scanlines: 0, chroma: 0.3, crumble: 0, hatch: 0 },
  draw: {
    press(scene, { rect, depth }, { colors }) {
      scene.push(PILL, rect, [4, 0, 8, depth * 0.3], colors.accent, ADD);
    },
  },
  sounds: { press: () => {} },
});
```

```html
<loom-stage skin="mine">…</loom-stage>
```

Draw hooks receive `(scene, state, ctx)`; `ctx` holds `colors` (from `tokens`), `now`, `reduced`, `whole` (the stage's rect), `durations` and `stage`. A hook a skin leaves out draws nothing. The hooks and their state:

| Hook | State |
| --- | --- |
| `reticle` | `rect`, `alpha`, `flash` |
| `press` | `rect`, `point`, `depth`, `released`, `t` (ms since release), `strength`. A press is `released` when its click lands. One that ends without a click (the pointer lifts elsewhere, the finger scrolls) never is: its `depth` goes back to 0. The keyboard's and a `hold` button's are as they are let go |
| `charge`, `burst`, `nudge` | `rect`, and `progress` and `holding`, or `t` |
| `choice` (radio group) | `rect`, `alpha`, `motion` (the rect's springs, for speed) |
| `indicator` (tabs) | `rect`, `alpha`, `motion`, `list` (the tablist) |
| `switch`, `checkbox`, `toggled` | `rect`, and `position`, `velocity`, `on`, or `amount`, or `t`, `on`, `select` |
| `range` | `rect`, `value`, `drag`, `slosh` |
| `field` | `rect`, `scan`, `focus`, `typing`, `invalid`, `glitch` |
| `keystroke` | `rect`, `lines` (true in a `<textarea>`), `marks`: the characters typed last, each with `x`, `y` (the middle of its line), `width`, `size` (its font size) and `t` |
| `gauge` | `rect`, `kind`, `fill`, `trail`, `gaining`, `tone` (0 good, 1 caution, 2 bad), `segments`, `indeterminate`, `hit` (`amount`, `t`, `from`, `to`; `wave`: of the hits under way, the one that may move the whole stage), `complete` |
| `current` | `rect`, `alpha`, `motion`, `value` (the `aria-current` value), `items`, `index`, `list` |
| `sorted` | `rect`, `t`, `direction` |
| `reveal` (details) | `column`, `line`, `shown`, `k`, `opening` |
| `rolled` (number), `unfold` (listbox) | `rect`, and `t`, `direction`, or `line`, `k`, `opening` |
| `rating` | `stars` (rects), `value`, `hover`, `lit` (ms since each star lit) |
| `drop` | `rect`, `point`, `pull` (0..1 while files hover), `dropped` (ms since the drop), `files` |
| `interval` | `rect`, `low`, `high`, `drag` (two values), `slosh` |
| `option` (listbox), `menuitem` (menu) | `rect`, `alpha`, `motion` |
| `aperture` (overlay) | `rect`, `open` (0..1), `from` (0 a line of light in the middle, 1 left, 2 right, 3 top, 4 bottom), `closing` |
| `toast` | `rect`, `left` (time left, 0..1), `paused`, `tone` |
| `alert`, `badge` | `rect`, `t`, and `tone` or `up` |
| `busy` | `rect`, `now` |
| `tilt` | `rect`, `rotX`, `rotY` (radians), `lift`, `glare` (the pointer), `glow` (0 to 1: how much glare and shading show; 0 at rest), `clip` (`[left, right]`, what a scroller around the card shows of it; `[0, 0]` when it shows all) |
| `bend` (carousel) | `rect`, `speed` (px per ms) |
| `split` | `rect`, `laid` (the divider in the layout), `shown` (where it is drawn), `dragging`, `focused` |
| `loupe` | `rect`, `center`, `focus`, `radius`, `mag`, `open`, `phase` |
| `lit` | `rect`, `point`, `reach`, `power`, `open` |
| `fluid` | `rect`, `strength` |
| `water` | `rect`, `strength`, `amount` (0 still .. 1 moving), `time` (s) |
| `vessel` | `rect` (its inside), `radius`, `background`, `layers` (from the bottom: `surface`, the y of its top in even columns across the vessel, and `color`), `alive` (0..1: how much it moves), `streams` (what falls in: `x`, `width` (half), `color`, `head` and `tail` (y), `surface` (the y it falls on), `bed` (the y of its own layer), `time` and `landed` in s), `ring` (`null`, or for a ring `{ x, y, radius, thick }`: the rest is then measured in the ring laid out straight, x from its inner edge, y from its end back to its start) |
| `gauge` with `ring` | as `gauge`, with `ring: true` |

Every state also has `el`, the element. A skin's stylesheet styles the controls at rest; scope its rules to `loom-stage[skin="mine"]`, and load it next to `dom-loom/base.css`, which holds what every skin relies on. `dom-loom/style.css` is base plus holo.

A token's fallback can be a function of the stage that returns a CSS colour, to read the page around it (its background, its accent). `draws` lists the native parts a skin's hooks paint instead, which `base.css` hides on the GPU path: `'focus'` (the outline), `'thumbs'` (a range's thumb and fill), `'gauges'` (the values of meter and progress); the default is all three. `reticle: { hover: false }` keeps the reticle on keyboard focus. A stage whose page paints no panel shows its `bg` colour where the page is transparent.

The holo material is themed with custom properties on the stage: `--loom-void`, `--loom-panel`, `--loom-line`, `--loom-ink`, `--loom-dim`, `--loom-holo`, `--loom-signal`, `--loom-on-signal` (text on the signal colour: the selected segment, a badge; dark by default, set a light colour if your signal is dark), `--loom-warn`, `--loom-cut`, `--loom-radius` (rounded corners, with `--loom-cut: 0`), `--loom-font`, `--loom-display`, `--loom-mono`. A stage reads them when it starts, and again when a stylesheet arrives in the page's `<head>` or changes (a bundler's dev server injects stylesheets as its modules run).

On a touch screen (`pointer: coarse`) the holo skin makes buttons, fields, tabs, radio segments, menu items and page links about 44 px, for a finger. Its sizes have zero specificity: the padding and sizes of your own CSS win.

The blends of the paint primitives: `ADD` (light), `BEHIND` (only the dark parts of the picture), `OVER`, `INK` (multiplies: ink on paper, black stays black), `INVERT` (reverses the picture) and `STENCIL` (covers the box and cuts text out of it, dark). `PILL` takes all six, `TONE` takes `BEHIND`, `OVER`, `INK` and `INVERT`, `FOCUS` takes `OVER` and `INK`. `TONE` is a screentone cut to a box (period, cover, angle, gradation) and `FOCUS` draws focus lines that converge on a clear oval; both come and go by their amount, growing and shrinking rather than fading.

## How it works

- **One stage, one canvas, one pass.** `<loom-stage>` moves its content into a `<canvas content="drawable">` and creates one effects host with one compositor plugin. Each control's behaviour describes its state every frame as a few items in a buffer: spatial items (dent, jitter, glitch, morph) move the picture, and light items (brackets, fills, rings, scan lines, liquid) are SDF shapes painted over it. There is no canvas per component.
- **The DOM holds still.** Hover, press, drag and focus never change CSS. They change shader uniforms, so they show in the next frame and cost no re-capture of the HTML. The DOM changes only when the control's state does (`checked`, `value`), and the GPU animates the change. `loom.css` contains no transition on the GPU path.
- **The shader is built from what the page uses.** Each primitive (`src/primitives/*`: a dent, a lens, a tilted card, an arc…) is one module with its WGSL and the JavaScript twin of what it does to the picture. The compositor compiles the primitives the page has imported, and every frame tells the shader which kinds are in the scene, so a pass for an effect that is not on screen costs nothing.
- **The input mapper is the shader.** A fragment shader maps backwards, from the pixel shown to the source point it shows, and that is exactly the question the host's input mapper answers for a pointer. Each primitive's JavaScript twin sits next to its WGSL. Each presented frame freezes its own numbers for the mapper, and the browser test checks the twins against real GPU pixels.
- **Why it needs the GPU.** CSS can move, scale and clip whole boxes. It cannot bend the lines of text a shock front crosses, refract a label under a moving piece of glass, break a picture of the old page into blocks, smear a flying element along its path, or keep the new page clickable while the old one is still on screen. Those are per-pixel operations on a picture of live HTML, which is what HTML-in-Canvas provides; the mapper keeps every one of them clickable where it is seen.
- **Zero work at rest.** The plugin is `continuous` only while a spring moves. A page at rest renders no frame. `[water]`, which moves by itself, comes to rest when nobody is there to see it.
- **Starting.** Until the compositor is compiled, a stage's content is the page's: shown and clickable as plain HTML. It moves into the canvas only when the first frame can follow at once, never under a press in progress, and until that frame a click goes to what is under it. Without native HTML-in-Canvas that HTML stays on screen until the canvas has its first picture, drawn as it looked; the lights of the controls come with the next one. A loader that covers the page can wait for the first stage's `ready`, as the demo's does, so that the page appears already lit. The boot sweep is a line of light over that content, which stays visible. It runs once, as the stage comes into view (30 % of it). A stage that starts before it is seen (a lazy stage starts out of sight, up to three screens ahead) keeps the line for then and draws nothing meanwhile. A stage that was in view for more than half a second before it could start (a jump into view, then a scroll that never paused) starts without one: the line would come late. Seen only in passing, it keeps the line for the next time it comes in. The sweep is only seen: it takes no input.
- **Fallbacks.** Without WebGPU, in forced colours, or after a GPU failure, the same markup is styled in plain CSS and the behaviours (hold, validation, transitions as an instant swap) keep working. With reduced motion, springs snap, transitions swap at once and nothing shakes.

## Limits

- A stage on the page is an opaque rectangle: its cut or rounded corners are painted in `--loom-void`, so put stages on a background of that colour. Overlay stages are transparent.
- All stages of a page share one GPU device. Still, use a few stages per page (one per panel), not one per control: each has its own canvas and capture.
- Top-layer content (an open modal `<dialog>`, an open popover) is not drawn into the canvas of the page's stages: give it its own `<loom-stage overlay>` (dom-loom/dialog, dom-loom/popover).
- A stage takes the box that its content would have, and takes it again when the window changes width or its content changes. When only the column around it gets narrower, in the same window (a sidebar that unfolds next to `1fr`, a scrollbar that comes), it cannot by itself: give that column `minmax(0, 1fr)`, or `min-width: 0` in a flex row.
- Date and colour pickers open with the browser's own look. Desktop select keyboard navigation uses the native popup before the stage list opens. On touch browsers a combobox trigger keeps the system picker from opening when the focus moves.
- In a multi-column layout, opening or closing a `<details>` slides only its own column.
- On a software GPU (SwiftShader, as in headless test runs) the first draw of a stage compiles its shader on the CPU, and the page can get no new frame for seconds to minutes. Clicks still land meanwhile. Browsers do not enable WebGPU on SwiftShader by default.
- In Safari a positive `tabindex` in a stage orders its element among that stage's content only, not among the whole page. `0` and `-1` work as usual.
- A page stage's transition covers the visible part of the page from the stage's top down, as a canvas fixed to the viewport: content over it (a sticky header with no `z-index`) is under it for the transition, a click there waits for the end, and an ancestor with a `transform` or a `filter` would move the canvas. On Chrome's own HTML-in-Canvas a view transition holds the page for the frames before the canvas's first picture: only the stages outside the page stage are live. On the polyfill nothing is held. The view's margins stay inside a page stage (`display: flow-root`). On the polyfill the stages of the new view start when the transition has ended, and its last picture stays over them until they have drawn, or until a press, a key or a scroll. A large photo in a stage belongs in an `<img decoding="sync">`: Safari leaves a large CSS background out of the first picture.
- A press in the first moments of a flight (rows sorting) can reach nothing on Chrome's own HTML-in-Canvas: the press is mapped with the frame the browser captured for it, which may still show the row leaving. It never reaches another row.

On Chrome's own HTML-in-Canvas the polyfill's core is not downloaded: the page loads DomLoom, the polyfill's loader and its effects host (about 450 KB of JavaScript for the whole demo, 160 KB gzip, measured on a production build).

## Develop

Node 22.12 or later.

```sh
npm install
npm run dev              # the demo at http://127.0.0.1:5173
npm test                 # unit tests: the mapper twins, the shader, the stage's scheduling
npm run test:browser     # Chrome with WebGPU, native path and polyfill path
npm run test:app         # what an app's page needs: languages, plain buttons, rows, a page's toasts, a bare stage, bleed, rounded panels
npm run test:startup     # no click lost while stages start, on a hardware and a software GPU
npm run test:lost        # a GPU that is missing, late, or lost half way
npm run test:dialog      # overlays born in closed dialogs, and overlay="zoom"
npm run test:select      # select and combobox lists over the page, and menus that shut with motion
npm run test:page        # a page stage around an app's views
npm run test:opening     # presses on what is on its way: a list or a details that opens, a button that a new row leads down
npm run test:starter     # the app and the recipes that the AI skill gives to copy
npm run test:demo        # the demo as a page: its loader, its layout on a phone, the size of its targets
npm run test:effects     # the loupe, lit, fluid, shatter, melt, curl, water and vessel suites
npm run test:guide       # every example of the guide and the way its links scroll, on both paths
npm run test:browsers    # Chrome, Safari and Firefox: panels that change size, and every control of the guide clicked
npm run test:sharp       # text as sharp as the page's own, at the densities of real screens
npm run test:types       # the public TypeScript types
npm run test:visual      # every demo stage at rest, pixel by pixel against HEAD
npm run build            # the demo and the guide in dist/
```

The GPU timing suites need a GPU. CI runs the unit tests, the types, the build, `npm run test:select -- --touch-only` in the DOM fallback and `npm run test:startup` on a software WebGPU (SwiftShader). Run the other suites on a local GPU before releasing.

`npm run test:browser` uses `/Applications/Google Chrome.app` or `CHROME_PATH`. It checks that no frame renders at rest, compares pressed GPU pixels with the input mapper, and checks the hold guard, form validation, a click on an element in flight, the damage trail of a meter, the scoped cut of the tabs, a click on a sliding summary, sorting, the mapping of a press on a row in flight, pagination and steppers, the DOM fallback and reduced motion. It also checks the boot sweep (`test/lazy-scan.browser.mjs`): the line never hides content already shown, a stage that starts before it is seen sweeps when it comes into view, also after a scroll that never paused, one that starts late does not sweep, and one seen only in passing sweeps when it comes back. It also checks the tilted cards of the demo's Archive strip (`test/tilt.browser.mjs`): a card settles flat once when the pointer leaves, without swinging past flat or blinking, a card cut by the strip shows only inside it, and the card that turns is the one under a still pointer as the strip scrolls.

`npm run test:effects` runs each `test/effects-*.browser.mjs` suite in its own process, on the native path and the polyfill path. It checks that the glass really magnifies and a click inside it reaches the magnified button, that a lit surface moves no pixel, that a stirred panel settles by itself and a click lands on the button shown where the water displaced it, that water stops when nobody is there and `fps` caps its frames, that a vessel pours from the old levels to the new ones, that shards leave through the input mapper and the picture alike, that a curling or melting page takes input only where the new page is live, and that every stage rests, with reduced motion and without WebGPU.

`npm run test:sharp` opens Chrome at the densities of real screens (1, 1.25, 1.5, 2, 2.625 and 3) and photographs the same page with WebGPU and without it: the text of a stage must have as much contrast from pixel to pixel as the page's own. It also checks that a stage's content has exactly the pixels of its canvas, after a change of the text, of the window and of the zoom too. Use a real density (`--force-device-scale-factor`): one emulated by DevTools or Playwright puts canvases on whole CSS pixels, and blurs what a real screen does not.

`npm run test:browsers` drives the real browsers, on Chrome's native path and on the polyfill's: Safari through `safaridriver` (run `safaridriver --enable` once) and Firefox, whose window it opens. One that is not installed is skipped. `test/looks.browser.mjs` reads the pixels of controls that a browser could draw its own way: the radio just switched off, a tick, a badge, a list as wide as its field, a form after its reset, and a panel that is hit (no frame of it may be white). `test/height.browser.mjs` films panels that change height: they move with the content and never jump. `test/width.browser.mjs` compares stages with the same markup as plain HTML, in grids, flex rows and hidden views, while the window gets narrower and wider. `test/tour.browser.mjs` points at and clicks every control of every example of the guide, and looks for errors, jumps, controls over each other, anything past the screen and overlays that Escape does not shut. All take browser names (`node test/tour.browser.mjs safari`); the tour also takes page names, `--width=390` for a phone's width and `--pictures=dir` for its screenshots. `android`, only when it is named, is Chrome on a phone connected with adb; with `--html` the tour takes a browser that has no WebGPU.

### Publish the demo

`.github/workflows/pages.yml` builds the demo and publishes it on GitHub Pages at every push to `main` (it runs the unit tests first). In the repository, set Settings → Pages → Source to "GitHub Actions" once. The build uses relative URLs, so the demo works under `https://<user>.github.io/<repo>/`. The guide's pages are generated from `guide/src/*.html` by `node scripts/guide-page.mjs` (edit the sources, then run it). `node scripts/record-media.mjs` films the README's animations from the demo (Chrome and ffmpeg).

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/CHANGELOG.md); report security problems as [SECURITY.md](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/SECURITY.md) says.

## Licence

MIT. See [LICENSE](https://github.com/GiuseppeScottoLavina/dom-loom/blob/main/LICENSE).
