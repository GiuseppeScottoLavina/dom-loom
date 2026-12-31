import assert from 'node:assert/strict';
import test from 'node:test';
import { definePlugin, NO_TARGET } from '@giuseppe-scotto-lavina/html-in-canvas-polyfill/effects';
import { createCompositor, createPace } from '../src/core/compositor.js';
import { straighten } from '../src/core/pixels.js';
import { definePrimitive } from '../src/core/primitives.js';
import { sharedDevice } from '../src/core/runtime.js';
import { FIELD_COLS, FIELD_ROWS, ITEM_FLOATS, Scene, U, UNIFORM_FLOATS } from '../src/core/scene.js';
import { GHOST } from '../src/primitives/ghost.js';
import { SHIFT } from '../src/primitives/shift.js';

// The presenter supplies these WebGPU constants in the browser.
globalThis.GPUBufferUsage ??= { UNIFORM: 1, STORAGE: 2, COPY_DST: 4, MAP_READ: 8 };
globalThis.GPUMapMode ??= { READ: 1 };
globalThis.GPUTextureUsage ??= { TEXTURE_BINDING: 1, RENDER_ATTACHMENT: 2, COPY_SRC: 4, COPY_DST: 8 };

function gpu(limits = { maxBufferSize: 268435456, maxStorageBufferBindingSize: 134217728 }) {
  const log = { pipelines: [], layouts: [], groups: [], textures: [], writes: [], submits: [], copies: [] };
  const pass = () => ({ setPipeline() {}, setBindGroup() {}, draw() {}, end() {} });
  return {
    log,
    limits,
    createBindGroupLayout(desc) { log.layouts.push(desc); return desc; },
    createPipelineLayout(desc) { return desc; },
    createRenderPipelineAsync(desc) {
      log.pipelines.push([desc.label, desc.fragment.targets[0].format]);
      return Promise.resolve({ getBindGroupLayout: () => ({}) });
    },
    createBindGroup(desc) { log.groups.push(desc); return desc; },
    createShaderModule(desc) { return desc; },
    createSampler(desc) { return desc; },
    createTexture({ size: [width, height], label }) {
      const texture = { width, height, label, views: 0, destroyed: false, createView() { this.views++; return {}; }, destroy() { this.destroyed = true; } };
      log.textures.push(texture);
      return texture;
    },
    createCommandEncoder({ label } = {}) {
      return {
        label,
        beginRenderPass: pass,
        copyTextureToTexture(from, to, size) { log.copies.push({ from, to, size }); },
        // Each row says which one it is.
        copyTextureToBuffer(from, { buffer, bytesPerRow }, [, height]) {
          for (let y = 0; y < height; y++) buffer.bytes.fill(y, y * bytesPerRow, (y + 1) * bytesPerRow);
        },
        finish() { return { label }; },
      };
    },
    createBuffer(desc) {
      assert.ok(desc.size <= limits.maxBufferSize);
      return {
        ...desc,
        bytes: new Uint8Array(desc.label === 'domloom-pixels' ? desc.size : 0),
        async mapAsync() {},
        getMappedRange() { return this.bytes.buffer; },
        destroyed: false,
        destroy() { this.destroyed = true; },
      };
    },
    queue: {
      writeBuffer(buffer, offset, data, start = 0, size = data.length - start) {
        assert.ok(!buffer.destroyed && offset + size * data.BYTES_PER_ELEMENT <= buffer.size);
        buffer.lastWrite = data.slice(start, start + size);
        log.writes.push(buffer);
      },
      submit(commands) { log.submits.push(...commands); },
    },
  };
}

function stageFixture() {
  const scene = new Scene();
  scene.uniforms = new Float32Array(UNIFORM_FLOATS);
  return {
    scene,
    field: { cols: FIELD_COLS, rows: FIELD_ROWS, data: new Float32Array(FIELD_COLS * FIELD_ROWS * 2), active: false, dirty: true },
    _step() { return scene; },
    _needsFrames() { return false; },
    _sized() {},
    _pictureTop() { return 0; },
    _started() { return null; },
    unstretched: 0,
    _unstretch() { this.unstretched++; },
    _attachCompositor(compositor) { this.compositor = compositor; },
    _detachCompositor(compositor) { if (this.compositor === compositor) this.compositor = null; },
  };
}

async function mount(device, stage = stageFixture(), format = 'bgra8unorm') {
  const def = createCompositor({ definePlugin, NO_TARGET }, stage);
  const instance = await def.create({ device, format, requestRender() {} });
  const sourceView = {};
  const encoder = { beginRenderPass() { return { setPipeline() {}, setBindGroup() {}, draw() {}, end() {} }; } };
  function draw(sourceVersion = 1, sourceReady = true, now = performance.now(), frame = {}) {
    instance.render({
      now, width: 100, height: 100, cssWidth: 100, cssHeight: 100, dpr: 1,
      encoder, sourceReady, sourceVersion, sourceView, sourceTexture: { width: 100, height: 100 }, destinationView: {},
      ...frame,
    });
  }
  return { instance, draw, def, stage };
}

test('compatible stages share compilation, and a stable source reuses its bind group and blank view', async () => {
  const device = gpu();
  const stages = await Promise.all(Array.from({ length: 9 }, () => mount(device)));
  const rgba = await mount(device, stageFixture(), 'rgba8unorm');
  assert.deepEqual(device.log.pipelines, [['domloom', 'bgra8unorm'], ['domloom-ghost', 'rgba8unorm'], ['domloom', 'rgba8unorm']]);
  assert.equal(device.log.layouts.length, 1);
  assert.equal(stages[0].def.outputCapabilities.directCanvasRenderAttachment, true);
  for (let i = 0; i < 60; i++) stages[0].draw();
  assert.equal(device.log.groups.length, 1);
  assert.equal(device.log.textures.filter((tex) => tex.width === 1).length, 10);
  assert.ok(device.log.textures.every((tex) => tex.views === 1));

  const other = gpu();
  const recovered = await mount(other);
  // The scene for the canvas, the ghost blit, and the scene again for the ghost's format.
  assert.deepEqual(other.log.pipelines, [['domloom', 'bgra8unorm'], ['domloom-ghost', 'rgba8unorm'], ['domloom', 'rgba8unorm']]);
  for (const stage of [...stages, rgba, recovered]) stage.instance.destroy();
});

test('the item buffer grows across frames and gesture mapping stays tied to each presented frame', async () => {
  const device = gpu();
  const { draw, instance, stage } = await mount(device);
  const scene = stage.scene;
  const point = { x: 10, y: 10 };
  const binding = (index) => device.log.groups.at(-1).entries.find((entry) => entry.binding === index).resource.buffer;
  scene.push(SHIFT, [0, 0, 50, 50], [2, 0]);
  draw();
  const initialBuffer = binding(3);
  const first = instance.captureInputMapper().captureGestureSnapshot();
  const initialData = scene.data;
  while (scene.count < 128) scene.push(GHOST, [60, 60, 1, 1]);
  scene.push(SHIFT, [0, 0, 50, 50], [5, 0]);
  assert.notEqual(scene.data, initialData);
  assert.equal(scene.count, 129);
  assert.equal(scene.mask, (1 << GHOST) | (1 << SHIFT));
  draw();
  const grownBuffer = binding(3);
  const second = instance.captureInputMapper().captureGestureSnapshot();
  assert.equal(second(point).x, 17);
  assert.equal(first(point).x, 12);
  assert.notEqual(grownBuffer, initialBuffer);
  assert.equal(initialBuffer.destroyed, true);
  assert.ok(grownBuffer.size >= 129 * ITEM_FLOATS * 4);
  assert.equal(binding(0).lastWrite[U.count], 129);
  assert.deepEqual(grownBuffer.lastWrite, scene.data.subarray(0, 129 * ITEM_FLOATS));

  const grownData = scene.data;
  scene.reset();
  scene.push(SHIFT, [0, 0, 50, 50], [1, 0]);
  draw();
  assert.equal(scene.data, grownData);
  assert.equal(device.log.groups.length, 2);
  assert.equal(binding(3), grownBuffer);
  assert.equal(grownBuffer.lastWrite.length, ITEM_FLOATS);
  assert.equal(instance.captureInputMapper()(point).x, 11);
  assert.equal(second(point).x, 17);
  assert.equal(grownBuffer.destroyed, false);
  instance.destroy();
  assert.equal(grownBuffer.destroyed, true);
});

test('buffers that grow in the frame that takes the old picture stay until that frame has gone to the GPU', async () => {
  const device = gpu();
  const { draw, instance, stage } = await mount(device);
  stage.scene.push(SHIFT, [0, 0, 50, 50], [2, 0]);
  draw();
  const taken = stage.compositor.captureGhost();
  while (stage.scene.count < 200) stage.scene.push(GHOST, [60, 60, 1, 1]);
  const before = device.log.groups.length;
  draw();
  await taken;
  // The first group of that frame draws the picture again: it reads the buffers as they were.
  const [picture, scene] = device.log.groups.slice(before).map((group) => [3, 6].map((index) => group.entries.find((entry) => entry.binding === index).resource.buffer));
  assert.ok(scene.every((buffer, i) => buffer.size > picture[i].size), 'the frame itself has larger ones');
  assert.deepEqual(picture.map((buffer) => buffer.destroyed), [false, false]);
  draw();
  assert.deepEqual(picture.map((buffer) => buffer.destroyed), [true, true]);
  assert.deepEqual(scene.map((buffer) => buffer.destroyed), [false, false]);
  instance.destroy();
  assert.deepEqual(scene.map((buffer) => buffer.destroyed), [true, true]);
});

test('a new device fits a previously grown scene up to its binding or allocation limit', async () => {
  const stage = stageFixture();
  const { scene } = stage;
  const size = 384 * ITEM_FLOATS * 4;
  for (let i = 0; i < 384; i++) scene.push(GHOST, [i, 0, 1, 1]);
  assert.equal(scene.count, 384);
  assert.ok(scene.data.byteLength > size);
  const original = await mount(gpu(), stage);
  original.draw();
  original.instance.destroy();

  for (const limited of ['maxStorageBufferBindingSize', 'maxBufferSize']) {
    const device = gpu({ maxBufferSize: size * 2, maxStorageBufferBindingSize: size * 2, [limited]: size });
    const { draw, instance } = await mount(device, stage);
    draw();
    const buffer = device.log.groups[0].entries.find((entry) => entry.binding === 3).resource.buffer;
    assert.equal(buffer.size, size);
    scene.push(GHOST, [384, 0, 1, 1]);
    const writes = device.log.writes.length;
    assert.throws(draw, /requires 385 primitives.*supports 384/);
    assert.equal(device.log.writes.length, writes);
    instance.destroy();
    assert.equal(buffer.destroyed, true);
    scene.reset();
    for (let i = 0; i < 384; i++) scene.push(GHOST, [i, 0, 1, 1]);
  }
});

test('presented and gesture mappers keep the twins used by the presented shader during a plugin update', async () => {
  function registerOffset(dx) {
    return definePrimitive({
      kind: 31, name: 'test-offset',
      offset: { wgsl: 'o.x += ' + dx + '.0;', js(x, y, data, base, out) { out.x += dx; } },
    });
  }
  const kind = registerOffset(2);
  const device = gpu();
  const a = await mount(device);
  const b = await mount(device);
  a.stage.scene.push(kind, [0, 0, 100, 100]);
  const point = { x: 10, y: 10 };
  assert.deepEqual(a.instance.captureInputMapper()(point), { x: point.x, y: point.y }, 'before the first frame the page is where it was');
  a.draw();
  const first = a.instance.captureInputMapper().captureGestureSnapshot();
  assert.equal(first(point).x, 12);
  registerOffset(5);
  a.draw();
  b.draw();
  assert.equal(a.instance.captureInputMapper()(point).x, 12);
  await new Promise(setImmediate);
  a.draw();
  assert.equal(a.instance.captureInputMapper()(point).x, 15);
  assert.equal(first(point).x, 12);
  // A plugin update rebuilds the scene for the canvas and for the ghost (drawn as presented).
  assert.deepEqual(device.log.pipelines, [
    ['domloom', 'bgra8unorm'], ['domloom-ghost', 'rgba8unorm'], ['domloom', 'rgba8unorm'],
    ['domloom', 'rgba8unorm'], ['domloom', 'bgra8unorm'],
  ]);
  a.draw(2, false);
  assert.deepEqual(a.instance.captureInputMapper()(point), { x: point.x, y: point.y }, 'a frame without the picture of the page leaves it where it is');
  a.instance.destroy();
  b.instance.destroy();
});

test('the content under a polyfill picture of another height keeps its scale from that frame on', async () => {
  const { instance, draw, stage } = await mount(gpu());
  draw(1, true, 1, { cssHeight: 101, sourceTexture: { width: 100, height: 100 } });
  assert.equal(stage.unstretched, 0, 'a pixel of rounding is no other height');
  draw(1, true, 1, { cssHeight: 200, sourceTexture: { width: 100, height: 100 } });
  assert.equal(stage.unstretched, 1);
  assert.equal(stage.compositor.fill, 1);
  assert.deepEqual(instance.captureInputMapper()({ x: 10, y: 12 }), { x: 10, y: 12 });

  draw(2, true, 2, { cssHeight: 0, sourceTexture: { width: 100, height: 0 } });
  assert.equal(stage.compositor.fill, 1, 'a zero-height source has no scale');
  assert.deepEqual(instance.captureInputMapper()({ x: 10, y: 0 }), { x: 10, y: 0 });
  instance.destroy();
});

test('the pixels of a frame are drawn apart and read without waiting, never from a canvas', async () => {
  const device = gpu();
  const { instance, draw, stage } = await mount(device);
  const pending = stage.compositor.pixels(50, 40);
  draw();
  const data = await (await pending)();
  assert.equal(data.length, 50 * 40 * 4);
  // The rows of a WebGPU buffer are padded: each lands where its picture has it, opaque.
  assert.deepEqual([...data.subarray(0, 4)], [0, 0, 0, 255]);
  assert.deepEqual([...data.subarray(39 * 200, 39 * 200 + 4)], [39, 39, 39, 255]);
  assert.deepEqual(device.log.submits, [{ label: 'domloom-still' }]);
  assert.deepEqual(device.log.textures.slice(-2).map((t) => [t.label, t.width, t.height, t.destroyed]),
    [['domloom-still', 100, 100, true], ['domloom-pixels', 50, 40, true]]);
  instance.destroy();
});

test('a see-through picture is given back its own colours', () => {
  assert.deepEqual([...straighten(new Uint8ClampedArray([64, 32, 0, 128, 9, 8, 7, 255, 0, 0, 0, 0]), false)], [128, 64, 0, 128, 9, 8, 7, 255, 0, 0, 0, 0]);
  assert.deepEqual([...straighten(new Uint8ClampedArray([64, 32, 0, 128]), true)], [64, 32, 0, 255]);
});

test('a fresh compositor uploads its own copy of an active displacement field after recovery', async () => {
  const device = gpu();
  const a = await mount(device);
  a.draw();
  const fieldBytes = a.stage.field.data.byteLength;
  assert.equal(device.log.writes.filter((buffer) => buffer.size === fieldBytes).length, 0);
  a.stage.field.active = true;
  a.draw();
  a.draw();
  assert.equal(device.log.writes.filter((buffer) => buffer.size === fieldBytes).length, 1);
  a.instance.destroy();
  const next = gpu();
  const b = await mount(next, a.stage);
  b.draw();
  assert.equal(next.log.writes.filter((buffer) => buffer.size === fieldBytes).length, 1);
  b.instance.destroy();
});

test('continuous frames advance by elapsed time at 15 Hz and a new animation starts at rest', async () => {
  const stage = stageFixture();
  let elapsed = 0;
  let running = true;
  stage._step = (now, dt) => {
    elapsed += dt;
    return stage.scene;
  };
  stage._needsFrames = () => running;
  const { instance, draw } = await mount(gpu(), stage);
  for (let i = 0; i <= 75; i++) draw(1, true, i * (1000 / 15));
  assert.ok(Math.abs(elapsed - 5) < 1e-9);
  running = false;
  draw(1, true, 5100);
  const beforeRest = elapsed;
  running = true;
  draw(1, true, 6500);
  assert.equal(elapsed, beforeRest);
  instance.destroy();
});

test('ghost and source requests settle on capture, cancellation, timeout and teardown', async () => {
  const device = gpu();
  const { stage, draw, instance } = await mount(device);
  const compositor = stage.compositor;
  const abort = new AbortController();
  const cancelled = [compositor.captureGhost(abort.signal), compositor.waitForSource(0, 400, abort.signal)];
  abort.abort();
  assert.deepEqual(await Promise.all(cancelled), [false, false]);
  draw();
  assert.equal(device.log.textures.filter((t) => t.label === 'domloom-ghost').length, 0);
  const ghost = compositor.captureGhost();
  const updated = compositor.waitForSource(1);
  draw(2);
  assert.deepEqual(await Promise.all([ghost, updated, compositor.waitForSource(1)]), [true, true, true]);
  assert.equal(device.log.textures.filter((t) => t.label === 'domloom-ghost').length, 1);
  const groups = device.log.groups.length;
  const ghostAgain = compositor.captureGhost();
  draw(2);
  assert.equal(await ghostAgain, true);
  assert.equal(device.log.groups.length, groups);
  assert.deepEqual(await Promise.all([compositor.captureGhost(), compositor.waitForSource(2, 10)]), [false, false]);
  const pending = [compositor.captureGhost(), compositor.waitForSource(2)];
  instance.destroy();
  assert.deepEqual(await Promise.all(pending), [false, false]);
  assert.equal(await compositor.captureGhost(), false);
});

test('concurrent stages retry one shared GPU request after failure and after loss', async (t) => {
  let attempts = 0;
  let lose;
  const gpu = {
    async requestAdapter() {
      if (++attempts === 1) throw new Error('transient adapter failure');
      return { async requestDevice() { return { lost: new Promise((resolve) => { lose = resolve; }) }; } };
    },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { gpu }, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const first = sharedDevice();
  assert.equal(sharedDevice(), first);
  await assert.rejects(first, /transient adapter failure/);
  const [a, b] = await Promise.all([sharedDevice(), sharedDevice()]);
  assert.equal(a, b);
  assert.equal(attempts, 2);
  lose();
  await Promise.resolve();
  assert.notEqual(await sharedDevice(), a);
  assert.equal(attempts, 3);
});

test('a floating list reopening after presentation accepts the press and freezes its mapping', async () => {
  const { draw, instance, stage } = await mount(gpu());
  stage.overlay = true;
  stage.scene.push(SHIFT, [0, 0, 50, 50], [-20, 0]);
  draw();
  const published = instance.captureInputMapper();
  const point = { x: 10, y: 10 };
  const closed = published.captureGestureSnapshot();
  assert.equal(closed(point), NO_TARGET);
  stage._started = () => ({ whole: true, rects: [] });
  const pressed = published.captureGestureSnapshot();
  assert.deepEqual(pressed(point), point);
  assert.equal(closed(point), NO_TARGET);
  stage._started = () => null;
  assert.deepEqual(pressed(point), point);
  assert.equal(published.captureGestureSnapshot()(point), NO_TARGET);
});

test('organic profiles share scene storage, skip endpoints and never enter the mapper', async () => {
  const { ORGANIC } = await import('../src/primitives/organic.js');
  const { MORPH } = await import('../src/primitives/morph.js');
  const { PROFILE_ITEMS } = await import('../src/engines/organic.js');
  const device = gpu();
  let compiled = 0;
  const calls = [];
  device.createComputePipeline = () => {
    compiled++;
    return { getBindGroupLayout: () => ({}) };
  };
  const { draw, instance, stage } = await mount(device);
  const { scene, compositor } = stage;
  const encoder = device.createCommandEncoder();
  encoder.beginComputePass = () => ({
    setPipeline() {}, setBindGroup() {},
    dispatchWorkgroups(n) { calls.push(n); }, end() {},
  });
  const render = () => draw(2, true, performance.now(), { encoder });
  try {
    draw();
    const captured = compositor.captureGhost();
    render();
    assert.equal(await captured, true);
    scene.uniforms[U.wipeActive] = 1;
    scene.uniforms[U.wipeStyle] = ORGANIC;
    const rect = [0, 0, 20, 20];
    scene.push(SHIFT, rect);
    for (let i = 0; i < 5; i++) scene.push(MORPH, rect, rect, rect, i % 2);
    render();
    assert.equal(compiled, 0);
    scene.data[ITEM_FLOATS + 1] = .5;
    render();
    render();
    assert.equal(compiled, 1);
    assert.deepEqual(calls, [5, 5]);
    const buffer = device.log.groups.at(-1).entries[3].resource.buffer;
    assert.ok(buffer.size >= (6 + 5 * PROFILE_ITEMS) * ITEM_FLOATS * 4);
    assert.equal(scene.count, 6);
    scene.uniforms[U.wipeActive] = 0;
    render();
    assert.equal(calls.length, 2);
    instance.destroy();
    assert.equal(buffer.destroyed, true);
  } finally { if (stage.compositor) instance.destroy(); }
});

test('frames wait for a GPU that is behind, and go on when it has caught up', async () => {
  const device = gpu();
  const finish = [];
  device.queue.onSubmittedWorkDone = () => new Promise((resolve) => finish.push(resolve));
  const stage = stageFixture();
  stage._needsFrames = () => true;
  const def = createCompositor({ definePlugin, NO_TARGET }, stage);
  let asked = 0;
  const instance = await def.create({ device, format: 'bgra8unorm', requestRender() { asked++; } });
  const sourceView = {};
  const frame = () => instance.render({
    now: performance.now(), encoder: { beginRenderPass() { return { setPipeline() {}, setBindGroup() {}, draw() {}, end() {} }; } },
    sourceView, sourceTexture: { width: 100, height: 100 }, destinationView: {}, sourceReady: true, sourceVersion: 1,
    width: 100, height: 100, cssWidth: 100, cssHeight: 100, dpr: 1,
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  frame();
  assert.equal(instance.continuous, true, 'one frame in work: the next one may follow');
  frame();
  assert.equal(instance.continuous, false, 'two in work: it waits');
  await settle();
  assert.equal(asked, 0);
  finish.shift()();
  await settle();
  assert.equal(asked, 1, 'the GPU caught up: a frame is asked for, once');
  assert.equal(instance.continuous, true);
  frame();
  assert.equal(instance.continuous, false);
  instance.destroy();
  await settle();
  while (finish.length) finish.shift()();
  await settle();
  assert.equal(asked, 1, 'a stage that is gone asks for nothing');
});

test('a stage waits for the GPU with two frames of its own in work, whatever the others draw', async () => {
  const works = [];
  const device = { queue: { onSubmittedWorkDone: () => new Promise((resolve) => works.push(resolve)) } };
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const woken = [];
  const a = createPace(device, () => woken.push('a'));
  const b = createPace(device, () => woken.push('b'));
  a.frame();
  b.frame();
  assert.ok(a.free() && b.free(), 'one frame each: both go on');
  a.frame();
  assert.equal(a.free(), false, 'two of its own: it waits');
  assert.equal(b.free(), true, 'the other does not');
  await settle();
  works.shift()();
  await settle();
  assert.deepEqual(woken, ['a'], 'woken once, when one of its frames is done');
  assert.equal(a.free(), true);
  a.frame();
  assert.equal(a.free(), false);
  a.stop();
  await settle();
  for (const done of works) done();
  await settle();
  assert.deepEqual(woken, ['a'], 'a stage that is gone is not woken');
});
