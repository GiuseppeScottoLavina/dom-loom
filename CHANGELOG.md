# Changelog

All notable changes to DomLoom. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.9.32 - 2027-01-01

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.29. Where the polyfill draws:
  - A press that changes much of a page holds it for less time. In an app with a table of 213 elements, the longest frame after a tap on the `+` of a number field went from 41 to 31 ms on an iPad Pro, on average, and the new number is drawn no later.
  - An element that something else had moved (a list that scrolled, something above it that grew) and that its own style then moved no longer leaves its picture in the old place.
  - The page no longer stops for a moment five seconds after a page change, when the canvases of the page that was left are taken down.

## 0.9.31 - 2027-01-01

### Added

- `dom-loom/trail`: `trail(from, to, { color, duration, delay, signal })` sends a streak of light from one element to another, across stages and out of a dialog that shuts. `power` makes it larger, `burst` has it land harder: a ring runs out and sparks fly. It follows the corners of both elements. Resolves `true` when it lands, and `false` when there is nothing to see.
- `dom-loom/glint`: `glint(element, { color, direction, duration, delay, cover })` passes a light over what an element shows. Letters, bars and edges catch it, nothing moves, and calls that come while it runs do not start it over.
- `dom-loom/splash`: `splash(element, { at, strength, color })` lets a drop fall on what an element shows. Rings run out from it and bend the picture, as under water, and a click still lands on what is seen. An element with `fluid` swirls too, and the layers of a `[vessel]` rock.
- `vessel-by` on a `[vessel]` names what its shares measure. When it changes (weight to cost) the layers go to their new shares and nothing is poured.

### Fixed

- A tall `[vessel]` with four layers or more, without `ring`, could sway for ever after a pour and keep drawing. Its waves now die down in a few seconds.
- The first touch of a `fluid` element no longer costs a phone a frame (42-58 ms on a Pixel 7 Pro): the water's first steps run ahead, while the page has nothing to do.
- A `transfer()` to another stage or to the page draws no more frames a second than the `fps` attribute allows.
- A `transfer()` to another stage or to the page no longer starts with a long frame in a page with many styles: its canvas stays in the page, one clear pixel at rest, and is not added for each flight. Nor does it end with one: the canvas goes into the top layer only over a dialog, a menu or a popover that is open.

### Changed

- The skill has a recipe for these lights, and its starter app sends one from Save to the title, where it falls in the water.
- The README and the guide say what a `blob:` picture inside a stage needs under a Content-Security-Policy since polyfill 1.1.27: `blob:` in `img-src` is enough to see it, and in `connect-src` too it is read whole and nothing is reported. A new install gets that polyfill already.

## 0.9.30 - 2026-12-31

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.25. Where the polyfill draws, its copies in memory of a password field that is hidden or out of view hold dots, not the password.

### Fixed

- A dialog that opens again lays its content out at its own width from the first moment. It was laid out in no width for an instant, and Safari on an iPad kept some of those heights: a grid of buttons whose text can break anywhere came out up to 80 px too tall, and shrank while the dialog opened, or stayed so.
- One dialog used for one thing after another no longer opens on what was in it the last time. When the polyfill took more than half a second to draw the new content (a busy device, a large picture), the old one was seen until it had. The dialog now waits for it, up to 3 seconds; a press on it meanwhile does nothing.

## 0.9.29 - 2026-12-31

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.24. Where the polyfill draws, the caret and the selection of a password stand after its dots: on an iPad and an iPhone in every font, in Safari on a Mac in the font of the system, and in Chrome after an emoji.

### Fixed

- `keystroke="glitch"` in an `<input>`: the light is on the letter typed when the text is longer than the field, too. It was off to the right by all that had scrolled away. In Firefox it is also in place in the font of the system.
- `keystroke="glitch"` on a password: the light is on the dot in the font of the system on a Mac, an iPad and an iPhone, where that font has a dot of its own, and after an emoji in Chrome, which draws one dot for it.
- The unseen copy of a `<textarea keystroke="glitch">`, on which its letters are measured, is in a closed shadow root: a tool that records the page and masks its fields does not find the text there.

## 0.9.28 - 2026-12-31

### Added

- `stage.reopen()`: a dialog or a popover that is shutting opens back from where it is. For one dialog that asks one thing after another: it is still `open` while it shuts, so `showModal()` does nothing, and it closed with the new question in it.

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.23. Where the polyfill draws, a `<textarea>` with `wrap="off"`, or `white-space: pre` or `nowrap`, keeps its long lines on one line. Under a strict Content-Security-Policy, Chrome and Safari no longer report a refused inline style when a page stage turns with stages inside. The console line of a GPU error says what the error is. It also has the fixes of a security audit: of a password, only its length goes into the data that the picture is made from.

### Fixed

- After a double click on a button that closes a dialog, a menu or a popover, a click made by your own code (`button.click()`, `input.click()` to choose a file) works at once. It was dropped until the next press on the page.
- `keystroke="glitch"` on a password, on an iPad or an iPhone: the light is on the dot that is typed. The dots are larger there, and it fell behind by a third of a dot for each one.
- On a page whose Content-Security-Policy refuses `data:` images, the stages go back to plain HTML at the first refusal on the polyfill path, and `loom-fallback` says what to add. After three seconds they counted as drawn by the GPU, with no picture.
- The README and the guide say that a `blob:` picture inside a stage needs `blob:` in `connect-src` as well as in `img-src`. In 0.9.27 they said that `blob:` is not needed: such a picture was missing from the drawing on the polyfill path.

## 0.9.27 - 2026-12-31

### Added

- The Content-Security-Policy that DomLoom needs is in the README and in the guide: `script-src 'self'`, `style-src 'self'`, `img-src` with `data:`, `connect-src` for the page's own files, with Trusted Types if you like. A test holds it, in Chrome (both paths), Firefox and Safari.

### Fixed

- A stage whose drawing outgrows its buffers (more than 128 lights, shards and flights at once) in the very frame that keeps the picture of the page before a transition no longer loses that frame. The GPU refused it, with `Buffer "domloom-reach" used in submit while destroyed` in the console. Since 0.9.5.

## 0.9.26 - 2026-12-31

### Added

- `stage.roll(input, update, direction)`: the digits of any field turn like the wheels of a counter when your code changes its number, as they do when an `<input type="number">` is stepped. For a preset, or a text field with buttons of its own.
- `keystroke="glitch"` on a `<textarea>`: each character typed tears and settles where it is, with the text wrapped and scrolled as it is. The field does not shake as one of a single line does: a long text stays readable while it is written. For a skin of your own, the `keystroke` hook now gets `lines`, and each mark its `y`.

### Fixed

- `keystroke="glitch"`: in a field centred or aligned to the right, the light is on the letter that is typed. It was to the left of it by the padding of the field, or half of it.
- There, a digit typed in the middle of an `<input type="number">` tears where it is, not at the end of the number; the same in an email field.
- There, on the keyboard of a phone, only the new letter tears: the keyboard sends the word it is composing at each key, and all of it tore.
- There, a number that is stepped turns its digits and nothing else: its last digit also tore, as if it were typed. The same goes for any value that the page sets.

## 0.9.25 - 2026-12-31

### Changed

- The digits of an `<input type="number">` turn like the wheels of a counter when it is stepped. Only those that change turn, each on a wheel of its own, the units first and the carry after them: round while they move, lit from above, flat again when they stop. Until now the whole number slid up or down. Quick steps and a key held down keep the wheels turning, and at `min` or `max` the last one gives a little and comes back.

### Fixed

- On Chrome's own HTML-in-Canvas, a view with a `mix-blend-mode`, or with a `clip-path` inside something faded or filtered, no longer takes the tab down as its page starts to turn. It is a fault of Chrome (seen in version 159) while it holds an element with a view transition of its own, there since DomLoom holds the page stage alone (0.9.16): a clipped element now has an opacity of its own for that moment, and where that does not help the whole page is held, as before 0.9.16. The same goes for a `clip-path` that an animation moves.
- There, a view with a clipped element (a heading for screen readers is one) turns whole. What came before it was missing in the view that leaves: the rows of a panel, or all of a view with such a heading outside its panels.
- There, a page at its top does not jump as it starts to turn when the control with the focus is out of sight.
- There, a page scrolled by more than a screen just as it starts to turn does not wait: the change of view could come up to 0.8 s late.

## 0.9.24 - 2026-12-30

### Fixed

- A press held while a new row makes room for itself lands on the button it began on. What stands under the stage goes down with it, up to 40 px in the first tenth of a second, and a button left from under a pointer that held still: the browser gave the click to what holds both, and nothing happened, in every browser. A pointer that travels more than 10 px still presses nothing.
- On Chrome's own HTML-in-Canvas, a page stage with a very long view (more than 16384 px of the screen) turns without a jump at the start. For some frames the view was seen stretched, almost three times as tall in a list of a thousand cards on a phone, then too low; where the page was scrolled it was not seen at all.
- On Chrome's own HTML-in-Canvas, a page that is scrolled does not show its top for two frames as it starts to turn, where the page stage is a flex column whose view grows to fill it (`flex: 1` on `.loom-source`).
- In Chrome on Android, with its address bar on the screen, a page does not go 56 px down for some frames as it starts to turn, nor is it seen stretched by as much. Chrome counts the height of that bar in where it places the picture of an element's own view transition, and in how tall it draws it.

## 0.9.23 - 2026-12-30

### Fixed

- A finger that comes down in a dialog or a list and lifts after it has closed presses nothing of the page under it. The browser gives the click to what is there by then: with a double tap on a button that closes a dialog, or a `hold` button that does, the second press or the end of the hold could land on a button of the page. The next tap is one of its own.

## 0.9.22 - 2026-12-30

### Added

- The skill for AI agents has a finished app to copy (`skills/domloom/starter`), which works as it is and becomes another by rewriting its words and its data in one file: pages that turn, titles that fly between them, parts that fly from a window to their row, rows that shatter with Undo, a ring that pours, a light when it is saved. It is made of choices proven in a real app.

### Changed

- `skills/domloom/SKILL.md` is a third of what it was, for models with little room: the starter, ten short recipes for the moments that count, a few rules and a list of checks. All the rest is in `skills/domloom/reference.md`.

### Fixed

- In Safari and Firefox, a button that a new row leads down takes the press where it is seen, also in a card that cuts what goes past its edge (`overflow: hidden`) and at the bottom of the window. In the page it is at once where it is going, past that edge, and for about a third of a second some presses on it went nowhere.
- In Safari and Firefox, a press in the moment between the arrival of a new row and its first picture reaches the button that is still seen under the finger. It used to go to the new row, which was already there and not drawn yet.
- On Chrome's own HTML-in-Canvas, the panels of a page that turns keep their colours. While the view is in the page stage's canvas the picture of a panel comes without its background, and what is translucent over it, such as the field of a number or the main button of the holo skin, was drawn in full colour, with jagged letters, for as long as the page turned. The same went for a stage whose own CSS paints no background, in every browser.
- A panel with rounded corners (`--loom-cut: 0px` with `--loom-radius`) has nothing outside them. On a dense screen the line of the cut corner left a dot of two pixels at the tips of the top left and the bottom right corner.

## 0.9.21 - 2026-12-29

### Fixed

- While a page stage waits for the picture of a change without a cut (`transition(update, { morph, cut: false })`, `discard`), a button that is not among the elements listed in `morph` and stays where it is takes the press. It used to go nowhere until the picture was there, up to about a tenth of a second.
- On Chrome's own HTML-in-Canvas, a press in the first moments of a page stage's transition reaches the element under it. For some 60 ms the browser shows a picture of the view, and the press stopped at the stage.
- On Chrome's own HTML-in-Canvas, a page stage's transition starts from where the page is scrolled. After a transition on a scrolled page, one that started higher up, near the top, showed the view at the old place for as long as it lasted, and the page jumped there and back.
- `transfer(from, to, { delay })` to another stage or to the page: until the flight leaves, its destination may be out of sight, as when the page scrolls to a new row once the dialog has shut. It used to end at once with `false`.
- Selected text can be read in Safari and Firefox. There the polyfill draws the colour of the selection over the letters, and the holo skin's was a full colour: a selected number was a plain rectangle. It is now translucent, and the text on it has a better contrast in every browser.

## 0.9.20 - 2026-12-29

### Added

- `transfer(from, to)` from `dom-loom/transport` also flies to an element of another stage, or outside any: from a dialog that shuts to a row of the page under it. The flight crosses the page above its dialogs, follows its destination when the page scrolls, and a row that has just been added waits for it to land. `delay` sends several one after the other. It used to resolve with `false` at once.
- `stage.reveal(element, { from, after, color })`: an element that was just added can assemble from a point, `from: [clientX, clientY]`, with a front of light that throws its grains outwards: where a finger pressed, or where something lands on it. With `after`, a promise, it has its place at once and stays out of sight until the promise settles, or until it takes the focus. `reveal` now returns whether the stage draws the arrival. In every arrival, the lights of what is not there yet are not drawn either.
- `stage.transition(update, { view: 'stock' })` on a page stage: of the views asked for by name while the page turns, only the last one is built. Before the swap it takes the place of the one that was to come; after it, the view that turns stays as it is until the end, and the last one asked for follows at once. The promise resolves with whether this view is the one that shows. Without `view` nothing changes: every update runs.
- `await stage.atRest()` resolves once nothing moves the stage's content any more: no change, fold, transition or overlay under way, its lists over the page included, and the content at its own size. For what has to be measured, scrolled to or tested there. Lights, currents and moving water do not count.
- `flare(element, { color })` from `dom-loom/material` lights an element from a script, as a click on an `[emissive]` one does: for a light that comes when something is done, such as a file saved, not when it is asked for. It returns `false` where nothing lights (no WebGPU, reduced motion, hidden).

### Fixed

- A press on a select's list that is shutting no longer changes the value just picked. The list is still seen for about a third of a second, and it took the press: it picked the option under the finger, over the one just chosen. While a list, a menu or a popover shuts, the page under it now takes the presses, as it does without WebGPU, where they close at once: going quickly from one select to the next, the second one opens at the first tap, even where the first one's list was over it.
- A double click on a menu item does it once, and one on a button that closes a dialog submits its form once. The second click used to reach the same button while the overlay shut. Nor does it press what was under the list, the menu or the popover that the first one closed: a second press within 350 ms, in the same place, goes nowhere.
- On touch screens, a select in a row that comes in with a `filter` or a `transform` can be pressed where it is seen. The button over it was placed while the row was still moving, and stayed up to several hundred pixels away once it had stopped.

## 0.9.19 - 2026-12-27

### Fixed

- On the polyfill, a new view is as sharp as the page as soon as a page stage's transition is over. The last picture of the transition, which has one pixel per CSS pixel, stayed over each stage until all of them had drawn: for up to a second their text was blurred, and the edge of that picture cut across the titles next to them. The stages now start under their own HTML, as they do when a page loads, and nothing is left over the view. On an iPad Pro 11" (M1), a title inside a stage is sharp 1.5 seconds after the tap instead of 2.3. The line of light passes a moment sooner, too.

## 0.9.18 - 2026-12-27

### Changed

- On Chrome's own HTML-in-Canvas, the frames of a page stage's transition are shorter, most of all on a phone. In an app whose fullest view has six stages, opening that view on a Pixel 7 Pro had a longest frame of 74 ms, and now has one of 46 ms; the time lost in slow frames went from about 300 to about 80 ms.
  - The view is copied far fewer times while it turns. For each copy Chrome reads back every canvas in the view, about 8 ms each on that phone. The stages of the new view that are on the screen now start one after the other under a picture that has them as HTML, and the view is copied once they have all drawn. Those further down start when the turn is over. A press, a key, the wheel or an input shows at once, as before.
  - The stages of the old view that are off the screen are left out of its picture. In that view, one turn went from 34 read-backs to 4.
- A new view goes in with less work, in every browser. A stage reads the skin's colours when it starts to draw, not when it comes into the page. On touch screens, the buttons over the selects of a view are measured together and then placed: twelve selects took 85 layouts of the page, and now take 5.

## 0.9.17 - 2026-12-27

### Fixed

- On Chrome's own HTML-in-Canvas, the page no longer jumps when a view that holds the focus changes while it is scrolled. The view takes its focus into the canvas, and Chrome scrolled the page to a place where the canvas was for a moment. It came with 0.9.16: a card discarded with its own button could send the page several hundred pixels up.
- The effects of a stage with `bare` no longer leave black on the page that shows through it. Text without a background got a black outline for about a second after an `[emissive]` press, black streaks ran under every line in a `melt` transition, and an `organic` one left a black copy of the old shape. The blade of a cut, what crumbles or assembles, shards, a page turn, a hologram, the foil of a tilted card and the loupe's rim are clean too. The same goes for overlays and page stages. Stages with a panel draw the same pixels as before.

## 0.9.16 - 2026-12-27

### Changed

- On Chrome's own HTML-in-Canvas, the rest of the page keeps moving while a page stage gets ready to turn. Its view goes into the canvas under a view transition, and Chrome draws no frame of the page while it takes the picture for one: right after the tap, the press on the nav stood still. Now only the stage is held, with `Element.startViewTransition()`. On a Pixel 7 Pro the longest frame of a turn went from about 110 to about 52 ms, and the motion starts about 45 ms sooner. Versions of Chrome without that method hold the page, as before.
- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.22. In Safari on a high density screen, the boxes and borders inside a closed `<details>` are no longer drawn over what comes after it, `overflow-x: clip` and `overflow-y: clip` cut one axis only, and an element that clips its overflow keeps its own `clip-path`.

### Fixed

- On the polyfill, a press or the focus on a stage of the new view no longer starts it while the page stage around it still turns. It is plain HTML until then, and takes the press; it starts when the turn is over. In Playwright's WebKit such a stage stayed empty after the turn; it was never seen on a real iPad.

## 0.9.15 - 2026-12-27

### Changed

- The first visit on a device gets its effects sooner. The program of the compositor compiles in 2 s on a Pixel 7 Pro (6.3 s before) and in 1 s on a Mac (1.8 s before), with every effect still in it and the same pixels: it holds fewer copies of the code that moves the picture. The page is plain HTML until then, as before; later visits take it from the browser's cache.

### Fixed

- The text of a stage is as sharp as the page's own, whatever the screen. It was drawn at 2 canvas pixels per CSS pixel at most, and enlarged on denser screens: a phone (2.6 on a Pixel, 3 on an iPhone), Windows above 200 %, a page zoomed in. Now it is up to 4 on Chrome's own HTML-in-Canvas and up to 3 on the polyfill.
- On Chrome's own HTML-in-Canvas, text is no longer blurred when a stage's content is not a whole number of screen pixels tall or wide, at any density. Its picture was scaled by a fraction of a pixel to fit the canvas. That was about half of the guide's examples on a Mac, and more on Windows at 125 %, 150 % or 175 %.
- A stage follows a change of the density alone, such as a window dragged to another screen: its canvas gets the new screen's pixels at once, not at its next change.

## 0.9.14 - 2026-12-26

### Added

- `[vessel][ring]`: the chart that pours, rolled up into a ring. It fills clockwise from twelve o'clock, what is poured runs down the ring from there, and the middle stays free for a total. `--vessel-ring` is how thick it is. It looks like a glass tube, lit from the upper left, at rest too, with reduced motion and without WebGPU: there it is plain CSS. DomLoom tells each layer where it starts. The guide has an example.
- Primitives `RING_VESSEL` (kind 47), `RING_POUR` (kind 48) and `RING_GLASS` (kind 49); the skin's `vessel` hook gets `ring`.

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.21. In Safari on a high density screen, the boxes, borders, shadows and icons of a picture are on the screen pixels where the page puts them.

### Fixed

- A `[vessel]` narrower than 24 px keeps its waves when its layers change again while they still move. They started again from flat.
- A ring gauge (`<meter ring>`, `<progress ring>`) no longer has a line across it, level with its middle. In Chrome it had one when its middle was the middle of a pixel, and so did the ticks of the loupe and the `focus` lines, upright.
- The first frame of a stage is no longer stretched. A stage with `fill` started with its content at its own height, and so did one whose content got taller while it started: on Chrome's own HTML-in-Canvas that frame showed the old picture pulled to the new height.

## 0.9.13 - 2026-12-26

### Changed

- A motion cut short by the next one goes on from where it is. A shape in an `organic` transition, the elements that fly in a transition without a cut (`cut: false`, `discard()`), and a `<details>` that opens or shuts start from the frame on the screen. They jumped to where the first motion would have ended, stood there for about a tenth of a second, and left from there. A blade, `curl` or `melt` cut and a number that rolls start from the finished picture, as before, and so does everything in a stage with a transparent canvas (`bare`).
- On Chrome's own HTML-in-Canvas, the stages inside a page stage hold still while the view turns, as they already did over the polyfill, and their line of light passes when the turn is over. Each frame that one of them drew made Chrome copy the whole view again: on a Pixel 7 Pro a turn between views with 4 to 6 stages had up to 39 frames slower than 20 ms, and now has 3 to 8.
- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.20. In Safari on a screen of density 2, the text of a page no longer jumps by half a pixel when a page stage's transition starts and ends.
- In the guide, a page changes into the next one: the bar and the list of pages stay, and the text comes in from the side it is on (Chrome and Safari; Firefox changes page as before, and so does every browser with reduced motion). The buttons of the "A control that pulls" example do something.

### Fixed

- A `<details>` shut again while it was opening keeps its panel in the picture. The canvas went back to the height it had before the opening, and what is under the body was cut off until the panel had shrunk.
- On Chrome's own HTML-in-Canvas, a press under a body that is shutting reaches what is shown there. It could land on another control of the same panel.
- A press on the body of a `<details>` just as it starts to shut no longer lands on the control that is about to come up in its place.

## 0.9.12 - 2026-12-26

### Added

- The guide has two new pages. "Material effects" shows the optional effects of 0.8.0 at work: letters that fly, shapes that flow, glass, a control that pulls, heat, light, the hologram and the live view. "Reference" lists every attribute, event, entry, function, word, skin option, draw hook, primitive and blend, with the contracts for a behaviour and a primitive of your own. The other pages say what they had left out, and a test fails when the library has something that the guide does not name.
- In the guide a link to a section glides there, the same way in every browser. Back returns to the place before, a scroll or a key stops it, and with reduced motion it goes at once.

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.19. Without native HTML-in-Canvas a page with several stages changes faster (on an iPad Pro the worst frame of a page change with 4 to 8 canvases went from 88 to 54 ms), and what is written on a canvas itself, a class or a colour, shows in its picture.

### Fixed

- A stage follows the window wherever it is laid out: it has the box its content would have as plain HTML, in every browser. In a grid column or a flex row it kept the width it had started with when the window got narrower or a tablet was turned, and stuck out of its place.
- A stage with `fill` gets shorter when its parent does. It stayed as tall as the parent had once been, and kept the parent that tall.
- A line of text in a stage as wide as its content (in a flex row, an inline block) stays on one line when the stage starts. About one in three went on to a second line, for a fraction of a pixel.
- A stage as wide as its content comes back when its view is shown again. After a time in a hidden view it was 0 px wide.
- A stage as wide as its content follows it: when a button in it gets a longer label, the stage gets wider, and narrower with a shorter one.
- On a page whose CSS sets `scroll-behavior: smooth`, a page stage's transition puts the window in its place at once. It scrolled there in about forty steps, under the turn.
- A list of removable items has its size from the first frame. Each item grew by the size of its remove button when the stage started, and moved what was under the list.
- `STENCIL`, a blend that the types and the README promise, is exported by `dom-loom` and `dom-loom/core`.

## 0.9.11 - 2026-12-26

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.18. Without native HTML-in-Canvas, a canvas that grows and leaves the screen before its new picture is drawn keeps its live elements in place, and Chrome 159 no longer warns about a CSS value it has renamed.

### Fixed

- In Safari, on a screen of density 2 (every iPad, iPhone and recent Mac), the stages of the view that leaves in a page turn are whole. Since 0.9.8 each showed only its top left quarter, twice as large, for as long as the turn lasted: their copies are made with a quarter of the pixels, and the shader that scales them took its coordinates from the size of the original.
- While a select's list, a combobox's or a menu shuts over the page, the page takes presses again where the list no longer shows. Its box stayed whole over the page until it hid: a press on a control that had just come back into sight did nothing for 0.1 to 0.3 seconds, in every browser. Where the list still shows, a press does not reach what is under it, as before. The same goes for every popover with an overlay stage, and for a dialog that is not modal.
- Without native HTML-in-Canvas, the content of a stage that grows keeps its size and its place from the first frame, for what the page reads, scrolls to and presses. Until the stage had its new picture the live content was stretched to the new height: in a list that went from 1 row to 36, `getBoundingClientRect()` gave a button of 46 px as 591 px tall and 19,000 px down, and a `scrollIntoView()` at that moment took the page to its end. The picture was never stretched.

## 0.9.10 - 2026-12-26

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.17. In Safari and Firefox lengths measured on the window (`vw`, `vh` and the others) are drawn as the page lays them out wherever they are written, in a custom property or an inline style too: content sized with them moved by a pixel or two at the end of a page turn.

### Fixed

- Without native HTML-in-Canvas, a stage just out of view also gets shorter in the frame that has its new picture, as one in view does since 0.9.9. When the stage above it got shorter at the same time and brought it into view, its content was cut for some frames. The layer that takes the presses keeps its scale in that frame too.

## 0.9.9 - 2026-12-25

### Fixed

- Without native HTML-in-Canvas, a stage that gets shorter keeps its height until its new picture is drawn, and changes both in one frame. It was cut at once: what stood at its bottom, such as the button under a list that has just lost a line, was gone for two to four frames and came back further up. The layer that takes the presses is no longer squashed in the meantime.

## 0.9.8 - 2026-12-25

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.16. With Chrome's own HTML-in-Canvas on a phone, or on a display of density 3, a stage that grows from nothing, such as the region of the first toast, shows its picture: it asked the GPU for a texture thousands of pixels tall, and a frame went by without it. In Firefox the live content of a canvas with a transform of its own lies where the canvas shows it.

### Fixed

- In Safari the page no longer stops while DomLoom copies what a stage shows. The copies of the stages in a page stage's view, made half a second after each change, held the page for 25 to 60 ms in an app on an iPad Pro 11" (M1), and up to 100 ms for a large stage. The GPU now hands over the pixels while the page goes on, at the density the copy is used at (a quarter of the pixels on that iPad): what is left is about 10 ms. The pieces of the last picture that cover the new view's stages at the end of a turn never leave the GPU.
- At the end of a page turn the view goes back to the page first, and its stages start a frame later. In the same app, on that iPad, the last frame of a turn takes 65 to 70 ms instead of about 110, and the longest one 116 instead of 255. No frame is longer than 34 ms while the page turns.
- Without native HTML-in-Canvas, a stage that grows and leaves the screen before its new picture is drawn no longer keeps its content stretched. Its buttons were hundreds of pixels below it until it came back into view: a scroll to one of them went to the wrong place. The content is at its own scale again after a quarter of a second at most.

## 0.9.7 - 2026-12-25

### Fixed

- In Firefox a dialog, a drawer or a popover with a width of its own takes presses also after its content has changed. A button that changed its own text, or a letter typed in a field, could leave it deaf: every press fell on the canvas, until something else in it changed. The stage took the canvas to a width of 0 for a moment to measure what is around it, and Firefox did not give the content its width back.
- A stage has the page's colours also when the page's stylesheet arrives after the stage has started. Safari runs a module without waiting for the stylesheets of the page, and a light, a ring or the line under a tab kept the skin's own blue.

## 0.9.6 - 2026-12-25

### Fixed

- In Safari and Firefox a press on a suggestion or an option just after its list has shrunk picks it. For a frame or two the list is still drawn at its old size, and a press on the option's new place went to the empty part around the list. Seen in automated tests, which press by the browser's coordinates; on a busy computer it lasted longer.

## 0.9.5 - 2026-12-25

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.15. In Safari the first focus of a field, typing in a page with several stages and the first opening of a dialog cost less: on an iPad Pro (M1) the longest frame at the focus of a field went from 17-69 ms to 13-28, and at the first opening of a dialog from 85 to 60.
- Whatever makes a panel taller or shorter now takes the panel with it: a `<details>`, a transition, an alert, a `[removable]` or a `reveal(element)` that adds rows. The panel had its new size at once, and the page under it jumped. A page stage follows its views the same way.
- An exclusive accordion (`<details name>`) slides both bodies, one shut and the other open. It switched with a cut. Bodies that stand side by side still cut.
- `[vessel]` pours. A new layer falls in as a stream, through what floats on it, heaps up where it lands and spreads; the others make room, and the waves cross the vessel and come back from its sides. A layer that goes runs off, and what lies on it sinks there. The levels only moved up and down under a wavy line, which started with a jump and left specks of a layer that had gone. The skin's `vessel` hook gets `alive` and `streams` in place of `slosh`, `phase` and `lean`, and each layer's `surface` is a list, a height for each column.
- Primitive `POUR` (kind 46), and `VESSEL` (kind 38) takes its surface from the parts of its item.
- A page stage waits a second at most for the GPU, the fonts and the compositor before a change of view. After that the view changes without a transition, and so do the next ones until all is ready. An adapter that never answered, or a font still loading, held the navigation of the app.
- An update that throws in a page stage's `transition()` rejects its promise with that error, as in any other stage. It resolved, and the error came with a `loom-fallback` event.
- Holo skin: the arc of a `[ring]` gauge fills its track. It was half as wide, and lay over the outer edge.
- Holo skin: a little more room under a `<legend>` and over the body of a `<details>`, clear of the brackets around the control; the reticle keeps the same distance from both sides of a control that touches the stage's edge.

### Fixed

- A page stage changes view also in a browser that has WebGPU but gives no adapter, such as Chrome on an Android phone with Advanced Protection. The update passed to `stage.transition()` never ran there, so an app that navigates with it stayed on its first view.
- A GPU device that is lost for good leaves the page working. A stage that was starting stayed empty, a page stage in the middle of a transition stayed frozen, and a hold, a toast or a dialog that was closing stopped half way. An adapter that does not answer within five seconds counts as missing.
- In Safari and Firefox a hit no longer flashes the whole panel white for a frame.
- In Safari and Firefox a form cleared by its `<button type="reset">` shows its first values. It could keep the old text, ticks and choices on screen.
- A new `[removable]` that starts a row takes the panel there in one motion. Half of the row came with a jump, once the remove button was in.
- A popover hidden and shown again in the same task is visible. It stayed open and transparent.
- Holo skin, without WebGPU: the list of a `<select>` shows which option the arrow keys or the pointer are on, and in Chrome a `<meter>` fills its slot. It filled the middle half.
- Holo skin: in Safari and Firefox the links of a breadcrumb and of a list of pages keep the skin's colours. They had the browser's own colour and underline.
- Holo skin, without WebGPU: the chosen star of a `[rating]` is no longer red, the mark of a chosen radio has no white border, and a button with `hold` is red only while it is held, or when it is the main action.
- A panel that changed size in a transition no longer shows the old panel's bottom border across it, or text left in black by a title in flight on a page stage.
- Holo skin: a `[ring]` meter that is hit glows around its circle. It flashed in a square.
- Holo skin: toasts stand in the corner of their panel. They took a row of their own under the first control, and covered buttons.
- Holo skin: the last `[removable]` of a list goes without moving what is under the list by a few pixels.
- A menu, a popover or a dialog as wide as its content stays 8 px clear of the sides of the screen. On a phone it could go past the right one, and the browser reported a `ResizeObserver` loop.
- In Firefox a number field whose arrows are hidden by its style no longer shows them.
- In Safari and Firefox a radio that another choice switches off loses its mark at once. It stayed marked until something else in the stage changed.
- Holo skin: in Safari and Firefox a checked box has its tick, and a `[badge]` its own small font. The picture of the stage had lost both rules.
- Holo skin: a `<select>` looks the same in every browser. Safari's was 28 px tall, with the system's arrows.
- When an alert makes room above the button that called it, the brackets stay where the button was as they fade. They flew ahead of it.
- A list that opens over the page is as wide as its field also when the page aligns the stage's content to the start.
- A press rings, throws its crest and plays the `release` sound only when its click lands. A finger that started on a button and lifted elsewhere, on a page or in a dialog that does not scroll, had them all without a click; so did a mouse let go off the button, or one that dragged a `carousel` by a button. A finger that moves before its press shows leaves no dent and plays no `press` sound, unless it clicks after all; one that already shows comes back up in silence as the finger leaves the button. The keyboard and the buttons with `hold` are as before. A skin's `press` hook gets `released` from the click.
- A form sent by a button with `hold` no longer flashes the keyboard of a phone or a tablet when a field is missing. The hold fires with the finger still down: the browser moved the focus into the invalid field, the keyboard began to open, and closed as the finger lifted. The field still shows its error and the browser's message; its keyboard opens when it is tapped.
- `exit: 'shatter'` runs smoothly on an iPad. The motion of the shards was worked out again for every pixel; now it is worked out once a frame. Breaking the controls of a panel on an iPad Pro (M1) went from 46 to about 110 frames a second, and each frame reaches the screen in 11 ms instead of 37. The picture is the same. A primitive's `exit.item` can return `parts` for this.
- Every animation costs the GPU less, from 1.6 to 4.5 times: sorting a table on an iPad Pro (M1) went from 59 to 120 frames a second. For each pixel the shader walked all the lights of the panel, all that bends the picture and all that flies in a transition, near or far; now the frame lists them with the box each one reaches, and a pixel skips those that do not reach it. The picture is the same. A primitive's `light` can say its box with `reach`; one that does not is drawn everywhere, as before.
- Two stages in motion at the same time no longer halve each other's frame rate. The limit of frames sent ahead to the GPU, new in 0.9.3, was one for the whole page; now each stage has its own.
- A dialog, drawer or popover with a `loading="lazy"` overlay stage opens once, the first time too. Its content showed whole for a moment as HTML, vanished, and only then opened. Now it stays unseen until its stage draws; when the GPU takes more than 600 ms to start, it shows as HTML and does not open again. Every later opening loses a frame or two of the last picture, whole, before the motion.
- The guide reads well at every size. On a phone and an upright tablet its pages and sections are in a menu that stays at the top, buttons and links have room for a finger, and tables become lists; on a desktop the sections of the page are beside the text, with the one being read marked. Lines hold about 75 characters, the text follows the size set in the browser, and no page is wider than the screen, from 320 px up and with the text at twice its size. Going from page to page nothing flashes or jumps: each page comes with its styles, its examples and their code already in it, where a script built them after the first paint. Its fonts come with its styles too: the title and the menu could show in another font for a few frames. The example of `vessel`, which had no width and showed nothing, shows its layers.

## 0.9.4 - 2026-12-24

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.11. In Safari, pressing and releasing a button that the page styles no longer rebuilds the stage's picture: five quick taps on a button that moves two meters cost 5 builds instead of 15 on an iPad Pro (M1), and fewer frames come late.

## 0.9.3 - 2026-12-24

### Changed

- A finger dents a button 60 ms after it lands, or as it lifts if sooner, so that a scroll that starts on a button does not dent it or play its sound. A quick tap still shows the whole effect. Holds, the mouse and the keyboard answer at once, as before.

### Fixed

- A heavy effect no longer makes the whole stage fall behind on a 120 Hz screen. Frames were sent to the GPU faster than it could draw them, and they queued: with quick hits on an iPad Pro (M1), what showed was a quarter of a second late, and stayed late for seconds. Now a frame waits while two are still being drawn, so the frame rate drops for a moment and the delay stays under about 40 ms.
- An effect that bends the whole panel (the shock wave of a hit) costs the GPU much less: for each pixel the shader walked the scene's items twice to displace the picture, now once. The picture is the same.
- When several meters drop together, or one soon after another, one shock wave crosses the panel instead of one per meter: the hardest hit's, or the latest one's. Two of them shook the panel twice as hard. Each bar still jolts and flashes. A skin's `gauge` hook tells it by `hit.wave`.
- A press that the browser cancels (the finger scrolls the page) or that ends because the window loses the focus comes back up without the ring, the crest and the `release` sound: it was not a click. A skin's `press` hook never gets `released` for it.
- Holo skin: a small button (up to 48 px) dents around its centre. Pressed off centre, its icon moved about 1 px to the side. From 48 to 96 px it leans more and more toward the finger, and wider ones as before.

## 0.9.2 - 2026-12-24

### Changed

- An `<input list>` opens its suggestions on a click, on typing and on an arrow key, not when it only gets the focus (from Tab, from a dialog that opens, from a script). A click also opens them again on a field that already has the focus.

### Fixed

- On a touch screen, scrolling the page with a finger that starts on a `<select>` no longer opens its list: it opens when the finger lifts in place. A mouse still opens it as it presses.

## 0.9.1 - 2026-12-24

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.9. In Safari an `:active` rule elsewhere in the page no longer makes the drag of a `carousel` strip stutter; only one that matches the strip or its slides still does.
- A `carousel` strip bounces at its ends again where the system does (`overscroll-behavior-x: contain`, as before 0.9.0): with this polyfill the bounce is smooth in Safari. To make it stop at its ends, set `overscroll-behavior-x: none` on it in the page's CSS.

### Fixed

- A `carousel` strip no longer ends up past its last slide, with an empty space after it: Safari on an iPad lets a smooth scroll run past the end and leaves the strip there, so quick clicks on its arrows pushed it on. An arrow (`data-step`) now sends it to its ends at most, quick clicks add up slide by slide, and a strip that any script leaves past an end comes back.

## 0.9.0 - 2026-12-23

### Added

- `<input keystroke="glitch">` (in `dom-loom/field`): each character typed tears and settles into its letter, whether the value is valid or not. It draws in the accent colour and plays no sound: the invalid glitch keeps the signal colour and its own. Off with reduced motion. A skin draws it with the `keystroke` hook and times it with `durations.keystroke`.
- `static` works on a running stage: put on, its content goes back to the page as plain HTML; taken off, the compositor takes it again. Values, focus, caret and listeners stay, and `stage.ready` gives the new answer. Before, a stage read it only when it started. The demo's Ops panel has a switch for it.
- `STENCIL`, a blend for `PILL`: it covers the box and cuts text and bright lines out of it, dark.

### Changed

- Holo skin: on a touch screen (`pointer: coarse`) buttons, fields, tabs, radio segments, sortable headers, page links, menu items, sliders, stars and remove buttons are about 44 px. The size comes from the skin's zero-specificity padding and sizes, so a page's own still win; with a mouse nothing grows. A chip's remove button is now as tall as the chip (32 px instead of 22, the chip keeps its height), the other remove buttons are 24 px, and breadcrumb links have a taller hit area.
- Holo skin: placeholders and the number in a badge now reach a contrast of 4.5:1. The number is dark on the signal colour, and so is the text of the selected radio segment, cut out of the fill as it slides over the letters. `--loom-on-signal` sets that colour (the page's `--loom-void` by default): with a dark signal colour, set a light one.
- A lazy stage out of sight waits while a stage on screen is starting (3 s at most). In Safari the two shared the main thread: on an iPad Pro, this and fewer font files in the demo take its first panel from HTML to the GPU in about 280 ms instead of 405.
- On a touch screen without native HTML-in-Canvas, a `carousel` strip gets its pictures ready as soon as it is in view and the page is still. On an iPad Pro 11" (M1) the first drag lost 3 to 6 frames in its first quarter of a second; it now loses none, like the next ones.
- A `carousel` strip stops at its ends instead of bouncing (`overscroll-behavior-x: none`): in Safari the bounce opened a gap there, and each of its steps was a new picture. A page's own rule still wins.
- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.7. In Safari a key in a focused field no longer holds the page: on an iPad Pro 11" (M1), in the demo, the copy of the panel to the GPU takes about 2 ms per key instead of 27, and scrolling down the whole page the first time loses 6 frames instead of 17. A strip that scrolls sideways (`carousel`) follows the finger more closely: in the demo's Archive, on the same iPad, it is drawn with a new picture in every frame, 60 a second, instead of about 12. A slow image decode no longer stops the drawing of the page for seconds. In Safari, a positive `tabindex` in a stage now orders its element among that stage's content only. No API change in either package.

### Fixed

- Dragging a `carousel` strip with the mouse no longer stutters in Safari. The drag set a style and an attribute on the strip, and each change threw away the pictures the polyfill scrolls it with: on a Mac a drag of 0.7 s got 30 to 33 new pictures, and now gets one in every frame. The strip is no longer marked with `data-dragging`; the state is the stage's (`:state(loom-strip-dragged)`).
- A `carousel` strip let go after a drag glides to its slide in Safari, where it jumped there.
- A `<meter>` whose value is right on `low` or `high` gets the colour the browser gives it: with `high="3" optimum="5"`, a value of 3 is good, where the GPU drew it as a caution.

## 0.8.0 - 2026-12-23

### Added

- Experimental effects, each an import of its own that the full `dom-loom` entry leaves out, each shown in the demo at one moment: `transport` (an element's pixels fly to where it goes), `organic` (a liquid silhouette between two shapes), `glass` (round lenses), `magnetic` (a pull around a control), `material` (`heat` that builds with the pace of hits, an `emissive` lamp whose light rakes across the panel, a `hologram` projection that lands on the page) and `portal` (a live inset that can zoom on an element and follow it with `portal-zoom` and `portal-focus`). `physics` and `history` stay out of the demo. Their markup, limits and tests are in `docs/material-engines.md` in the repository; they can change before they leave the experimental state.
- `stage.pointOn(event, el)` and `stage.shows(el, point)` for behaviours: the point where a press lands on an element, also when it reached the element through a portal or a loupe, and whether a point is over where an element is drawn.

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.5. Without native HTML-in-Canvas, a control styled by the page around its stage through `:has()` or a sibling selector (`body:has(#dark:checked) .card`) is drawn with that style, and drawn again when it changes. No API change in either package.

### Fixed

- Through a portal, the loupe, the `lit` light and a tilted card no longer open over the portal, where their element is not drawn. A press, `heat`, `ink`, a `physics` kick or a file dropped through a portal starts where it lands on the element: before, a press bent its element toward the far-away pointer.
- Without native HTML-in-Canvas, a panel stage that starts no longer flashes. Its content stays on screen as HTML until the canvas has its first picture (the polyfill's `livefirst`), and a press there reaches it. That picture keeps the CSS look of the controls' states and is shown alone; `data-renderer` turns to `webgpu` once it is on screen. The GPU lights the controls in the picture made after it, and the line of light passes over them as it does with native HTML-in-Canvas. The time those pictures take no longer counts as having seen the stage, nor does the time it is `inert` under a loader: the line was dropped on some loads. The demo's loader now stays until the GPU draws the first stage (2.5 s at most), so Safari shows it lit from the start, as Chrome does. Before, the canvas showed the panel colour alone while the first picture was thrown away and made again: a flat box without its cut corners, for a few hundred milliseconds in Safari. The skin's `[data-renderer=dom]` state rules now also hold while `loading`, so a selected option, a switch or a slider's fill no longer went out at the start and came back with the GPU. The selected segment of a group of radios has, in CSS, the slanted shape the GPU draws, where it used to be a red rectangle that turned into it: also without WebGPU. Overlay stages still wait for their picture to open.

## 0.7.7 - 2026-12-22

### Changed

- `stage.discard()` also takes a list of elements: they crumble together, and what follows them moves once.
- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.4. Without native HTML-in-Canvas, a picture in the making is no longer thrown away for a change that does not alter its look: the polyfill's own style sheets, a class no rule names, or an attribute whose rules match as before. At the demo's start, the builds thrown away are the ones a stage's switch to WebGPU really restyles. No API change in either package.

### Fixed

- Many toasts timing out one after another no longer make the stage flicker. Each started a removal that cut the last one short, and the stage alternated between a frame of the old picture and a live one: the lights of the whole stage (rings, buttons, frames) went out and came back, and the toasts' countdown bars jumped. Toasts whose time runs out while others are leaving now wait for them and leave together. While a transition without a cut waits for the new picture, what does not fly keeps its lights, and an element with a flight keeps them where its flight shows it.

- During a transition's cut, the lights of the new layout (meter and progress bars, and the other primitives drawn over the picture) wait for the blade like the rest of the new page. Before, they appeared at once over the old page. In the demo, Redeploy showed the Hull and Shield bars over the Aborted title before the blade reached them. The cut now records how much of each pixel is still the old page, and the lights are drawn only where the new page shows.
- The boot sweep no longer hides a stage's content. Until a stage starts, its content is plain HTML on the page. The sweep used to blank that content and reveal it again under the line of light, so a panel could appear, vanish and come back. The line now passes over the content, which stays visible, as after a page transition.
- The boot sweep runs once, as the stage comes into view (30 % of it). A stage that starts before it is seen keeps its line for then and draws nothing meanwhile. Before this change the sweep often ran off screen, or late, when scrolling paused over a stage that had been in view for a while.
- A tilted card settles flat once when the pointer leaves it. Its springs swung past flat, and the card stopped being drawn, came back with its glare at full strength and stopped again, a flicker at the end of every hover. The springs are now critically damped, and the glare and the card's shading fade with the hover (`glow` in the skin's `tilt` state), so a flat card draws the page as it is.
- A tilted card in a scroller shows only where the scroller shows it (`clip` in the skin's `tilt` state; `h.z`, `h.w` of `TILT`). Before, a card cut by the demo's Archive strip lit up beyond the strip's edge. Around a turned card the page now shows under its shadow, where the background colour used to cover the next card's edge.
- When a scroller moves under a still pointer, the card under the pointer is the one that turns. Before, the card first hovered stayed turned and lit as it slid away.
- A carousel that stops eases out of its curve without bending back the other way: its speed spring is critically damped.
- A lazy stage now starts within three screens of the viewport (240 px across), nearest first, so that it is ready before it is seen however fast the page scrolls. A stage out of sight starts even while the page scrolls; one already on screen still waits for scrolling to pause. Before, lazy stages started only a screen away and only once scrolling paused, so a quick scroll reached panels that were not ready and skipped their sweep. A stage that was in view for more than half a second before it could start (a jump into view, then a scroll that never paused) starts without a sweep. A stage seen only in passing keeps its sweep for the next time it comes in.

## 0.7.6 - 2026-12-21

### Changed

- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.3. It follows Chromium's rules of 2026-12-11 to 15: a modal dialog or popover that is a child of a canvas keeps its own position and takes pointer input, a drawable in the top layer is placed and hit tested at its own place, and SVG clip paths, masks and filters apply by where they lie. No API change in either package.

## 0.7.5 - 2026-12-20

### Fixed

- On touch browsers, a single select inside a stage uses a focusable combobox trigger while its native select retains the form value. Keyboard accessory navigation on iPad no longer focuses the native picker.
- Added user-interaction regression coverage for touch select focus, selection, form-data serialization and dismissal by navigation.

### Documentation

- Documented mobile form integration, the distinction between stage behaviour and application scrolling, the Safari visual viewport coordinate inconsistency, and physical-device regression checks.

## 0.7.4 - 2026-12-20

### Fixed

- On iPad Safari, tapping a combobox suggestion keeps focus on the field until the click selects the suggestion. The extra mouse event after touch release no longer dismisses the list early.

## 0.7.3 - 2026-12-19

### Fixed

- Tapping a single select on iPad opens only the DomLoom list. Keyboard and assistive activation keep the native picker.
- A single tap on a navigation link closes the open select list and follows the link.

## 0.7.2 - 2026-12-19

### Fixed

- On Safari, a page stage copies a returning stage's picture through a separate WebGPU canvas before reading it, avoiding the blank or stale copy seen when the visible canvas is drawn and read in the same task.
- After a page transition on the polyfill, stages reveal their existing picture and run a light-only scan over it. The scan respects reduced motion, `boot="none"` and skins with `boot: null`.
- Presses during an opening details slide or combobox list now map to controls as they enter the presented picture.
- A floating combobox keeps its scroll viewport while reopening with more options. Pressing Escape before releasing the pointer cancels the selection.
- The minimum version of `@giuseppe-scotto-lavina/html-in-canvas-polyfill` is now 1.1.2. It defers a WebGPU bitmap resize until the frame is drawn, avoiding a stretched picture when a details panel changes height.

## 0.7.1 - 2026-12-19

### Changed

- The polyfill is `@giuseppe-scotto-lavina/html-in-canvas-polyfill` ^1.1.1. Its fixes that reach a page with DomLoom:
  - In Safari a picture of more than 128,000 pixels (an `<img>`, a canvas) is decoded in time for the first picture of its stage. A CSS background of that size is still missing from it: use an `<img>`.
  - `:scope` in `querySelector()`, `matches()`, `closest()` and style sheets is the element it stands for, not the stage's canvas.
  - An effect host that is used again starts without the input map of its last use. DomLoom 0.7.0 saw to that itself for a page stage, and no longer does.

In Safari on the same iPad, the nav of 0.7.0's entry draws as it did: 26.5 draws in the 900 ms after a tap that changes section, and a longest pause of 56 ms on average and 76 at worst (14 taps).

## 0.7.0 - 2026-12-18

On the polyfill (Safari, Firefox, Chrome before 157) a page stage's view stays on screen, as live HTML, until its canvas has drawn it, and the canvas and its effect host are kept for the next transition. In Safari on an iPad Pro 11" (iPadOS 27.2.1), in an app whose nav is a bare stage with a ripple and whose page stage turns between three sections, the nav keeps moving through a tap that changes section as through one that does not: 26.6 draws in the 900 ms after the tap, against 26.0 for a tap that changes nothing, and a longest pause of 51 ms on average and 74 at worst (17 taps, from the second turn on), against 89 and 109 on 0.6.0 the same evening (8 taps). The turn starts after 560 ms, against 637. The first turn of a page makes the host: a longest pause of 56 to 80 ms over four loads, against 103.

### Changed

- The polyfill is `@giuseppe-scotto-lavina/html-in-canvas-polyfill` ^1.1.0.
- On the polyfill a page stage's transition uses no view transition: the view is the page's own HTML until the canvas shows its picture (the polyfill's `livefirst`), and the two change places in one frame. Until then the old view works: a press on it lands before the view changes (the change waits for the press to end, 1.2 s at most), a field takes the focus and what is typed, and the page scrolls. On Chrome's own HTML-in-Canvas nothing changes: the view transition is still there.
- On the polyfill a page stage keeps its canvas and its effect host, paused, for 30 s after a transition. They hold about 20 MB of GPU memory meanwhile, about 80 at `transition-dpr="2"` (Chrome's GPU process on macOS). They are made again when `transition-dpr`, the display's density or the GPU device changes, and let go of with the stage or when they fail.
- On the polyfill the stages inside a page stage's view are paused before the view goes into the canvas, and go on once it is back; a stage whose host is already paused is left paused. In Safari each shows a copy of itself until it has drawn again.
- The content of a page stage keeps its margins inside the stage (`display: flow-root`). At rest the margin of the view's first or last element came out of the stage, and the view moved by it when it went into the canvas and when it came back. A margin that collapsed with one outside the stage now adds to it.
- `transition()` called on a page stage while another transition of its is being prepared waits for that one's update: the updates run in the order they were asked for, and the last view asked for is the one that stays.

### Fixed

- The second of two taps on a nav close together is not lost in Safari on iPadOS, which sends no click for a tap when the page changes under it: of ten pairs of taps 150 to 440 ms apart, the second section was not shown nine times on 0.6.0, and is shown all ten now. A page stage waits for the presses elsewhere in the page too before it changes the view, 1.2 s from their start at most. The same on both paths.
- A tap lasts until its click, which Safari on iPadOS sends 100 to 160 ms after the finger has left: a view that changed, or a stage that started, in between gave the click to what was under the point by then.

### Known limits

- What is left of the pause is the app's own work to build the new view, and its style and layout.
- The first transition of a page still makes the host when it is asked for.

## 0.6.0 - 2026-12-18

A page stage's turn blocks the main thread less, so the other stages of the page keep moving. In Safari on an iPad Pro 11" (iPadOS 27.2.1), in an app whose nav is a bare stage with a ripple and whose page stage turns between three sections, a tap that changes section draws the nav 24 times in the 900 ms after the tap, against 13 on 0.5.4; its longest pause is about 90 ms, against 178 (the worst 112, against 200), and the turn ends after about 1900 ms, against 2310 (two rounds of taps, each interleaved with 0.5.4's). A tap that does not change section draws the same as on 0.5.4.

### Added

- `transition-dpr` (`transitionDpr`): the density of a page stage's canvas during a turn. On the polyfill the default is 1, whatever the display: the pictures of the old and the new page cost a quarter of what they cost at 2 on a Retina display. On native HTML-in-Canvas the default is the display's density (at most 2): measured in Chrome at density 2, a turn drops no frame either way. A value above the display's density is lowered to it. The stage at rest, and every other stage, keep the display's density. `transition-dpr="2"` gives back 0.5.4's turn, pixel for pixel but for the stage copies (below).

### Changed

- The stages outside a page stage keep moving while its view transition holds the screen: base.css names them (`view-transition-name: match-element`, `auto` where it is not supported) with the class `loom-live`, so the browser shows them live and not as part of the frozen picture.
- The stages inside a page stage stop drawing during its turn: the turn shows their copies. They start again when the view goes back to the page.
- On the polyfill in Safari, the copy of a stage inside a page stage is made at rest, half a second after the stage last drew or changed, and is used as is at the next turn; one that is not ready is made at the tap, as before. Copies are JPEG (quality 0.92) for opaque stages and PNG for the others, at the turn's density: Safari decodes them sooner. At `transition-dpr="2"` the turns' frames differ from 0.5.4's on at most 0.03 % of the pixels, by at most 28 levels, inside the copies.
- The effect host of a turn is made after the view transition's update, not inside it, and with the canvas already at its size.
- When the view goes back to the page, each stage that is not drawn yet is covered by its own piece of the last picture, not by one picture of the whole page.

### Known limits

- The view transition still holds every rendering of the document while it captures the old view and runs its update: in Safari that is the longest pause left, about 90 ms when leaving a heavy section. The picture of the old page is still made at the tap, and the pictures of the old and new pages are each one block of work on the main thread. Taking these away needs the polyfill: a picture of an element made in place, before the tap; a picture made over several frames; an effect host that keeps its canvas between turns.

## 0.5.4 - 2026-12-17

### Changed

- The polyfill is `@giuseppe-scotto-lavina/html-in-canvas-polyfill` ^1.0.7. A new canvas gets its first picture sooner when other canvases are busy, the effect host gives its canvas its final size before that picture, and a write that changes nothing no longer throws away a picture being made. With DomLoom that is a page stage's turn: its view goes into a new canvas, among the stages of the page. 1.0.7 is published under npm's `next` tag, so `^1.0.6` still installed 1.0.6: the range names 1.0.7. In Safari on an iPad Pro 11" (iPadOS 27.2.1), in an app whose page stage turns between three sections, the new page is at rest sooner after the turn's update: 296 ms against 410 for one section, 642 against 695 for another, 288 against 289 for the third (means of 9 turns each).

### Fixed

- A page stage says it is drawn by WebGPU (`data-renderer`, `data-mode`) before its view goes into the canvas. It said so once its compositor had started: the CSS of the view changed (base.css hides the native parts the skin draws) while the polyfill was making its first picture, which was thrown away and made again. In the same app on the same iPad, the turn to the section with the most content was at rest after 542 ms against 642 (the slowest of 9, 582 against 834), and none of its first pictures was thrown away, against all nine.
- A stage writes `data-draws` only when its value changes. A page stage wrote it again at every turn, and the polyfill before 1.0.7 rebuilt its pictures for it.
- A page stage whose compositor cannot start (no WebGPU context, a pipeline that fails) gives its view back to the page, and the view changes without a transition. The view stayed in the canvas, and the change never happened.

## 0.5.3 - 2026-12-17

The code is 0.5.2's: this release brings the corrected documentation to the package.

### Fixed

- The skill in the package (`skills/domloom/SKILL.md`) said it targets 0.5.0, and its blank app installed vite 7.3.7, whose dev server has a critical advisory (GHSA-p4f5-76q4-ffq7): it targets this release and installs vite 7.3.8. Its table of symptoms has 0.5.1's advice for a large photo in Safari: an `<img decoding="sync">`, not a CSS background.
- The README lists `npm run test:visual`, and it and CONTRIBUTING say where the suites run: CI runs the unit tests, the types, the build and `npm run test:startup` on a software WebGPU; the other browser suites need a GPU and run locally before every release.

## 0.5.2 - 2026-12-17

### Changed

- The polyfill is `@giuseppe-scotto-lavina/html-in-canvas-polyfill` ^1.0.6, which does less work on the main thread when a page resizes a canvas or brings a new one: with DomLoom, a stage that changes size, a dialog or a drawer whose overlay stage opens, a page's toast that arrives. In Safari on an iPad Pro 11" (iPadOS 27.2.1), opening the demo's drawer and its confirm dialog four times each drops 12 and 10 frames, against 30 and 31 on 1.0.5, and the longest pause of the first opening goes from about 155 to 105 ms; three of a page's toasts drop 2 frames, against 5. A rule that a page changes through the CSSOM (`rule.selectorText = …`, `rule.style = …`) now reaches a stage's picture and its hit testing at once. Every stage of the demo draws the same pixels as on 1.0.5.

### Fixed

- A press that begins on a stage before its first frame and ends after it clicks the control it ended on. On the polyfill the press began on the bare canvas and ended on the control, so the browser gave the click to the stage, and it was lost: a press on a button of a new view right after a page stage's transition, for one. It could happen on 1.0.5 too; with 1.0.6 such a press met it seven times in ten.
- A hold button (`hold`) completes its hold in Safari on macOS when the press is automated (WebDriver): the hold, the press marks and the toggles timed themselves from the event's `timeStamp`, which Safari gives such input from another origin than the frames'. They now read the time when the event arrives.

## 0.5.1 - 2026-12-16

### Fixed

- In Safari (and wherever the polyfill draws), the stages of a view stay full through a page stage's transition. Those of the view that left and of the one that came were empty boxes for the two or three seconds of the turn. Three causes:
  - The stages of the new view started during the transition, and the picture of the view had their empty canvases. They now wait for its end: until then their content is plain HTML, and in the picture. On Chrome's own HTML-in-Canvas they start at once, as before.
  - Safari decodes a large picture inside an SVG image late, and the stages of the old view were missing from the only drawing that is kept.
  - After the transition a stage shows nothing until its first frame. The last picture of the view stays over them until they have drawn: two seconds at most, and it goes at the first press, key or scroll.

For a large photo in a stage's content, use an `<img decoding="sync">` rather than a CSS background: Safari leaves a large background out of the stage's first picture.

## 0.5.0 - 2026-12-15

### Added

- `transition({ morph })` takes a function that returns the elements, read before and after the update: those the update adds assemble block by block, next to those that fly and those that crumble.
- `transition({ stay: true })` on a page stage, for a change within the view (a card that leaves, arrives or moves): the page keeps its scroll, and only what is on screen is drawn and moves. `discard()` works on a page stage at rest, in the same way.

### Changed

- The streak behind a flying element fades with its speed. It was there or not at all, and at landing, where the element slows down and overshoots, it blinked.
- A listed element that does not move is drawn still: it went through the line-by-line reassembly in place.

### Fixed

- On a transparent canvas (a page's toasts, a page stage) what crumbles fades into the page. It turned black before it went.
- When the older of two toasts (`toasts="viewport"`) has left, the other one no longer disappears for a frame.
- A press held while a page stage's transition starts or ends keeps its click.

## 0.4.2 - 2026-12-15

### Fixed

- A stage that starts (or goes back to plain HTML) below the top of the page no longer moves the view in Safari. For an instant it held both the canvas and its content, one under the other; WebKit's scroll anchoring followed the content down and stayed there: the page jumped by the height of the stage, and a click in progress was lost.

## 0.4.1 - 2026-12-15

### Fixed

- While one of the page's toasts (`toasts="viewport"`) leaves, the ones under it stay where they are and take clicks. The list got shorter from the top at once, and the toast that crumbled was drawn over the one that stayed: for half a second its button (an "Undo") could not be pressed.
- The list of a combobox or a select that opens under a still pointer takes the first click. That click took the focus from the field, which closed the list and lost the choice.

0.4.0 was tagged but not published to npm: this release carries its changes.

## 0.4.0 - 2026-12-15

### Added

- `fps` caps the frames a stage draws, to spare the GPU and the battery: `fps="30"` on a stage, or on an element around stages (`<html>` for a whole app). The motion keeps its speed. `stage.fps` reads and sets it, and `<LoomStage fps={30}>` in React.
- `[water]` (`dom-loom/water`): an element under moving water, with a slow swell and caustics. It is the first effect that moves without the user, so it comes to rest by itself and draws no frame: after `water-idle` seconds (20) without a pointer, a key or a scroll, off screen, in a hidden page, behind a modal dialog, and always with reduced motion. Clicks land where the swell shows them.
- `[vessel]` (`dom-loom/vessel`): a stacked chart whose layers pour from the old levels to the new ones and slosh. It goes on from where it was when the page draws it again with the same name. Plain CSS draws it at rest and without WebGPU.
- Primitives `WATER` (kind 37) and `VESSEL` (kind 38), and the draw hooks `water` and `vessel`.

### Fixed

- An option of a combobox or a select that is pressed and released in place is picked also when its list moves under the pointer in between. The choice was lost.

## 0.3.5 - 2026-12-02

### Added

- `boot="none"` on a stage, or on an element around stages, starts them without the boot sweep. It is read when a stage starts: an app sets it on `<html>` while it starts and removes it once the stages in sight have started, so it opens still and stages that start later sweep as usual. `<LoomStage boot="none">` in React.

### Fixed

- A stage reads its colours again when a stylesheet arrives in the page's `<head>` or changes. A stage that started before the page's stylesheet (on a bundler's dev server, which injects stylesheets as its modules run) kept the skin's default colours.

0.3.2, 0.3.3 and 0.3.4 were tagged but not published to npm: this release carries their changes.

## 0.3.4 - 2026-12-02

### Fixed

- `<LoomStage bleed>` in React: the component passes `bleed` (true, `'inline'` or `'block'`) and its props declare it.
- Documentation: the guide lists `bleed` among the stage attributes and in the bar of an app's navigation, and `--loom-toasts-bottom` with a page's toasts; the skill names both; the README lists `npm run test:select`, which CI now runs.

0.3.2 and 0.3.3 were tagged but not published to npm: this release carries their changes.

## 0.3.3 - 2026-12-02

### Added

- `--loom-toasts-bottom` (16px) raises a page's toasts (`toasts="viewport"`) above a bar the page keeps at the bottom.
- `bleed` on a stage gives what it draws past its controls (the reticle around the first and last link of a nav) room around the content without moving the layout: the stage reaches `--loom-bleed` (12px) past its box and pads its content by as much; `bleed="inline"` or `bleed="block"` for one axis.
- `--loom-radius` rounds a holo panel (with `--loom-cut: 0`); a page stage paints the rounded corners in `--loom-void`, like the cut ones.

### Fixed

- In a select's or a combobox's list that scrolls, the arrow keys and the opening scroll the list to the lit option, and the light is drawn only where the option shows inside the list.
- A page stage holds the screen with a view transition until its canvas has drawn on Chrome's own HTML-in-Canvas too, which can present the canvas before it has drawn; it did so only on the polyfill.

## 0.3.2 - 2026-12-02

### Fixed

- A `<select>`'s list, or a combobox's, that has no room in its stage under the field no longer opens where the canvas cannot draw it. It opens over the page in a popover in the top layer, with an overlay stage of its own, anchored to the field (above it when the viewport has no room below), at least as wide as the field. It opens and shuts with motion, and the page does not move. A list with room opens inside the stage as before.
- A popover's overlay shuts with motion before it hides when a menu item is chosen, on Escape or Tab in a menu, and for a `command="hide-popover"` button; it used to disappear at once.

## 0.3.1 - 2026-12-02

### Changed

- The polyfill is `@giuseppe-scotto-lavina/html-in-canvas-polyfill` ^1.0.5, which follows Chrome's own HTML-in-Canvas in two more places: a drawable canvas is a stacking context, and `object-fit` (which a stage sets for the frames between a resize and its first picture of the new size) maps drawing and hit testing through the rectangle where the canvas shows its bitmap. Every stage of the demo draws the same pixels as on 1.0.4.

## 0.3.0 - 2026-11-26

The first public release. It depends on `@giuseppe-scotto-lavina/html-in-canvas-polyfill` ^1.0.4, whose snapshots embed only the font subsets a tile of simple text uses and resolve `rem` against the page's root.

### Added

- `<loom-stage>`: one canvas and one WebGPU compositor per panel, drawing the live HTML inside it through HTML-in-Canvas (native on Chrome 157+, the polyfill elsewhere), with zero frames at rest and a plain-CSS fallback without WebGPU.
- Form controls with game feel: presses that dent, a reticle that locks onto hover and keyboard focus, hold-to-confirm buttons with a screen-reader alternative, sliding radio selections, stretching switches, liquid ranges, glitching invalid fields, rolling numbers, interval ranges, a datalist combobox.
- Feedback and collections: game-bar meters and progress (damage trail, shock, segments, rings), ARIA tabs with a scoped blade cut, details that slide and crumble, sortable tables whose rows fly, `aria-current` markers, ratings, dropzones, removable chips, toasts, alerts, badges, busy regions.
- Surfaces and effects: tilting foil cards, bending carousels, elastic splitters, a magnifying loupe, a point-light surface, fluid panels.
- Overlays: dialogs, drawers, popovers, ARIA menus and select lists drawn by transparent stages.
- Transitions: `stage.transition(update)` with a blade cut, morph flights between states, crumbling exits, `style: 'curl'` and `style: 'melt'` cuts, and `exit: 'shatter'`; the new page stays live while they play, and ghosts are the picture as it was presented.
- A modular build: per-component entries, a shader compiled from the primitives a page imports, a presence mask for primitive kinds 1 to 63, and paint blends `ADD`, `BEHIND`, `OVER`, `INK`, `INVERT`.
- Skins: `defineSkin` and `extendSkin`, the `holo` skin, token fallbacks that read the page, `draws` and `reticle` options.
- React and Vue helpers, TypeScript types, and a skill for AI agents (`skills/domloom/SKILL.md`).
- A demo console (Loadout, Ops, Roster, Supply, Comms, Archive), and browser suites on the native and polyfill paths with pixel checks of the input mapper.
- A guide with live examples for every feature (`guide/`, published with the demo), and its browser suite (`npm run test:guide`).
- Types for `dom-loom/core` (without the primitive kinds it does not export), for each `dom-loom/primitives/*` entry, and for the stage's behaviour API (`listen`, `draw`, `visible`, `pointOf`…).
- For pages that are apps:
  - `bare` and `fill` on a stage. `bare` has no panel, and the page shows through its transparent canvas. With `fill`, the content takes the height the stage's parent gives it. Together they wrap a layout element, such as a nav in a header.
  - `toasts="viewport"`: a page's notifications at the bottom centre of the viewport, in a bare stage of their own.
  - `removable="row"` for removable items that are not chips.
  - `loom-plain` for buttons that keep the page's look.
  - `<loom-stage page>`, around an app's main view: plain HTML at rest (no canvas, no capture when the view changes); `transition()` draws only the visible part of the view, whatever its height, with the stages inside it, flies the `data-morph` elements visible in both views, takes clicks on the new view during the cut, and gives the page back where the new view was shown. Stages can hold stages, and a stage that is moved (with `moveBefore`, or away and back in one task) keeps running.
  - `overlay="zoom"`: an overlay that opens and closes at scale (from 94 %, fading), scaled by the compositor so that clicks land where they are seen. Primitives can now have a `view`, which moves the whole frame (picture, lights and input), and `ZOOM` is one.
  - `current="line"` for a page's own navigation: the links keep their look, and a line on the bottom edge of the current one slides to the next. It is drawn inside the item's box, so it never leaves the canvas.
  - `reticle="focus"`, on a stage or any element in it: the reticle follows keyboard focus there, not the pointer.
- Names in the page's language: the remove, dismiss, sort and splitter buttons and the hold hints follow the nearest `lang`. English and Italian are built in, and `defineStrings(lang, words)` adds a language or changes words. Labels the page sets still win.

### Fixed

- `skin` and `overlay` can be set as properties, as React 19 and Vue do: they reflect to the attributes (they had getters only, so React threw and Vue warned and dropped them).
- A click on a sortable header's arrow sorts the table (the arrow was over the header's sort button).
- With reduced motion, a held button no longer shakes while it charges, a finished hold sends no shock, and a refused tap no longer shakes.
- `data-mode` is cleared when a stage falls back to plain HTML.
- `useLoomDiscard` (React) and Vue's `discard` pass `{ exit }` on to the stage.
- A click is never lost while a stage starts. Until its compositor is compiled, the content stays the page's (shown and clickable). It moves into the canvas only when the first frame can follow at once, never under a press in progress, and until that frame a click on the canvas goes to the element under it. The boot sweep no longer swallows clicks below its line. On a software GPU this window had lasted seconds, with the stage blank and every click lost.
- A stage sized by its content (a flex item, an inline block) keeps its content's width. Its canvas's percentage width used to resolve from the canvas's own aspect ratio, which squeezed the content.
- On a transparent canvas (overlays, bare and page stages) a pixel is as opaque as the picture it shows: the page that leaves a transition used to take the alpha of the page that comes, and vanished where the new one is transparent.
- An overlay born in a closed dialog opens on a picture of its own size. It used to start its opening on the canvas of the closed dialog (no size), drawing a few stretched frames. Now the canvas takes the overlay's size when the dialog opens, and the opening waits for a frame at that size. An overlay with no width of its own is as wide as its content (a dialog shrinks to fit it), since the content, inside the canvas, no longer gives it one.
- The reticle stays inside its stage. Around a control at the stage's edge (a link of a bar as tall as the stage) its brackets were cut by the canvas; they are now pulled in. Controls away from the edges are unchanged.
- A remove button with content of its own (the page's icon) no longer gets the drawn cross on top of it.
- A number field with `step="any"` steps. The browser's `stepUp()` throws on a field without an allowed step, so its arrow keys, wheel and step buttons did nothing. Such a field now steps by amounts in its own units: `data-step` on a button is the amount, `data-step-by` on the field is the arrow-key and wheel amount (1 by default), and the value lands on that amount's grid, within `min` and `max`, without floating-point noise. Fields with a numeric `step` step as before.
- A stage that changes height no longer flickers. Closing a `<details>` that made the stage shorter showed, for a few frames, the old picture squashed into the new height (and, on the polyfill, the text twice): the canvas now takes its new size before the frame is drawn, a picture of the old size keeps its scale until one of the new size arrives, and the disclosure waits for that picture.
