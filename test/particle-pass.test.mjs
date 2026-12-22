import test from 'node:test';
import assert from 'node:assert/strict';
import { ParticlePass } from '../src/engines/particle-pass.js';
import { U, UNIFORM_FLOATS } from '../src/core/scene.js';

function fakeDevice() {
  const allocations = [], draws = [], writes = [], pipelines = [];
  function allocate(desc) {
    const resource = { ...desc, releases: 0, destroy() { this.releases++; }, createView() { return {}; } };
    allocations.push(resource);
    return resource;
  }
  const pass = {
    setPipeline() {}, setBindGroup() {}, draw(...args) { draws.push(args); }, end() {},
  };
  return {
    allocations, draws, writes, pipelines, pass,
    createBuffer: allocate, createTexture: allocate,
    createShaderModule: desc => desc,
    createRenderPipeline(desc) {
      pipelines.push(desc);
      return { getBindGroupLayout: () => ({}) };
    },
    createBindGroup: desc => desc,
    createCommandEncoder: () => ({ beginRenderPass: () => pass, finish: () => ({}) }),
    queue: { writeBuffer(buffer, offset, data) { writes.push(data.slice()); }, submit() {} },
  };
}

globalThis.GPUBufferUsage ??= { UNIFORM: 1, COPY_DST: 2 };
globalThis.GPUTextureUsage ??= { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2 };

function present(overlay, device, format = 'bgra8unorm') {
  const numbers = new Float32Array(UNIFORM_FLOATS);
  numbers.set([4096, 4096, 2048, 2048], U.viewport);
  numbers.set([2048, 1024, 12], U.source);
  overlay.present(device, format, {}, {}, numbers);
}

test('capture is bounded, accounts for source origin and draws the still copy and one instanced batch', () => {
  const pass = new ParticlePass(), d = fakeDevice();
  const rect = [256, 268, 1024, 512];
  assert.equal(pass.capture(rect), false);
  present(pass, d);
  assert.equal(d.allocations.length, 0);
  assert.equal(pass.capture([0, 0, NaN, 15]), false);
  assert.ok(pass.capture(rect));
  assert.deepEqual(pass.texture.size, [128, 128]);
  // The still copy is the crop in device pixels, capped at 2048 per axis.
  assert.deepEqual(pass.copy.size, [1024, 512]);
  assert.equal(pass.buffer.size, 80);
  assert.deepEqual([...d.writes[0].slice(16, 18)], [128, 128]);
  assert.deepEqual([...d.writes[0].slice(0, 4)], [.125, .25, .5, .5]);
  pass.update([1400, 1024, 200, 100], .5, -.18);
  pass.draw(d.pass);
  pass.update([1500, 1124, 200, 100], .75, -.18);
  pass.draw(d.pass);
  assert.deepEqual(d.draws, [[3], [3], [6], [6, 16384], [6], [6, 16384]]);
  assert.deepEqual([...d.writes[2].slice(8, 15)], [1500, 1124, 200, 100, 2048, 2048, .75]);
  assert.equal(d.allocations.length, 3);
  pass.clear();
  pass.draw(d.pass);
  assert.equal(d.draws.length, 6);
  assert.ok(d.allocations.every(r => r.releases === 1));
});

test('supersession and device changes release every resource once and never reuse a stale source', () => {
  const pass = new ParticlePass(), d = fakeDevice(), other = fakeDevice();
  present(pass, d);
  const a = [0, 0, 24, 12];
  pass.capture(a);
  assert.deepEqual(pass.texture.size, [12, 6]); // one particle per 2 CSS px, at least 4 per axis
  pass.capture(a);
  assert.equal(d.pipelines.length, 3);
  assert.deepEqual(d.allocations.map(r => r.releases), [1, 1, 1, 0, 0, 0]);
  present(pass, other);
  assert.ok(d.allocations.every(r => r.releases === 1));
  assert.ok(pass.capture(a));
  pass.reset(d);
  assert.ok(pass.texture);
  pass.reset(other);
  pass.reset(other);
  assert.ok(other.allocations.every(r => r.releases === 1));
  assert.equal(pass.capture(a), false);
});

test('failed sampling releases every resource and allows a retry', t => {
  const pass = new ParticlePass(), d = fakeDevice();
  present(pass, d);
  const warn = t.mock.method(console, 'warn', () => {});
  const bind = d.createBindGroup;
  d.createBindGroup = () => { throw new Error('device unavailable'); };
  assert.equal(pass.capture([0, 0, 32, 32]), false);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(d.allocations.map(r => r.releases), [1, 1, 1]);
  assert.equal(pass.texture, null);
  d.createBindGroup = bind;
  assert.ok(pass.capture([0, 0, 32, 32]));
  pass.reset();
});

test('a stage that can fly compiles its pipelines in the background, once', async () => {
  const pass = new ParticlePass(), d = fakeDevice();
  let calls = 0, release;
  const gate = new Promise(r => { release = r; });
  d.createRenderPipelineAsync = async desc => {
    calls++;
    await gate;
    return { getBindGroupLayout: () => ({}), async: desc.label };
  };
  present(pass, d);
  present(pass, d);
  assert.equal(calls, 3);
  release();
  await gate;
  await new Promise(r => setTimeout(r));
  assert.ok(pass.capture([0, 0, 32, 32]));
  assert.equal(d.pipelines.length, 0);
  assert.equal(pass.dots.async, 'domloom-dot');
  pass.reset();
});

test('a flight before the background compile ends builds the pipelines at once', () => {
  const pass = new ParticlePass(), d = fakeDevice();
  d.createRenderPipelineAsync = () => new Promise(() => {});
  present(pass, d, 'rgba8unorm');
  assert.ok(pass.capture([0, 0, 32, 32]));
  assert.equal(d.pipelines.length, 3);
  pass.reset();
});
