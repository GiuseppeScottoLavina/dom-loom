# Material engines roadmap

Keep native HTML in charge of actions, focus and state. Ship each effect as an optional import with a plain DOM fallback. The table lists development targets. The examples below describe the current experimental implementation and its limits.

## Delivery order

| Phase | Deliverable | Implementation and acceptance test |
| --- | --- | --- |
| 0 | Engine foundations | Bounded fixed steps, elastic point grid and radial displacement. Compare rendered pixels, hit targets and undeformed controls on both rendering paths. |
| 1 | Magnetic Space | Anchor the radial field to a stable control centre. Ease on hover or focus, freeze on press, release on cancel. Verify adjacent small buttons and touch scrolling. |
| 1 | Liquid Glass | Extend lens sampling with thickness, normals, Fresnel and dispersion. Separate foreground from backdrop. Test readable foreground and refraction across moving edges. |
| 2 | Pixel Transport | Sample source colour into a capped particle pool, steer to a moving destination. Test cancellation, removal and exactly one application action. |
| 2 | Organic Morph | Match particle targets to destination silhouettes and blend uncovered pixels. Compare both endpoints, including multiline text. |
| 3 | Soft Body | Drive the grid from drag constraints. Compose a separate displacement layer with fluid before upload. Verify pinned edges, pointer capture and settling. |
| 3 | Shared Physics | Route impulses between controls in stage coordinates with bounded energy. Test isolation between stages and independent layer removal. |
| 4 | Light Propagation | Extend lit relief with shared depth and capped emitters. Check occlusion, overlapping lights and idle cost. |
| 4 | Holographic Depth | Render depth layers with parallax and occlusion. Map to the frontmost visible control. Test keyboard order and touch. |
| 4 | Reactive Materials | Add bounded diffusion and phase thresholds to fields. Test cooling, disabled controls and interrupted holds. |
| 4 | Living Ink | Couple pigment transport to surface masks. Test containment and legibility while editing. |
| 5 | Temporal UI | Opt-in texture ring with byte and age limits. Exclude sensitive stages, discard on resize, detach or device loss. Never route input to history. |
| 5 | Portals | Share two live surfaces, reject cycles and hand off focus explicitly. Verify inverse mapping, navigation cancellation and resource disposal. |

Phases 1 and 2 can proceed independently after phase 0. Phase 3 uses a mixer to share the existing fluid buffer. Phase 4 uses optics and fields. Phase 5 starts with explicitly owned, bounded visual checkpoints.

## Gates for each phase

- Run npm test, npm run test:types and npm run build. Compare default bundle size with the parent revision. Avoid importing experimental engines from the default entry.
- Run npm run test:effects and npm run test:select. Exercise native and polyfill Chrome with mouse and touch, high DPR, viewport changes, reduced motion and WebGPU disabled. Assert visible pixels and actual activation, including the boundary between two targets.
- Before release repeat on physical Android Chrome and iPad Safari where supported. Check rotation, scrolling, keyboard, pinch zoom and fallback. Record browser, device, renderer and failures separately from emulation.
- Measure p95 frame time at 60 and 120 Hz, peak GPU bytes and draw count after settling. Reduce sample counts or disable optional passes when over budget. Require zero continuous draws at rest for event-driven effects.
- Add a runnable demo, API types, accessibility notes and teardown tests before promoting each import. End with a shared demo whose effects can be turned off without losing form state.

## Initial internal prototypes

- `src/primitives/radial.js` registers kind 39 only when imported. Its WGSL and input mapper share the same inverse warp. For overlapping fields, keep the sum of absolute gains at or below 0.8. The caller owns that budget.
- `src/engines/elastic-grid.js` stores a pinned membrane separately from the stage. Kick interior cells in CSS px/s and advance in seconds. A false step result means the grid has snapped to zero. The isolated fixture owns its field. The physics component uses the phase 3 mixer and samples the result with the fluid primitive.
- `src/engines/particle-pass.js` samples the last HTML texture once per flight on the GPU, before composited effects. See [Pixel transport](#pixel-transport).

Run `node test/effects-materials.browser.mjs` for the focused browser matrix. The existing effects runner discovers it automatically. The fixture disables the boot sweep, uses a red/blue boundary as a pixel oracle, and checks mouse and emulated touch activation before and after resize. It also checks that a transient wave reaches the presented input map and stops rendering at rest. The fixture opts out of displacement under reduced motion. Production behaviours must make that choice explicitly.

## Status, 23 December 2026

The first integration put nine effects into four demo panels and three standalone pages. It was withdrawn. The panels combined unrelated effects, and the pages did not use the Holo look. Recorded frames showed the following defects:

| Module | Observed defect | State |
| --- | --- | --- |
| `transport` | Sparse dark dots. The destination filled before the particles arrived. | Reworked, in the demo |
| `magnetic` | A fisheye that bulged the whole row and bent the picture above it | Reworked, in the demo |
| `organic` | The matched shape travelled as a hard-edged square beside a ghost copy | Reworked, in the demo |
| `material` | `emissive` was barely visible. `heat` stayed inside the pressed element and its haze stopped moving after a second. `ink` read as a stain. `hologram` parallax was imperceptible. | `heat`, `emissive` and `hologram` reworked, in the demo. `ink` set aside (a stain on a dark skin) |
| `glass` | Hardly visible at demo scale | Reworked, in the demo |
| `portal` | Hardly visible at demo scale | Reworked, in the demo |
| `physics`, `history` | Shown only alongside other effects | Left out of the demo |

The modules stay in `src/` as experimental imports. The default entry leaves them out. Each returns to the demo on its own, at a moment in the console that calls for it.

## Pixel transport

In the demo's Supply panel, type a tag and press Enter. The letters lift out of the field, glow in flight and land on the new chip. The chip assembles beneath them.

```js
import { transfer } from 'dom-loom/transport';

// Start the flight before changing the DOM. The source is measured against
// the picture already on the GPU. The destination may arrive with the change.
transfer(input, chip, { duration: 950 });
list.append(chip);
input.value = '';
```

- **Departure.** Until its particle takes off, each 2 px cell of the source is drawn from a full-resolution copy of the crop. The text stays sharp and dissolves grain by grain, nearest side first. Particles a cell apart standing in for it would show the letters striped.
- **Background rejection.** Each particle compares its colour with the mean of the four corner samples. Only glyphs, icons and edges take off. A plain background stays behind.
- **Look.** Particles are premultiplied. Their cores cover the picture and their halos only add light. Short streaks follow the velocity. The side nearest the destination departs first.
- **Short hops still rise.** Each path is a quadratic Bézier. Its control point bows sideways, and up to 54 px upward on short distances.
- **Arrival.** Each particle lands at a random point inside the destination's box, so the swarm settles over it as a spray. Landing in the source's layout would spell the source's text over the destination's own: a field's "Thermite" over a chip's "THERMITE". A destination that is assembling, such as a new `[removable]` chip, stays hidden until 60% of the flight. The first particles land at 62%. A landing flash fades while the chip assembles.
- **No stall on the first flight.** A stage with transfers compiles the three pipelines in the background as soon as it has a GPU device. Compiling them at the first flight froze its first 350 ms.
- **Sampling.** One particle per 2 CSS px, from 4 to 128 per axis, so at most 16,384 instances in one draw. No CPU readback.

- **Between two stages.** The flight has a canvas of its own in the top layer, as large as the way it goes (in 64 px steps, at density 2 at most) and one for all the flights under way. It opens a frame after the start, when a dialog that shuts has done its own work, and closes with the last landing. `delay` holds a flight back; until it leaves, its destination may be out of sight, as while the page scrolls to a new row. On an iPad Pro (M1) and a Pixel 7 Pro a dialog that shuts has the same frames with one flight, six flights or none.

The promise resolves to `true` on completion. It resolves to `false` in these cases:

- a new flight replaces it;
- the source or destination disappears;
- the document becomes hidden;
- the signal aborts;
- reduced motion is set or WebGPU is missing.

Application state never depends on it.

Run `node test/effects-transport.browser.mjs` for both paths. The fixture asserts three things from the presented pixels:

- glow in the empty corridor during the flight;
- a hidden destination before landing;
- an assembled destination after landing.

It also checks replacement and reduced motion, and runs the demo's tag flow once.

## Trail, glint and splash

Three effects asked for from code, for something that has just happened. In the guide: buying on a stall, raising the prices of a menu, rain on a lake.

```js
import { trail } from 'dom-loom/trail';
import { glint } from 'dom-loom/glint';
import { splash } from 'dom-loom/splash';

const landed = await trail(price, total, { color: '#ffbf5b', power: 1.4, burst: 0.6 });
total.textContent = sum; // in both cases
if (landed) glint(total, { color: '#ffbf5b' });
splash(header, { at: total, strength: 1.4 });
```

- **One draw for a trail.** The ribbon, its head, the rims of the two elements, the sparks on the way and those thrown at the landing are one pipeline and one draw. The vertex shader works everything out from a uniform of 112 bytes: no particle is kept between frames.
- **The canvas of the flights.** Trails share it with the letters that cross the page. It stays in the page as one clear pixel and grows while something flies, because adding an element to `<body>` has Safari restyle the whole page (20 to 53 ms on an iPad in a page with many styles). It goes into the top layer only over a dialog, a menu or a popover that is open: coming out of it cost Safari a frame of 41 to 46 ms.
- **The corners.** The light around the source and the destination follows their `border-radius`. An element without one gets 10 px; a `[vessel][ring]` is round.
- **The glint** is an item of the stage's own scene. It reads how much the picture changes around each pixel, so text and edges shine and a plain ground does not. One element has one pass at a time. What is asked for meanwhile is one more pass after it, with the last options given.
- **The splash** is a primitive that displaces the picture, and the input map has the same displacement, so a click lands on what is seen. The water of `[fluid]` cannot show rings by itself, since it does not compress: there the drop also throws five jets. In a `[vessel]` the drop presses on the layers and draws no rings.
- **No stall on the first one.** The trail's pipeline is compiled, and the first steps of the water are run, while the page is idle.
- **Measured** on an iPad Pro (M1) and a Pixel 7 Pro, in the test page: one trail, five or eight at a time, a drop, two vessels, and a strong trail with its burst and its drop lose no frame.

With reduced motion, without WebGPU, in a hidden page or with an element out of sight the promise resolves with `false`, and nothing is drawn. Run `node test/light.browser.mjs` for both paths.

## Organic morph

In the demo's Loadout panel, choose another role. The insignia beside the title flows from one silhouette into the next: eye, shield, cross, gear.

```js
import 'dom-loom/organic';

// <div id="insignia"><svg data-morph="insignia">…</svg></div>
await stage.transition(() => path.setAttribute('d', next), { scope: insignia, style: 'organic' });
```

- **Pairs.** A scoped transition pairs the `data-morph` elements inside its scope. An unscoped one pairs every `data-morph` or `view-transition-name` in the stage.
- **Silhouette, not box.** The matched style draws its pairs over the cut with their own coverage. Coverage is the contrast against the box's background, which the compute pass samples 1% in from the top left corner. Before, the whole rectangle travelled with its background.
- **Liquid.** The centre and spread of each whole shape align both pictures. Each endpoint's coverage is blurred over 13 taps, 9% of the box; past its box an endpoint is background. The blend of the two fields passes a threshold, so the edge moves continuously, and the flow takes the colour of each shape's fullest tap. Only toward both ends do the exact pictures return. (A first version refined the alignment row by row and column by column: the silhouette came out stepped, with bars wherever one shape had a row the other had not.)
- **No copies.** While a pair is in flight, its shapes leave both the old and the new picture. Near a shape's edge its place takes the background just around it, glow included; deeper inside, the background is rebuilt row by row from just outside the box's sides. This works on flat or horizontally smooth backgrounds.
- **Timing.** The morph runs over 480 ms × the style's pace (1.7), after a 60 ms delay. The cut's flow and rim scale with the size of the scope. Over a small scope (an insignia) there is neither: the band only swaps two pictures that are the same around the shapes, and its rim would cross the box as a band of scanlines.
- **Limits.** Use solid silhouettes. Strokes thinner than the blur vanish mid-morph and come back at the end. Keep a uniform background around a keyed shape.

Run `node test/effects-organic.browser.mjs` for both paths. It checks three things:

- a circle leaves one corner and lands as a rounded square in the other;
- in flight it lies between the two ends while neither end shows it;
- the demo's insignia changes with the role and returns with Reset.

## Liquid glass

In the demo's Archive panel, the strip's arrows are two round glass lenses, one astride each end of the strip. Press an arrow or drag the strip: the cards' text swells under each lens's rim while the arrows stay sharp.

```html
<script type="module">import 'dom-loom/glass';</script>
<loom-stage glass-for="strip-prev strip-next">…the strip…</loom-stage>
<button id="strip-prev" glass-thickness="22" style="border-radius: 32px; background: transparent">‹</button>
<button id="strip-next" glass-thickness="22" style="border-radius: 32px; background: transparent">›</button>
```

- **Outside the stage.** `glass-for` takes one or more ids, separated by spaces. Each named element is ordinary DOM above the stage, so its text, focus ring and clicks stay native. The stage bends only its own picture under each element's box, and each element has its own press. The first version put a `[glass]` capsule inside the stage. That capsule bent its own arrows and the focus reticle.
- **A bevel with a flat centre.** Displacement follows a quartic profile across the rim band and is zero at both ends of the band. A uniform pixel `border-radius` gives the rim an analytic normal. Half the size gives a disc. The band is the smallest of `glass-thickness`, the radius and 35% of each side. Pressing widens it by up to 45%.
- **Strength.** The rim pulls the picture inward by up to 18% of the band (before: 14%). Above about 20% the inverse map folds, the text under the rim turns over and clicks no longer map back. For a stronger lens, widen the band.
- **No chromatic split.** The primitive moves content whole. With the compositor's split, the letters under the rim broke into red and blue blocks.
- **In the demo.** The lenses reach up to 22 px past the strip's ends, never past the panel's edge. A dark core under each arrow keeps it legible over the cards, where the lens is flat.
- **Limits.** Mixed, elliptical or percentage radii fall back to a rectangular bevel. Reduced motion and the DOM path draw no glass. The part of a lens outside the stage bends nothing.

Run `node test/effects-glass.browser.mjs` for both paths. It checks four things:

- stripes bend under a capsule's rim and its flat centre is unchanged;
- a second id in `glass-for` is a lens too, and dropping one id leaves the other;
- reduced motion draws no glass;
- in the demo each lens straddles one end of the strip on the panel, and the arrows scroll the strip forward and back.

## Magnetic space

In the demo's Ops panel (Vitals), point at Abort mission or reach it with Tab. Abort stays put. The panel around it falls toward it, as toward the heaviest action on the console: the Uplink bar bends down, Take a hit is drawn against it, Patch hull tilts and the panel's edge comes in. A first placement on Loadout's Deploy was dropped: the effect had no meaning there.

```html
<script type="module">import 'dom-loom/magnetic';</script>
<button type="button" magnetic>Abort mission</button>
```

- **The control stays rigid.** The first version magnified a disc around the control's centre. That fisheye bulged the control and its whole row. The `pull` primitive is zero inside the control's box, so its label, its edges and its click targets stay where the layout puts them.
- **The space falls in.** At distance `s` outside the box, a pixel shows what lies at `s + pull·s·(1 − s/reach)²` along the outward normal. The band along the edge is squeezed in, and the field ends flat at the reach. Past a corner it points away from the corner.
- **Never folds.** Along the normal the slope is at least `1 − pull/3`. `pull` is capped at 2, so the slope never drops below 1/3 and every click lands on what is shown.
- **Strength.** `magnetic` takes 0 to 0.8 (default 0.42), which maps to a pull of 0 to 2. The reach is 0.8 of the control's diagonal, between 48 and 160 px.
- **Timing.** The field eases in on hover or keyboard focus and holds still while pressed. It eases out on leave and closes on pointer cancel. A touch tap gives a short kick that settles on its own. Reduced motion and the DOM path draw nothing.

Run `node test/effects-magnetic.browser.mjs` for both paths, with mouse and with touch. It checks four things:

- the control is rigid and the space beside it shows content from farther out;
- clicks land on what is shown, by pointer and by keyboard;
- a touch tap kicks and settles, and a touch scroll stays a scroll;
- in the demo, Abort mission draws in the gap above it on hover, and the field closes on leave.

The unit tests in `test/pull.test.mjs` check the fixed box, edge and reach, the symmetry, and that the map never folds up to pull 5.

## Heat

In the demo, Ops → Vitals: every hit that reaches the hull heats the Hull bar. A hit flashes where the bar now ends, and a share of its heat goes over the whole bar. Hits close together add up, so the bar goes from a dull red through orange and yellow to white. Hits far apart leave it time to cool. Shield hits pass less to the hull (4 to 8 against 16 to 26) and heat it less.

```js
import { scorch } from 'dom-loom/material';

scorch(hull, { at: hull.value / hull.max, amount: damage / 20 });
```

The heat is a field of 43 temperatures along the element, simulated on the CPU at 120 steps per second. It spreads along the element and goes into the air, faster the hotter it is, with a small constant loss so that it ends: white heat is gone in about 6 seconds. On a meter or a progress bar it stays on the filled part. Past the end it slides back to the end as the bar empties, and it cools twice as fast. The field reaches the GPU as six `material` items (mode 4) over the same area: the bar widened by 30 px on each side, 120 px above and 30 px below. Each item carries eight temperatures, and the shader draws:

- incandescence on the bar, with a bloom that widens with the heat and a flicker;
- bands of rising air above the bar, and a haze that bends the picture there (the input mapper follows it);
- sparks, five per item, thrown from where its part of the bar is hotter than 0.45, fewer as it cools.

At rest the field is gone and nothing draws. With reduced motion, or without WebGPU, `scorch` returns false and nothing heats. Run `node test/effects-heat.browser.mjs` for both paths.

## Emissive

In the demo, Comms: Ping squad is a lamp. A press lights it, and its light falls on the panel around it, raking: the edges of labels and frames that face the button catch the light, the edges turned away fall into shadow, so the Intercept card and the buttons next to it stand out in relief. The light falls off with the square of the distance: past four times its reach (110 px) it is all but out, and the rings at the top of the panel do not change.

```html
<button type="button" emissive>Ping squad</button>
<button type="button" emissive="#ff8a3d">…</button>
```

A click lights the element (any click: pointer, keyboard, `click()`). The lamp flares in 60 ms and dies down in about 1.5 s. Pressed again while it still shines, it flares again from where it is: it never drops, and there is one lamp per element. The light reaches the GPU as one `material` item (mode 0); the shader reads the relief from the brightness of the picture around each pixel and the direction to the element. At rest nothing draws. `flare(el, { color })` lights any element of a stage from a script, for work that is done a while after the click. With reduced motion, without WebGPU, or at a click on a disabled element, nothing lights. Run `node test/effects-emissive.browser.mjs` for both paths.

## Hologram

In the demo, Ops → Intel: opening the tab projects the roof plan. Once the tab's cut has passed, the table shows only its floor and grid. The structures (the lines in the holo colour) come in floating above it, the labels and the red drone route higher still, and the planes closer to the eye are larger. Then they come down together and land: after 1.3 s the map is the page again, to the pixel, and the stage is at rest.

```html
<div class="recon-map" hologram>…an SVG plan…</div>
```

A `[hologram]` element is projected each time it comes into view in a stage that is already running (a tab, a panel shown): the projection waits for the transition that shows it. The planes come from the picture itself, by colour over the element's background. Lines whose red is weaker than their green and blue, with green about as strong as blue, are structures. White, grey and red are labels. The grid, bluer than it is green, stays on the floor. Where a line or a label was, the floor under it (the darkest of the picture 3 and 7 px around) shows. The planes add as light, so once landed nothing is left of the effect. Input stays with the page: during the 1.3 s the marks show above where they take clicks. With reduced motion, or without WebGPU, nothing is projected. Run `node test/effects-hologram.browser.mjs` for both paths.

## Portal

In the demo, Ops → Intel: next to the brief, an inset shows the roof plan around the chosen mark, 2.4 times larger, live. Choose another mark and the inset's window pans to it on a critically damped spring, about 0.4 s, and rests centred on it. A click in the inset reaches the mark it shows, and the press is drawn on the mark itself, so the inset shows it larger.

```html
<div class="recon-map" id="recon-plan">…the plan and its marks…</div>
<div class="recon-inset" portal="recon-plan" portal-zoom="2.4" portal-focus="[aria-pressed=true]" aria-hidden="true"></div>
```

Import `dom-loom/portal`. `portal="id"` names the target, an element of the same stage. `portal-zoom` shows a part of it that much larger: a window the portal's size divided by the zoom, kept inside the target. `portal-focus` is a selector inside the target: the window centres on the element it matches (without one, or with no match, on the target's centre) and pans when the match changes. With reduced motion the window jumps. A zoomed portal shows what happens to its target (a press, a ripple) but not a loupe over it, which belongs to the pointer and would be magnified twice.

The pointer goes through the portal to the target. Effects that follow the pointer as it hovers (a loupe, a `lit` light, a tilted card) open only over the element itself, not through the portal. Effects of a press (the press, `heat`, `ink`, a `physics` kick, a file dropped on a zone) start where the press lands on the element: `stage.pointOn(event, el)` gives that point to behaviours, and `stage.shows(el, point)` tells whether a point is over where an element is drawn. On the polyfill only the click goes through the portal: a press there is not drawn.

Keep the target visible and keyboard accessible, and the portal empty and `aria-hidden`: it is a view, not a second control. Without WebGPU the portal draws nothing, so the demo hides it (`loom-stage[data-renderer=webgpu] .recon-inset`). Nested portals, cycles and other stages are excluded. Run `node test/effects-portal.browser.mjs` for both paths.

## Experimental modules not in the demo

The notes below describe the modules as the first integration left them.

### Elastic surfaces and shared motion

```html
<script type="module">
  import 'dom-loom/physics';
  import 'dom-loom/fluid';
</script>
<loom-stage>
  <section physics soft>
    <button impulse>Pulse</button>
    <button>Neighbour</button>
  </section>
  <section fluid>Stir here</section>
</loom-stage>
```

`soft` receives drag impulses. `physics` displays the shared membrane and `impulse` starts a wave on press or keyboard activation. A bare drag surface requests capture, while interactive controls retain their own pointer sequence. Browser scrolling remains enabled. Both solvers own private arrays. A stage-local mixer sums active layers before upload and leaves the other layer in place when either solver stops. The field is sampled once per surface. Use disjoint surfaces or put both attributes on the same element. Avoid overlapping nested surfaces. The pinned grid simulates a membrane. Cloth tearing and permanent deformation remain future work.

### Light, heat, ink and holographic layers

Import `dom-loom/material`. Up to six press effects share one stage. Long presses build intensity and released spots cool or fade. Keyboard activations use the control centre. All are visual effects. They do not issue commands, change form values or disable controls.

| Markup | Preview |
| --- | --- |
| [`<button emissive="#43ffdf">`](#emissive) | A click lights the element like a lamp: its light rakes across the panel around it, edges facing it lit, edges turned away in shadow. |
| `<button heat>` | Heat spreads with hold time, glows and bends the source. The mapper follows the shimmer. For heat from code, see [Heat](#heat). |
| `<button ink="#1642ae">` | A fibrous pigment front spreads inside the surface. Use light backgrounds. |
| [`<div hologram>…</div>`](#hologram) | Each time it comes into view, the element's picture splits by colour into planes that float above it and land. |

These models approximate propagation and pigment spread. They do not yet simulate light occlusion, fluid mixing of dyes, material phase changes or hidden geometry. Depth layers operate on visible, non-overlapping rectangles.

### Checkpoints

```js
import { createHistory } from 'dom-loom/history';

await stage.ready;
const history = createHistory(stage);
if (await history.capture()) history.show(previewCanvas, 0);
history.dispose();
```

Capture is explicit. Age 0 selects the newest frame, 1 the previous one. Each history retains up to eight 2D copies, 16 MiB of estimated RGBA pixels and 15 seconds of history. There is no background recording. Capture requires a connected regular WebGPU stage. Size changes, page hiding, renderer fallback and teardown invalidate retained frames. Fields, editable content, video, iframes and elements marked `private` block capture. Mark any other sensitive content yourself. Use only a separate, noninteractive preview canvas. A copy already drawn there belongs to the caller, which must clear it when appropriate. Application state and focus are never restored from pixels.
