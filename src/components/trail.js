import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { rgbOf } from '../core/color.js';
import { presentDevice } from '../core/runtime.js';
import { placeOf } from '../engines/place.js';
import { skyOf } from '../engines/sky.js';
import { TrailPass, warmTrail } from '../engines/trail-pass.js';

/** Over the page, so as many frames a second as the page allows, whatever a stage asks for itself. */
const fpsOf = (doc) => Math.max(parseInt(doc.documentElement.getAttribute('fps') ?? '', 10) || 0, 0);
/** The corners of an element, [px, part of its shorter side]: the light runs around it as it is. A ring is round. */
function cornersOf(el) {
  if (el.matches('[vessel][ring]')) return [0, 0.5];
  const [, size, unit] = getComputedStyle(el).borderTopLeftRadius.match(/^([\d.]+)(px|%)/) ?? [];
  return unit === '%' ? [0, size / 100] : [Number(size) || 0, 0];
}
const between = (value, or, min, max) => (Number.isFinite(value) ? Math.min(Math.max(value, min), max) : or);

/** The program of the trail and its canvas are ready before the first one: as soon as a stage has the GPU. */
class Trails {
  constructor(stage) {
    this.stage = stage;
  }
  step() {
    return false;
  }
  emit() {
    const device = presentDevice();
    if (!device || device === this.device) return;
    this.device = device;
    warmTrail(device, navigator.gpu.getPreferredCanvasFormat());
    skyOf(document).prepare();
  }
}
defineComponent('trails', Trails, 79);

/**
 * A streak of light from one element to another: of any stage, of a dialog that shuts, or of the
 * plain page. Resolves true when it lands.
 */
export function trail(from, to, { color, duration, delay, power, burst, signal } = {}) {
  const device = presentDevice();
  const stages = [from, to].map((el) => el?.closest('loom-stage'));
  const place = device && from !== to && to?.isConnected && from ? placeOf(from) : null;
  if (!place || signal?.aborted || document.hidden || stages.some((stage) => stage?.hasAttribute('static'))
    || matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) return Promise.resolve(false);
  const format = navigator.gpu.getPreferredCanvasFormat();
  const sky = skyOf(document);
  const [stage, goal] = stages;
  return new Promise((resolve) => {
    let pass;
    try {
      pass = new TrailPass(device, format, {
        color: rgbOf(color, from), flown: between(duration, 700, 200, 3000), power: between(power, 1, 0.4, 2.5), burst: between(burst, 0.3, 0, 1),
        corners: [cornersOf(from), cornersOf(to)],
      });
    } catch (error) {
      console.warn('DomLoom could not draw a trail', error);
      return resolve(false);
    }
    const land = () => {
      goal?._holdArrival?.(to, false);
      resolve(true);
    };
    const cancel = () => sky.end(flight, false);
    const flight = {
      pass, device, format, ends: [from, to], a: place,
      ms: pass.ms, lands: pass.lands, margin: pass.margin, land, start: null,
      delay: between(delay, 0, 0, Infinity),
      fps: fpsOf(document),
      to: () => document.hidden ? null : placeOf(to),
      done(completed) {
        goal?._holdArrival?.(to, false);
        resolve(completed); // says nothing more once it has landed
        signal?.removeEventListener('abort', cancel);
        document.removeEventListener('visibilitychange', cancel);
      },
    };
    // A row that is assembling waits for it.
    goal?._holdArrival?.(to, true);
    signal?.addEventListener('abort', cancel, { once: true });
    document.addEventListener('visibilitychange', cancel);
    sky.add(flight);
  });
}
