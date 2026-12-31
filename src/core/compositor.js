import { straighten } from './pixels.js';
import { overlays } from './overlays.js';
import { mapOpening, mapThrough } from './mapper.js';
import { mapperTables, primitives } from './primitives.js';
import { listReach, REACH_FLOATS } from './reach.js';
import { FIELD_COLS, FIELD_ROWS, INITIAL_ITEM_CAPACITY, ITEM_FLOATS, U, UNIFORM_FLOATS } from './scene.js';
import { BLIT_WGSL, buildShader } from './shader.js';
// The core's own primitives: transitions, ghosts, rolls, slides, arrivals.
import '../primitives/ghost.js';
import '../primitives/materialize.js';
import '../primitives/morph.js';
import '../primitives/roll.js';
import '../primitives/shift.js';

// WebGPU objects belong to their device. Keep just the latest shader revision
// for each attachment format; mounted stages may finish drawing an older one.
const devices = new WeakMap();
const ITEM_BYTES = ITEM_FLOATS * Float32Array.BYTES_PER_ELEMENT;

function resourcesFor(device) {
  let resources = devices.get(device);
  if (resources) return resources;
  const FRAGMENT = globalThis.GPUShaderStage?.FRAGMENT ?? 2;
  // An explicit layout: with 'auto' a binding the shader does not use (the field,
  // until a primitive reads it) would be dropped, and the bind group would fail.
  const bindLayout = device.createBindGroupLayout({
    label: 'domloom',
    entries: [
      { binding: 0, visibility: FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 3, visibility: FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 5, visibility: FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 6, visibility: FRAGMENT, buffer: { type: 'read-only-storage' } },
    ],
  });
  const pipelineLayout = device.createPipelineLayout({ label: 'domloom', bindGroupLayouts: [bindLayout] });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  resources = { bindLayout, pipelineLayout, sampler, formats: new Map(), blit: null };
  devices.set(device, resources);
  return resources;
}

function scenePipeline(device, resources, format) {
  const version = primitives.version;
  const previous = resources.formats.get(format);
  if (previous?.version === version) return previous;
  const module = device.createShaderModule({ label: 'domloom', code: buildShader(primitives.all()) });
  const entry = { version, tables: mapperTables(), ready: null };
  entry.ready = device.createRenderPipelineAsync({
    label: 'domloom',
    layout: resources.pipelineLayout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  }).catch((error) => {
    if (resources.formats.get(format) === entry) resources.formats.delete(format);
    throw error;
  });
  resources.formats.set(format, entry);
  return entry;
}

function ghostPipeline(device, resources) {
  if (!resources.blit) {
    const module = device.createShaderModule({ label: 'domloom-ghost', code: BLIT_WGSL });
    resources.blit = device.createRenderPipelineAsync({
      label: 'domloom-ghost',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    }).catch((error) => {
      resources.blit = null;
      throw error;
    });
  }
  return resources.blit;
}

/**
 * Compiles the compositor's pipelines on a device ahead of a stage (the plugin then finds
 * them ready). A stage calls it before its content moves into the canvas: from then until
 * the first frame the content is neither shown nor hit, and a compile takes seconds on a
 * software GPU.
 * @param {GPUDevice} device
 * @param {GPUTextureFormat} format  the canvas format
 */
export function warmCompositor(device, format) {
  const resources = resourcesFor(device);
  return Promise.all([
    scenePipeline(device, resources, format).ready,
    scenePipeline(device, resources, 'rgba8unorm').ready,
    ghostPipeline(device, resources),
  ]);
}

/** Frames of one stage the GPU may have in work before its next one waits. */
const FRAMES_AHEAD = 2;

/**
 * Keeps the frames of a stage to what the GPU can finish. Nothing else does: on a 120 Hz screen a
 * heavy frame is submitted faster than it is drawn, the queue grows, and what shows is late by
 * more and more (a quarter of a second on an iPad). Each stage counts its own: with one count for
 * the device, two stages in motion took turns, and each drew every other frame.
 * `wake` is called when a stage that found the GPU busy may draw again.
 */
export function createPace(device, wake) {
  let ahead = 0;
  let waiting = false;
  const done = () => {
    ahead--;
    if (!waiting) return;
    waiting = false;
    wake();
  };
  return {
    /** A frame is being encoded; the host submits it in this task. */
    frame() {
      if (!device.queue.onSubmittedWorkDone) return;
      ahead++;
      queueMicrotask(() => device.queue.onSubmittedWorkDone().then(done, done));
    },
    /** Whether the next frame may be drawn now. If not, `wake` comes when it may. */
    free() {
      waiting = ahead >= FRAMES_AHEAD;
      return !waiting;
    },
    stop() { waiting = false; },
  };
}

/**
 * One effect plugin per stage: the whole stage is drawn in one pass. The stage owns
 * the scene (what moves and lights up); the plugin uploads it, draws it, and hands the
 * host a mapper frozen on the numbers of each presented frame.
 */
export function createCompositor(runtime, stage) {
  const { definePlugin, NO_TARGET } = runtime;
  const ownSize = !String(runtime.mode).startsWith('native');
  return definePlugin({
    type: 'domloom-compositor',
    apiVersion: 2,
    version: 1,
    outputCapabilities: { directCanvasRenderAttachment: true },
    async create(context) {
      const { device, format } = context;
      const GPUUsage = globalThis.GPUBufferUsage;
      const TexUsage = globalThis.GPUTextureUsage;
      const resources = resourcesFor(device);
      const { bindLayout, sampler } = resources;
      let shader = scenePipeline(device, resources, format);
      let [pipeline, blit] = await Promise.all([shader.ready, ghostPipeline(device, resources)]);
      const uniformBuffer = device.createBuffer({ size: UNIFORM_FLOATS * 4, usage: GPUUsage.UNIFORM | GPUUsage.COPY_DST });
      function createItemBuffer(count) {
        return device.createBuffer({ size: count * ITEM_BYTES, usage: GPUUsage.STORAGE | GPUUsage.COPY_DST });
      }
      let itemBuffer = createItemBuffer(INITIAL_ITEM_CAPACITY);
      // As large as the items: see listReach.
      let reach;
      let reachBuffer;
      function createReach() {
        reach = new Float32Array(itemBuffer.size / Float32Array.BYTES_PER_ELEMENT);
        reachBuffer = device.createBuffer({ label: 'domloom-reach', size: itemBuffer.size, usage: GPUUsage.STORAGE | GPUUsage.COPY_DST });
      }
      createReach();
      const outgrown = []; // buffers that a frame not yet submitted reads
      const fieldBuffer = device.createBuffer({ size: FIELD_COLS * FIELD_ROWS * 2 * 4, usage: GPUUsage.STORAGE | GPUUsage.COPY_DST });
      const blank = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: TexUsage.TEXTURE_BINDING | TexUsage.RENDER_ATTACHMENT });
      const blankView = blank.createView();
      const uniforms = new Float32Array(UNIFORM_FLOATS);

      let ghost = null; // { texture, view, cssW, cssH }
      let strip = null; // the texture a strip of the old picture passes through (see captureGhost)
      const ghostRequests = new Set();
      const versionWaiters = new Set();
      const frameWaiters = new Set();
      const stillRequests = new Set();
      let destroyed = false;
      const pace = createPace(device, () => context.requestRender());
      let lastNow = NaN;
      let sourceVersion = -1;
      let sourceHeight = NaN; // css height of the live picture
      let presented = null;
      let fieldCopy = null; // the field as last uploaded: frozen with each presented frame that uses it
      let groups = new WeakMap();
      const blitGroups = new WeakMap();
      let attemptedVersion = shader.version;
      // The scene shader built for the ghost's format: the ghost can then be the picture as
      // presented (with what the primitives draw over the page), not the bare page.
      let ghostScene = null;
      const buildGhostScene = () => {
        const entry = scenePipeline(device, resources, 'rgba8unorm');
        entry.ready.then((compiled) => {
          if (!destroyed && entry.version === primitives.version) ghostScene = { compiled, version: entry.version };
        }, () => {});
      };
      buildGhostScene();
      const rebuild = () => {
        if (attemptedVersion === primitives.version) return;
        buildGhostScene();
        const next = scenePipeline(device, resources, format);
        attemptedVersion = next.version;
        next.ready.then((compiled) => {
          if (destroyed || attemptedVersion !== next.version) return;
          pipeline = compiled;
          shader = next;
          context.requestRender();
        }, (error) => {
          if (!destroyed) console.error('DomLoom: the compositor could not be rebuilt', error);
        });
      };

      function bindGroupFor(sourceView) {
        let group = groups.get(sourceView);
        if (!group) {
          group = device.createBindGroup({
            layout: bindLayout,
            entries: [
              { binding: 0, resource: { buffer: uniformBuffer } },
              { binding: 1, resource: sampler },
              { binding: 2, resource: sourceView },
              { binding: 3, resource: { buffer: itemBuffer } },
              { binding: 4, resource: ghost?.view ?? blankView },
              { binding: 5, resource: { buffer: fieldBuffer } },
              { binding: 6, resource: { buffer: reachBuffer } },
            ],
          });
          groups.set(sourceView, group);
        }
        return group;
      }

      let pictureGroups = new WeakMap(); // by the live picture's view, then by the old one's
      function pictureGroupFor(sourceView, oldView) {
        let byOld = pictureGroups.get(sourceView);
        if (!byOld) pictureGroups.set(sourceView, byOld = new WeakMap());
        let group = byOld.get(oldView);
        if (!group) {
          group = device.createBindGroup({
            layout: bindLayout,
            entries: [
              { binding: 0, resource: { buffer: uniformBuffer } },
              { binding: 1, resource: sampler },
              { binding: 2, resource: sourceView },
              { binding: 3, resource: { buffer: itemBuffer } },
              { binding: 4, resource: oldView },
              { binding: 5, resource: { buffer: fieldBuffer } },
              { binding: 6, resource: { buffer: reachBuffer } },
            ],
          });
          byOld.set(oldView, group);
        }
        return group;
      }

      /**
       * The frame being drawn, once more in a texture of its own, for those who asked for it.
       * Not read from the stage's canvas: in Safari a WebGPU canvas that is drawn and read in one
       * task shows the next of its buffers instead, with an older picture or nothing, until it is
       * drawn again (filmed on iPadOS 27.2). Nor from any canvas: Safari holds the page until the
       * GPU has finished (13 to 38 ms on an iPad Pro M1).
       */
      function drawStill(frame, clearValue) {
        const { width, height } = frame;
        const texture = device.createTexture({
          label: 'domloom-still',
          size: [width, height],
          format,
          usage: TexUsage.RENDER_ATTACHMENT | TexUsage.COPY_SRC | TexUsage.TEXTURE_BINDING,
        });
        // An encoder of its own: the page may change before the host submits the frame's.
        const encoder = device.createCommandEncoder({ label: 'domloom-still' });
        drawScene(encoder, texture.createView(), clearValue, frame);
        const waiters = [...stillRequests];
        const taken = waiters.map((waiter) => waiter.take(encoder, texture));
        device.queue.submit([encoder.finish()]);
        waiters.forEach((waiter, i) => waiter.finish(taken[i]));
        texture.destroy();
      }

      /** Copies the frame's pixels, scaled to a size, into a buffer. Returns what reads it once the GPU has drawn. */
      function readBack(encoder, texture, width, height) {
        const small = device.createTexture({
          label: 'domloom-pixels',
          size: [width, height],
          format: 'rgba8unorm',
          usage: TexUsage.RENDER_ATTACHMENT | TexUsage.COPY_SRC,
        });
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: small.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
        });
        pass.setPipeline(blit);
        pass.setBindGroup(0, device.createBindGroup({
          layout: blit.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: texture.createView() }],
        }));
        pass.draw(3);
        pass.end();
        const row = Math.ceil(width * 4 / 256) * 256; // WebGPU's rule for a row of a buffer
        const buffer = device.createBuffer({ label: 'domloom-pixels', size: row * height, usage: GPUUsage.COPY_DST | GPUUsage.MAP_READ });
        encoder.copyTextureToBuffer({ texture: small }, { buffer, bytesPerRow: row }, [width, height]);
        return async () => {
          small.destroy();
          try {
            await buffer.mapAsync(globalThis.GPUMapMode.READ);
            const mapped = new Uint8Array(buffer.getMappedRange());
            const data = new Uint8ClampedArray(width * height * 4);
            for (let y = 0; y < height; y++) data.set(mapped.subarray(y * row, y * row + width * 4), y * width * 4);
            return straighten(data, (context.alphaMode ?? 'opaque') === 'opaque');
          } catch {
            return null; // the device is lost
          } finally {
            buffer.destroy();
          }
        };
      }

      function drawScene(encoder, view, clearValue, frame) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue }] });
        if (frame.sourceReady) {
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bindGroupFor(frame.sourceView));
          pass.draw(3);
          overlays.get(stage)?.draw(pass);
        }
        pass.end();
      }

      /**
       * Keeps the old picture. When the last presented frame was opaque, it is the stage's picture
       * drawn once more: what leaves keeps the gauges, rings and marks the primitives drew over it.
       * Otherwise it is the bare page.
       * `goesOn`: a motion on the screen is cut short by one that goes on from it. The old picture
       * is then that very frame, which has the one before it in it too (`old`): it is drawn again
       * from there, into another texture.
       * `drum`: a number that turns (core/drum.js) takes the bare page, and under it, while its
       * wheels are still in motion, the strip of the picture before that has its field.
       */
      function captureGhost(frame, goesOn, drum) {
        const u = presented?.uniforms;
        const asShown = !drum && ghostScene && ghostScene.version === shader.version && u && u[U.alpha] < 0.5;
        const old = goesOn && asShown && presented.held ? ghost : null;
        if (old) ghost = null;
        const width = asShown ? u[U.viewport] : frame.sourceTexture.width;
        const bottom = asShown ? u[U.viewport + 1] : frame.sourceTexture.height;
        const scale = bottom / heightOf(frame);
        const top = drum ? Math.max(Math.floor(drum.field[0] * scale), 0) : 0;
        let rows = drum ? Math.max(Math.min(Math.ceil(drum.field[1] * scale) + 2, bottom - top), 0) : 0;
        if (bottom + rows > device.limits.maxTextureDimension2D) rows = 0;
        const height = bottom + rows;
        const same = ghost?.texture.width === width && ghost.texture.height === height;
        if (same && drum?.waits(sourceVersion)) return;
        const kept = Boolean(same && rows && drum.turning);
        if (kept) {
          if (strip?.width !== width || strip.height !== rows) {
            strip?.destroy();
            strip = device.createTexture({ label: 'domloom-strip', size: [width, rows], format: 'rgba8unorm', usage: TexUsage.COPY_SRC | TexUsage.COPY_DST });
          }
          frame.encoder.copyTextureToTexture({ texture: ghost.texture, origin: [0, top] }, { texture: strip }, [width, rows]);
        }
        if (!same) {
          ghost?.texture.destroy();
          const texture = device.createTexture({
            label: 'domloom-ghost',
            size: [width, height],
            format: 'rgba8unorm',
            usage: TexUsage.TEXTURE_BINDING | TexUsage.RENDER_ATTACHMENT | TexUsage.COPY_SRC | TexUsage.COPY_DST,
          });
          ghost = { texture, view: texture.createView(), cssW: 0, cssH: 0 };
          groups = new WeakMap();
        }
        ghost.lit = Boolean(asShown);
        ghost.cutShort = Boolean(old);
        ghost.cssW = asShown ? u[U.viewport + 2] : frame.cssWidth;
        ghost.cssH = asShown ? u[U.viewport + 3] : height / scale;
        // How tall the panel is in it: less than the canvas while that follows its content.
        ghost.panelH = asShown && u[U.glide] > 0 ? u[U.glide] : asShown ? ghost.cssH : heightOf(frame);
        if (asShown) {
          // The buffers still hold the last presented frame, until this one is written to them
          // ahead of the host's encoder: that frame goes to the GPU now.
          const encoder = old ? device.createCommandEncoder({ label: 'domloom-ghost' }) : frame.encoder;
          const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: ghost.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: u[U.bg], g: u[U.bg + 1], b: u[U.bg + 2], a: 1 } }],
          });
          pass.setPipeline(ghostScene.compiled);
          pass.setBindGroup(0, pictureGroupFor(frame.sourceView, old?.view ?? blankView));
          pass.draw(3);
          pass.end();
          if (old) {
            device.queue.submit([encoder.finish()]);
            old.texture.destroy();
          }
          return;
        }
        let group = blitGroups.get(frame.sourceView);
        if (!group) {
          group = device.createBindGroup({
            layout: blit.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: frame.sourceView }],
          });
          blitGroups.set(frame.sourceView, group);
        }
        const pass = frame.encoder.beginRenderPass({
          colorAttachments: [{ view: ghost.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
        });
        pass.setPipeline(blit);
        pass.setBindGroup(0, group);
        pass.setViewport(0, 0, width, bottom, 0, 1);
        pass.draw(3);
        pass.end();
        if (kept) frame.encoder.copyTextureToTexture({ texture: strip }, { texture: ghost.texture, origin: [0, bottom] }, [width, rows]);
        // How far under its place in the picture the strip is, px.
        drum?.taken(kept ? (bottom - top) / scale : 0);
      }

      // The polyfill's picture has its own size, as wide as the canvas (the browser's own
      // HTML-in-Canvas draws into the canvas's grid: its picture always spans the canvas, and is
      // stretched to it while the stage keeps the canvas taller than its content, see _tall).
      function heightOf(frame) {
        if (!ownSize) return stage._tall || frame.cssHeight;
        const texture = frame.sourceTexture;
        return texture?.width > 0 ? texture.height * frame.cssWidth / texture.width : frame.cssHeight;
      }
      // A canvas that changes size gets a new version of the old picture (the polyfill): a
      // wait for the page after a change of height ends with a picture of that height.
      function fits(height) {
        return height == null || !ownSize || Math.abs(sourceHeight - height) <= 2;
      }

      // An offscreen host may never draw the requested picture. Clear timers
      // and abort handlers on every exit, including teardown and supersession.
      function waitForFrame(queue, version, timeoutMs, signal, height, take, drum) {
        if (destroyed || signal?.aborted) return Promise.resolve(false);
        return new Promise((resolve) => {
          const waiter = {
            version,
            height,
            take,
            drum,
            finish(value) {
              clearTimeout(timer);
              signal?.removeEventListener('abort', abort);
              queue.delete(waiter);
              resolve(value);
            },
          };
          const abort = () => waiter.finish(false);
          const timer = setTimeout(abort, timeoutMs);
          signal?.addEventListener('abort', abort, { once: true });
          queue.add(waiter);
          context.requestRender();
        });
      }

      const compositor = {
        /**
         * Keeps the picture of now. `goesOn`: as it is in the middle of a motion (see cutShort).
         * `drum`: for a number that turns, which is told in the same frame.
         */
        captureGhost(signal, goesOn = false, drum = null) {
          return waitForFrame(ghostRequests, null, 250, signal, undefined, goesOn, drum);
        },
        /** Whether the old picture is a frame of a motion, just as it was on the screen. */
        get cutShort() {
          return Boolean(ghost?.cutShort);
        },
        get sourceVersion() {
          return sourceVersion;
        },
        /** The height of the live picture, in css px; 0 where the content is drawn as it is (Chrome's own). */
        get height() {
          return ownSize && sourceHeight || 0;
        },
        /** Whether the live picture is newer than a version, and of this height. */
        shows: (version, height) => sourceVersion > version && fits(height),
        /** Whether a frame with the picture of the page has been drawn. */
        get drawn() {
          return presented !== null;
        },
        waitForSource(version, timeoutMs = 400, signal, height) {
          if (sourceVersion > version && fits(height) && !destroyed && !signal?.aborted) return Promise.resolve(true);
          return waitForFrame(versionWaiters, version, timeoutMs, signal, height);
        },
        /**
         * Draws a frame, and resolves right after it with what reads its pixels at a size (RGBA, for
         * an ImageData); null without them. The page goes on while the GPU draws and hands them over.
         */
        async pixels(width, height, timeoutMs = 250) {
          return (await waitForFrame(stillRequests, null, timeoutMs, undefined, undefined,
            (encoder, texture) => readBack(encoder, texture, width, height))) || null;
        },
        /** The vertical scale the host gives the content, to fit a picture of another height to the canvas. */
        get fill() {
          return presented?.fill ?? 1;
        },
        /** Draws a frame, and resolves right after it. */
        shown(timeoutMs = 250) {
          return waitForFrame(frameWaiters, null, timeoutMs);
        },
        /**
         * Forgets everything of the content drawn so far (a page stage that keeps its host between
         * two transitions): the next picture is the first one, and the old one's texture is freed.
         */
        reset() {
          sourceVersion = -1;
          sourceHeight = NaN;
          presented = null;
          overlays.get(stage)?.reset(device);
          fieldCopy = null;
          lastNow = NaN;
          for (const queue of [ghostRequests, versionWaiters, frameWaiters, stillRequests]) for (const waiter of queue) waiter.finish(false);
          ghost?.texture.destroy();
          ghost = null;
          strip?.destroy();
          strip = null;
          groups = new WeakMap();
        },
        requestRender: () => context.requestRender(),
        viewport: () => context.viewport(),
      };
      stage._attachCompositor(compositor, context.canvas);

      return {
        spatial: true,
        get continuous() {
          // Asked after each frame. While the GPU is behind, the next one waits for it.
          return stage._needsFrames() && pace.free();
        },
        render(frame) {
          pace.frame();
          for (const buffer of outgrown.splice(0)) buffer.destroy();
          // Idle intervals precede the next motion. During a running motion use
          // elapsed time even at low refresh rates; springs limit their own substeps.
          const dt = Number.isNaN(lastNow) ? 0 : Math.max((frame.now - lastNow) / 1000, 0);

          if (frame.sourceReady && frame.sourceVersion !== sourceVersion) {
            sourceVersion = frame.sourceVersion;
            sourceHeight = heightOf(frame);
            for (const waiter of versionWaiters) {
              if (sourceVersion > waiter.version && fits(waiter.height)) waiter.finish(true);
            }
          }

          const captures = ghostRequests.size && frame.sourceReady ? [...ghostRequests] : null;
          if (captures) captureGhost(frame, captures.some((waiter) => waiter.take), captures.every((waiter) => waiter.drum) ? captures.at(-1).drum : null);

          const cutShort = Boolean(captures && ghost.cutShort);
          const scene = stage._step(frame.now, dt, cutShort);
          const prepare = ghost && frame.sourceReady && scene.uniforms[U.wipeActive]
            ? primitives.get(scene.uniforms[U.wipeStyle])?.cut?.prepare?.(scene) : null;
          // The items, the slots of the cut's compute pass, the parts of the items.
          const tail = scene.count + (prepare?.extra ?? 0);
          const required = tail + scene.tailCount;
          if (required * ITEM_BYTES > itemBuffer.size) {
            const { maxBufferSize, maxStorageBufferBindingSize } = device.limits;
            // The count uniform is an f32; every integer up to 2^24 is exactly representable.
            const maxItems = Math.min(2 ** 24, Math.floor(Math.min(maxBufferSize, maxStorageBufferBindingSize) / ITEM_BYTES));
            if (required > maxItems) {
              // The host routes a failed draw to the stage's ordinary HTML fallback.
              throw new RangeError(`DomLoom: scene requires ${required} primitives, but this device supports ${maxItems} per stage`);
            }
            const previous = [itemBuffer, reachBuffer];
            itemBuffer = createItemBuffer(Math.min(Math.max(required, scene.data.length / ITEM_FLOATS), maxItems));
            createReach();
            groups = new WeakMap();
            pictureGroups = new WeakMap();
            // Earlier frames have been submitted. WebGPU keeps their storage alive until completion.
            // The old picture taken in this frame has not, and reads both: they go with the next one.
            if (captures) outgrown.push(...previous);
            else for (const buffer of previous) buffer.destroy();
          }
          lastNow = stage._needsFrames() ? frame.now : NaN;
          uniforms.fill(0);
          uniforms[U.viewport] = frame.width;
          uniforms[U.viewport + 1] = frame.height;
          uniforms[U.viewport + 2] = frame.cssWidth;
          uniforms[U.viewport + 3] = frame.cssHeight;
          stage._sized(frame.cssWidth, frame.cssHeight);
          uniforms[U.count] = scene.count;
          uniforms[U.time] = frame.now / 1000;
          uniforms[U.dpr] = frame.dpr;
          uniforms[U.tail] = tail;
          uniforms.set(scene.uniforms.subarray(8), 8);
          uniforms[U.source] = frame.cssWidth;
          uniforms[U.source + 1] = heightOf(frame);
          uniforms[U.source + 2] = stage._pictureTop(frame.cssHeight, uniforms[U.source + 1]);
          if (uniforms[U.glide] > 0) {
            uniforms[U.glide + 2] = heightOf(frame);
            uniforms[U.glide + 3] = ghost?.panelH ?? 0;
          }
          // The mask is two 32-bit words: a float holds 24 bits exactly, so it goes 16 bits at a time.
          uniforms[U.present] = scene.mask & 0xffff;
          uniforms[U.present + 1] = scene.mask >>> 16;
          uniforms[U.present + 2] = scene.maskHi & 0xffff;
          uniforms[U.present + 3] = scene.maskHi >>> 16;
          const field = stage.field;
          if (field.active && (field.dirty || !fieldCopy)) {
            device.queue.writeBuffer(fieldBuffer, 0, field.data);
            fieldCopy = field.data.slice();
            field.dirty = false;
          }
          uniforms[U.field] = field.cols;
          uniforms[U.field + 1] = field.rows;
          uniforms[U.field + 2] = field.active ? 1 : 0;
          rebuild();
          if (ghost) {
            uniforms[U.ghostCss] = ghost.cssW;
            uniforms[U.ghostCss + 1] = ghost.cssH;
            uniforms[U.ghostCss + 2] = 1;
            uniforms[U.ghostCss + 3] = ghost.lit ? 1 : 0;
          }
          listReach(scene, shader.tables, uniforms, reach);
          const listed = uniforms[U.lights] + uniforms[U.offsets] + uniforms[U.flights];
          if (listed) device.queue.writeBuffer(reachBuffer, 0, reach, 0, listed * REACH_FLOATS);
          device.queue.writeBuffer(uniformBuffer, 0, uniforms);
          if (scene.count) device.queue.writeBuffer(itemBuffer, 0, scene.data, 0, scene.count * ITEM_FLOATS);
          if (scene.tailCount) device.queue.writeBuffer(itemBuffer, tail * ITEM_BYTES, scene.tail, 0, scene.tailCount * ITEM_FLOATS);

          prepare?.encode(device, frame.encoder, uniformBuffer, sampler, frame.sourceView, itemBuffer, ghost.view);
          // The polyfill's host has just stretched the live content to the canvas, as if this picture
          // filled it. The picture keeps its scale (U.source), and so does what the page reads, scrolls
          // to and presses: of a stage that had grown from 50 to 1800 px, a button was 1600 px tall
          // until the next picture.
          const tall = heightOf(frame);
          const apart = ownSize && frame.sourceReady && Math.abs(frame.cssHeight - tall) > 2;
          if (apart) stage._unstretch();
          const drawn = {
            tables: shader.tables,
            uniforms: uniforms.slice(),
            items: scene.data.slice(0, scene.count * ITEM_FLOATS),
            count: scene.count,
            // The input mapper must see the field of the frame that was drawn.
            field: field.active ? fieldCopy : null,
          };
          presented = frame.sourceReady ? {
            uniforms: drawn.uniforms,
            // What a press on it means: a motion cut short stands as it was in the frame before.
            shows: cutShort && presented ? presented.shows : drawn,
            opening: scene.opening ?? null,
            // Whether the old picture is in it too.
            held: scene.held,
            // Chrome's own stretches the content of a canvas kept taller than it (see heightOf): a
            // point of the picture is that much lower in it.
            fill: !apart && frame.cssHeight > 0 && tall > 0 ? frame.cssHeight / tall : 1,
            // Where the picture ends in a canvas that has grown since (a transition, or a body that
            // shuts, has the old one too).
            bottom: scene.turning ? Infinity : uniforms[U.source + 1] + uniforms[U.source + 2],
          } : null;

          overlays.get(stage)?.present(device, format, sampler, frame.sourceReady ? frame.sourceView : null, uniforms);

          // A transparent canvas starts transparent; an opaque one starts as the panel.
          const clearValue = scene.uniforms[U.alpha] > 0.5 ? { r: 0, g: 0, b: 0, a: 0 }
            : { r: scene.uniforms[U.bg], g: scene.uniforms[U.bg + 1], b: scene.uniforms[U.bg + 2], a: 1 };
          drawScene(frame.encoder, frame.destinationView, clearValue, frame);
          if (stillRequests.size && frame.sourceReady) {
            // The ghost of this frame is in the host's encoder, not submitted yet: the next one.
            if (captures) context.requestRender();
            else drawStill(frame, clearValue);
          }
          // The host submits this encoder before any later upload, so the ghost holds
          // this picture even if the page changes right after these promises resolve.
          if (captures) for (const waiter of captures) waiter.finish(true);
          if (frame.sourceReady) for (const waiter of frameWaiters) waiter.finish(true);
        },
        captureInputMapper() {
          if (!presented) {
            // Nothing drawn yet: the page is where it was before the stage started, and a
            // press there reaches it.
            const unmoved = (point) => ({ x: point.x, y: point.y });
            unmoved.captureGestureSnapshot = () => unmoved;
            return unmoved;
          }
          const { shows: { uniforms: u, items, count, field, tables }, fill, bottom } = presented;
          // The mapper is made with the frame, the press comes later. Null in the frame: what opens at
          // the press has started since, and is not in the picture.
          const { opening: drawnOpening } = presented;
          const openingNow = () => drawnOpening ?? stage._started();
          const mapPoint = (point, opening, arriving) => {
            // Past the edge of the picture nothing is drawn: the page itself decides.
            if (point.x > u[U.viewport + 2] + 0.5 || point.y > Math.min(bottom, u[U.viewport + 3]) + 0.5) return { x: point.x, y: point.y };
            const opened = mapOpening(point.x, point.y, u, opening);
            const at = (opened === undefined ? mapThrough(point.x, point.y, u, items, count, field, tables) : opened)
              // A list's popover on its way open: what it does not show yet is there already.
              ?? (arriving ? point : null);
            return at ? { x: at.x, y: at.y * fill } : NO_TARGET;
          };
          const mapper = (point) => {
            const opening = openingNow();
            return mapPoint(point, opening, opening?.whole);
          };
          // For a whole gesture, as it is at its press: a list that closes meanwhile cannot change it.
          // The frame can also be from before the list opened again.
          mapper.captureGestureSnapshot = () => {
            const opening = openingNow();
            const arriving = opening?.whole || (stage.overlay && stage._started()?.whole);
            return (point) => mapPoint(point, opening, arriving);
          };
          return mapper;
        },
        resize() {
          context.requestRender();
        },
        destroy() {
          destroyed = true;
          pace.stop();
          overlays.get(stage)?.reset(device);
          stage._detachCompositor(compositor);
          for (const waiter of ghostRequests) waiter.finish(false);
          for (const waiter of versionWaiters) waiter.finish(false);
          for (const waiter of frameWaiters) waiter.finish(false);
          for (const waiter of stillRequests) waiter.finish(false);
          ghost?.texture.destroy();
          strip?.destroy();
          blank.destroy();
          uniformBuffer.destroy();
          itemBuffer.destroy();
          fieldBuffer.destroy();
          reachBuffer.destroy();
          for (const buffer of outgrown.splice(0)) buffer.destroy();
        },
      };
    },
  });
}
