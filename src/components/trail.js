import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { rgbOf } from '../core/color.js';
import { presentDevice } from '../core/runtime.js';
import { placeOf } from '../engines/place.js';
import { skyOf } from '../engines/sky.js';
import { TrailPass, warmTrail } from '../engines/trail-pass.js';

const AFTER = 420; // ms after the landing, for the tail to come in and the target's rim to go dark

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
export function trail(from, to, { color, duration, delay, signal } = {}) {
  const device = presentDevice();
  const stages = [from, to].map((el) => el?.closest('loom-stage'));
  const place = device && from !== to && to?.isConnected && from ? placeOf(from) : null;
  if (!place || signal?.aborted || document.hidden || stages.some((stage) => stage?.hasAttribute('static'))
    || matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) return Promise.resolve(false);
  const flown = Number.isFinite(duration) ? Math.min(3000, Math.max(200, duration)) : 700;
  const ms = flown + AFTER;
  const lands = flown / ms;
  const format = navigator.gpu.getPreferredCanvasFormat();
  const sky = skyOf(document);
  const [stage, goal] = stages;
  return new Promise((resolve) => {
    let pass;
    try {
      pass = new TrailPass(device, format, { color: rgbOf(color, from), ms, lands });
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
      pass, device, format, ends: [from, to], a: place, ms, lands, land, start: null,
      delay: Number.isFinite(delay) ? Math.max(0, delay) : 0,
      fps: stage?.fps || goal?.fps || 0,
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
