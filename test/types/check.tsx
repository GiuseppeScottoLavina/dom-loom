// Compile-only check of the public types (npm run test:types).
import { useRef } from 'react';
import { defineSkin, extendSkin, PILL, ADD, type LoomStage as Stage } from 'dom-loom';
import 'dom-loom/tabs';
import 'dom-loom/magnetic';
import 'dom-loom/glass';
import 'dom-loom/portal';
import { transfer } from 'dom-loom/transport';
const fly = (a: Element, b: Element, signal: AbortSignal): Promise<boolean> => transfer(a, b, { signal, duration: 900, delay: 60 });
void fly;
import { trail } from 'dom-loom/trail';
import { glint, type GlintOptions } from 'dom-loom/glint';
import { GLINT } from 'dom-loom/primitives/glint';
import { splash, type SplashOptions } from 'dom-loom/splash';
import { SPLASH } from 'dom-loom/primitives/splash';
const pass: GlintOptions = { color: 'var(--accent)', direction: 'down', delay: 70, cover: 0.6 };
const paid = (a: Element, b: Element): Promise<boolean> => trail(a, b, { color: '#ffbf5b', duration: 700, delay: 0, power: 2, burst: 1 }).then(() => glint(b, pass));
// @ts-expect-error: not one of the ways
glint(document.body, { direction: 'sideways' });
const drop: SplashOptions = { at: [10, 20], strength: 1.4, color: '#ffbf5b' };
void [paid, GLINT, SPLASH, splash(document.body, drop), splash(document.body, { at: document.body })];
import 'dom-loom/organic';
import 'dom-loom/physics';
import 'dom-loom/material';
import { createHistory } from 'dom-loom/history';
void createHistory;
import { radial } from 'dom-loom/primitives/radial';
import { GLASS } from 'dom-loom/primitives/glass';
import { pull } from 'dom-loom/primitives/pull';
import { flare, scorch } from 'dom-loom/material';
const scorched: boolean = scorch(document.body, { at: 0.4, amount: 1.2, whole: 0.45 });
const landed: boolean = document.querySelector('loom-stage')!.reveal(document.body, { from: [10, 20], after: Promise.resolve(), color: '#ff8a3d' });
const lit: boolean = flare(document.body, { color: '#ff8a3d' });
void [radial, GLASS, pull, scorched, lit];
import { defineBehavior, defineStrings, getSkin, type LoomStage as CoreStage } from 'dom-loom/core';
import { PILL as Pill } from 'dom-loom/primitives/pill';
// @ts-expect-error: the core exports no primitive kinds (import them from dom-loom or dom-loom/primitives/*)
import { PILL as NotInCore } from 'dom-loom/core';
import { SHARDS } from 'dom-loom/primitives/shards';
import { LoomStage, useLoomEvent, useLoomDiscard, useLoomTransition } from 'dom-loom/react';
import { DomLoom, isCustomElement, useLoomStage } from 'dom-loom/vue';
import { ref } from 'vue';

const skin = defineSkin({ name: 'mine', tokens: { accent: ['--accent', '#fc0'] }, roles: { hot: 'accent' } });
extendSkin('mine', { press: (scene, state, { colors }) => scene.push(PILL, state.rect, [4, 0, 8, 0.3], colors.accent, ADD) });
void skin;

defineStrings('de', { dismiss: 'Schließen', remove: (label) => `${label} entfernen` });
// @ts-expect-error: not one of the words
defineStrings('de', { cancel: 'Abbrechen' });

const stage = document.querySelector('loom-stage');
stage?.transition(() => {}, { scope: document.body, direction: -1, cut: true }).then(() => stage.mapPoint({ x: 1, y: 2 }));
stage?.addEventListener('loom-sort', (e) => e.detail.direction === 'ascending');
if (stage) {
  stage.skin = 'mine';
  stage.overlay = 'right';
  stage.overlay = false;
  stage.fps = 30;
  const cap: number = stage.fps;
  void cap;
  const name: string | undefined = stage.skin?.name;
  void name;
  void stage.discard(document.body, undefined, { exit: 'shatter' });
  const rolled: Promise<boolean> = stage.roll(document.querySelector('input')!, () => {}, -1);
  void rolled;
  const reopened: boolean = stage.reopen();
  void reopened;
  void stage.transition(() => {}, { morph: () => document.querySelectorAll('li'), cut: false, stay: true });
}
void Pill;
void NotInCore;
void SHARDS;
void getSkin('holo');
defineBehavior('probe', class {
  constructor(private stage: CoreStage) {
    stage.listen('pointermove', (e: PointerEvent) => stage.pointOf(e));
  }
  step() { return false; }
  emit(scene: Parameters<CoreStage['draw']>[1]) {
    if (this.stage.visible(this.stage.source)) this.stage.draw('reticle', scene, { rect: this.stage.rectOf(this.stage.source) });
  }
});

export function App() {
  const r = useRef<Stage>(null);
  const transition = useLoomTransition(r);
  const discard = useLoomDiscard(r);
  useLoomEvent(r, 'loom-remove', (e) => discard(e.target as Element, () => {}, { exit: 'shatter' }));
  return (
    <LoomStage ref={r} sound skin="holo" onReady={(renderer) => renderer === 'webgpu'}>
      <table sortable=""><tbody /></table>
      <label dropzone=""><input type="file" /></label>
      <button transfer="cart" transfer-duration={800} magnetic=".5" hold="900ms" onClick={() => transition(() => {}, { morph: [], cut: false })}>Go</button>
    </LoomStage>
  );
}

export function Shell() {
  return (
    <>
      <LoomStage bare fill><nav aria-label="Main" reticle="focus" /></LoomStage>
      <LoomStage bare fill bleed="inline" boot="none"><nav aria-label="Sections" /></LoomStage>
      <LoomStage bare><ol toasts="viewport" /></LoomStage>
      <LoomStage page><main /></LoomStage>
      <LoomStage fps={30}><section glass="" water="0.5" water-idle="60" fluid="" /><div vessel="mix" aria-hidden="true" /><div vessel="trip" ring="" /></LoomStage>
      <LoomStage><div removable="row" /><button className="loom-plain" /></LoomStage>
    </>
  );
}

const s = ref<Stage | null>(null);
useLoomStage(s).transition(async () => {});
void DomLoom;
void isCustomElement('loom-stage');
