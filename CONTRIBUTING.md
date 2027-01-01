# Contributing to DomLoom

Thanks for helping. Bug reports, ideas and pull requests are welcome.

## Before you start

- For a bug, open an issue with the browser and its version, the render path (`data-renderer` and `data-mode` on the stage: `webgpu` or `dom`, and `native`, `native-bridged` or `polyfill`), the smallest markup that shows it, and what you expected.
- For a new effect or component, open an issue first. DomLoom keeps a few rules (below); talking first saves you work.

## Set up

Node 22.12 or later, and Google Chrome for the browser suites (or set `CHROME_PATH`).

```sh
npm install
npm run dev              # the demo at http://127.0.0.1:5173
```

## Checks

Run these before opening a pull request:

```sh
npm test                 # unit tests: the mapper twins, the shader, the stage's scheduling
npm run test:types       # the public TypeScript types
npm run test:browser     # Chrome with WebGPU, native and polyfill paths
npm run test:app         # an app's page: languages, plain buttons, rows, toasts, bare stages, bleed, rounded panels
npm run test:startup     # no click lost while stages start (hardware and software GPU)
npm run test:lost        # a GPU that is missing, late, or lost half way
npm run test:dialog      # overlays in dialogs: first opening, overlay="zoom"
npm run test:select      # select and combobox lists over the page; menus that shut with motion
npm run test:drum        # the digits of a stepped number, in Chrome, Safari and Firefox
npm run test:typed       # the light on a typed letter, in Chrome, Safari and Firefox
npm run test:light       # light that crosses the page, and a vessel that changes measure, in Chrome, Safari and Firefox
npm run test:csp         # the Content-Security-Policy of the README, in Chrome, Safari and Firefox
npm run test:page        # a page stage around an app's views
npm run test:opening     # presses on controls entering in a combobox or details opening
npm run test:effects     # the effect suites, each in its own process
npm run test:guide       # every example of the guide
npm run test:browsers    # panels that change size and every control of the guide, in Chrome, Safari and Firefox
npm run test:visual      # every demo stage at rest, pixel by pixel against HEAD
```

`npm run test:visual` reports how many pixels changed per stage. A change that is meant to look different shows up there too: say so in the pull request.

The browser suites need Chrome on a machine with a GPU: they compare GPU pixels with the input mapper and time frames. GitHub's CI runs `npm test`, `npm run test:types`, the build, `npm run test:select -- --touch-only` in the DOM fallback and `npm run test:startup` on a software WebGPU (SwiftShader). The other browser suites cannot keep up there, so run them locally and say in the pull request which ones passed.

For touch and editing changes, include a real user-action regression test with focus, value, event count and dismissal assertions where relevant. A programmed value change cannot prove that a tap or keyboard interaction works. Record the browser, viewport, renderer and installed package versions. Use the [mobile forms checklist](README.md#mobile-forms-and-the-on-screen-keyboard) for keyboard and scroll issues, and distinguish emulated touch or viewport tests from physical-device observations.

## The rules of the codebase

- **The DOM holds still, the GPU moves.** Hover, press, drag and focus change shader uniforms, never CSS. The DOM changes only when a control's state does.
- **Every effect is impossible in CSS.** If CSS can do it, it does not belong in the compositor.
- **WebGPU only.** What the library draws, it draws with WebGPU: no WebGL and no 2D canvas, not as a fallback either. Without WebGPU the page is plain HTML and a change just happens.
- **Every primitive that moves pixels has a JavaScript twin** next to its WGSL, so the input mapper sends a click to what is drawn under the pointer. Tests compare the twin with real GPU pixels.
- **Zero frames at rest.** A stage renders only while something moves.
- **Plain HTML first.** A feature works on standard elements and attributes, keeps the element's accessibility, and has a plain-CSS fallback without WebGPU.
- **One commit, one change**, with a message that says what changed and why.

## Licence

By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE).
