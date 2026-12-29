import { U } from '../core/scene.js';

// A crop is taken once, while the activation still sees the previous upload: downsampled to
// one RGBA8 texel per particle, and copied at full resolution for the source's place while
// the particles wait. No CPU readback or full-stage history texture. Each subsequent draw
// has six vertices per particle.
const shader = /* wgsl */ `
struct Flight {
  crop: vec4f,
  a: vec4f,
  b: vec4f,
  view: vec4f, // CSS width, height, elapsed fraction, bend
  grid: vec4f, // particle columns, rows
}
@group(0) @binding(0) var<uniform> flight: Flight;
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;

struct Tile {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn cropVertex(@builtin(vertex_index) i: u32) -> Tile {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Tile(vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0),
    flight.crop.xy + uv * flight.crop.zw);
}
@fragment fn cropPixel(in: Tile) -> @location(0) vec4f {
  if (any(in.uv < vec2f(0.0)) || any(in.uv > vec2f(1.0))) { return vec4f(0.0); }
  return textureSampleLevel(image, linearSampler, in.uv, 0.0);
}

// The source as it was, at full resolution, over the source's place while its particles wait.
// Each cell vanishes the moment its particle takes off, so the text dissolves grain by grain;
// round particles a cell apart standing in for it would show the letters striped.
@vertex fn stillVertex(@builtin(vertex_index) i: u32) -> Tile {
  let verts = array<vec2f, 6>(vec2f(0,0), vec2f(1,0), vec2f(0,1), vec2f(0,1), vec2f(1,0), vec2f(1,1));
  let uv = verts[i];
  let pixel = flight.a.xy + uv * flight.a.zw;
  return Tile(vec4f(pixel / flight.view.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), uv);
}
@fragment fn stillPixel(in: Tile) -> @location(0) vec4f {
  let grid = vec2u(flight.grid.xy);
  let cell = min(vec2u(in.uv * vec2f(grid)), grid - 1u);
  let t = (flight.view.z - departure(cell, grid)) / TRAVEL;
  let keep = 1.0 - smoothstep(0.0, 0.04, t);
  if (keep <= 0.0) { return vec4f(0.0); }
  let size = vec2i(textureDimensions(image, 0));
  let last = size - 2;
  let bg = (textureLoad(image, vec2i(1), 0) + textureLoad(image, vec2i(last.x, 1), 0)
    + textureLoad(image, vec2i(1, last.y), 0) + textureLoad(image, last, 0)) * 0.25;
  let texel = textureSampleLevel(image, linearSampler, in.uv, 0.0);
  let w = smoothstep(0.06, 0.24, distance(texel.rgb, bg.rgb)) * texel.a * keep;
  return vec4f(texel.rgb / max(texel.a, 1e-4) * w, w);
}

fn rand(seed: u32) -> f32 {
  let state = seed * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return f32((word >> 22u) ^ word) / 4294967296.0;
}
fn easeInOut(t: f32) -> f32 {
  return select(1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5, 4.0 * t * t * t, t < 0.5);
}
fn bezier(a: vec2f, c: vec2f, b: vec2f, t: f32) -> vec2f {
  return mix(mix(a, c, t), mix(c, b, t), t);
}

// Each particle waits its turn (the side nearest the destination leaves
// first), travels for TRAVEL of the flight and lands with a flash that
// fades while the destination assembles underneath it.
const SPREAD: f32 = 0.30;
const TRAVEL: f32 = 0.62;
const LAND: f32 = 0.08;

// When a cell's particle takes off: the side nearest the destination leaves first.
fn departure(cell: vec2u, grid: vec2u) -> f32 {
  let uv = (vec2f(cell) + 0.5) / vec2f(grid);
  let seed = cell.y * grid.x + cell.x + 1u;
  let towards = normalize(flight.b.xy + 0.5 * flight.b.zw - flight.a.xy - 0.5 * flight.a.zw + vec2f(1e-4, 0.0));
  let reach = max(0.5 * dot(flight.a.zw, abs(towards)), 1.0);
  let lead = clamp(dot((uv - 0.5) * flight.a.zw, towards) / reach, -1.0, 1.0);
  return SPREAD * (0.75 * (0.5 - 0.5 * lead) + 0.25 * rand(seed));
}

struct Dot {
  @builtin(position) position: vec4f,
  @location(0) q: vec2f,          // CSS px from the streak's centre, along and across
  @location(1) shape: vec3f,      // half length, radius, glow
  @location(2) colour: vec4f,     // straight colour, weight in alpha
}
@vertex fn dotVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> Dot {
  var out: Dot;
  out.position = vec4f(-2.0, -2.0, 0.0, 1.0);
  let grid = vec2u(textureDimensions(image, 0));
  let cell = vec2u(index % grid.x, index / grid.x);
  let texel = textureLoad(image, vec2i(cell), 0);
  // The corners estimate the control's own background. Only what stands
  // out from it (glyphs, icons, edges) takes off.
  let last = vec2i(grid) - 1;
  let bg = (textureLoad(image, vec2i(0), 0) + textureLoad(image, vec2i(last.x, 0), 0)
    + textureLoad(image, vec2i(0, last.y), 0) + textureLoad(image, last, 0)) * 0.25;
  let weight = smoothstep(0.06, 0.24, distance(texel.rgb, bg.rgb)) * texel.a;
  if (weight < 0.02) { return out; }

  let uv = (vec2f(cell) + 0.5) / vec2f(grid);
  let seed = index + 1u;
  let a = flight.a.xy + uv * flight.a.zw;
  // Each particle lands at a place of its own inside the destination: the swarm leaves as the
  // source's letters and settles over the destination as it assembles. Landing in the source's
  // layout would spell the source's word over the destination's own text (a field's
  // "Thermite" over a chip's "THERMITE").
  let land = vec2f(0.08) + 0.84 * vec2f(rand(seed + 29u), rand(seed + 31u));
  let b = flight.b.xy + land * flight.b.zw;
  let delay = departure(cell, grid);
  let progress = flight.view.z;
  // Until it takes off the still copy shows it.
  if (progress <= delay) { return out; }
  let t = clamp((progress - delay) / TRAVEL, 0.0, 1.0);
  let landed = clamp((progress - delay - TRAVEL) / LAND, 0.0, 1.0);
  if (landed >= 1.0) { return out; }

  let path = b - a;
  let normal = vec2f(-path.y, path.x);
  // A short hop still rises: the letters lift off before they land.
  let rise = vec2f(0.0, -1.0) * mix(54.0, 0.0, clamp(length(path) / 320.0, 0.0, 1.0)) * (0.5 + rand(seed + 3u));
  let ctrl = mix(a, b, 0.5) + normal * flight.view.w * (0.55 + 0.9 * rand(seed + 7u)) + rise;
  let wobble = normalize(normal + vec2f(1e-4, 0.0)) * (rand(seed + 91u) - 0.5) * 18.0;
  let e = easeInOut(t);
  let lift = sin(3.14159265 * e);
  let p = bezier(a, ctrl, b, e) + wobble * lift;
  let back = easeInOut(max(t - 0.03, 0.0));
  let tail = bezier(a, ctrl, b, back) + wobble * sin(3.14159265 * back);

  let span = p - tail;
  let stretch = min(length(span), 26.0);
  let axis = select(vec2f(1.0, 0.0), span / max(stretch, 1e-4), stretch > 0.01);
  let across = vec2f(-axis.y, axis.x);
  let sa = flight.a.zw / vec2f(grid);
  let sb = flight.b.zw / vec2f(grid);
  let radius = mix(clamp(min(sa.x, sa.y) * 0.62, 0.7, 2.4), clamp(min(sb.x, sb.y) * 0.62, 0.7, 2.4), e)
    * (1.0 - 0.3 * lift);
  let halo = radius * 5.0;
  let halfLen = 0.5 * stretch;
  let verts = array<vec2f, 6>(vec2f(-1,-1), vec2f(1,-1), vec2f(-1,1),
                               vec2f(-1,1), vec2f(1,-1), vec2f(1,1));
  let corner = verts[i] * vec2f(halfLen + halo, halo);
  let pixel = 0.5 * (p + tail) + axis * corner.x + across * corner.y;
  out.position = vec4f(pixel / flight.view.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
  out.q = corner;
  // Bright in flight, a flash on landing that fades as the target assembles.
  let flash = select(0.0, 1.6 * (1.0 - landed), t >= 1.0);
  out.shape = vec3f(halfLen, radius, 0.9 * lift + flash);
  let rgb = texel.rgb / max(texel.a, 1e-4);
  // It brightens out of the still copy as that copy's cell goes.
  let appear = smoothstep(0.0, 0.04, t);
  out.colour = vec4f(mix(rgb, vec3f(1.0), 0.3 * lift), weight * appear * (1.0 - landed));
  return out;
}
@fragment fn dotPixel(in: Dot) -> @location(0) vec4f {
  let d = length(vec2f(max(abs(in.q.x) - in.shape.x, 0.0), in.q.y));
  let r = in.shape.y;
  let core = 1.0 - smoothstep(0.55 * r, r, d);
  let glow = exp(-d * d / (6.0 * r * r)) * in.shape.z;
  // Premultiplied: the core covers, the halo only adds light.
  let w = in.colour.a;
  return vec4f(in.colour.rgb * (core + 0.7 * glow) * w, core * w);
}`;

const pipelines = new WeakMap();

// Pipelines per device and format. Compiling them takes a few hundred milliseconds on the
// first flight, long enough to freeze its start, so a stage that can fly compiles them in
// the background as soon as it knows its device.
function build(device, format, maker) {
  const module = device.createShaderModule({ label: 'domloom-particles', code: shader });
  const over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  const make = (name, target) => maker({
    label: 'domloom-' + name,
    layout: 'auto',
    vertex: { module, entryPoint: name + 'Vertex' },
    fragment: { module, entryPoint: name + 'Pixel', targets: [target] },
  });
  return {
    crop: make('crop', { format: 'rgba8unorm' }),
    dots: make('dot', { format, blend: { color: over, alpha: over } }),
    still: make('still', { format, blend: { color: over, alpha: over } }),
  };
}

function formatsOf(device) {
  let formats = pipelines.get(device);
  if (!formats) pipelines.set(device, formats = new Map());
  return formats;
}

function programs(device, format) {
  const formats = formatsOf(device);
  let set = formats.get(format);
  if (!set || set.then) formats.set(format, set = build(device, format, d => device.createRenderPipeline(d)));
  return set;
}

function warm(device, format) {
  const formats = formatsOf(device);
  if (formats.has(format) || !device.createRenderPipelineAsync) return;
  const pending = build(device, format, d => device.createRenderPipelineAsync(d));
  const ready = Promise.all(Object.values(pending)).then(([crop, dots, still]) => {
    if (formats.get(format) === ready) formats.set(format, { crop, dots, still });
  }, () => { if (formats.get(format) === ready) formats.delete(format); });
  formats.set(format, ready);
}

export class ParticlePass {
  present(device, format, sampler, source, uniforms) {
    if (device !== this.device || !source) this.reset();
    this.device = device;
    this.format = format;
    this.sampler = sampler;
    this.source = source;
    this.uniforms = uniforms;
    if (device && format) warm(device, format);
  }

  capture(rect) {
    try {
      return this.sample(rect);
    } catch (error) {
      this.clear();
      console.warn('DomLoom could not sample the transfer source', error);
      return false;
    }
  }

  sample(rect) {
    const cells = n => Math.min(128, Math.max(4, Math.ceil(n / 2)));
    const cols = cells(rect[2]), rows = cells(rect[3]);
    this.clear();
    const { device, source, uniforms: u } = this;
    if (!source || !rect.every(Number.isFinite) || !(rect[2] > 0 && rect[3] > 0) || !(u[U.source] > 0 && u[U.source + 1] > 0)) return false;
    const { crop, dots, still } = programs(device, this.format);
    const data = this.data = new Float32Array(20);
    const w = u[U.source], h = u[U.source + 1];
    data.set([rect[0] / w, (rect[1] - u[U.source + 2]) / h, rect[2] / w, rect[3] / h]);
    data.set(rect, 4);
    data.set([cols, rows], 16);
    this.buffer = device.createBuffer({ label: 'domloom-flight', size: data.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.texture = device.createTexture({ label: 'domloom-particle-colours', size: [cols, rows],
      format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    // The copy the still pass shows: device pixels, so the text stays as sharp as it was.
    const scale = globalThis.devicePixelRatio || 1;
    const sharp = n => Math.min(2048, Math.max(1, Math.ceil(n * scale)));
    this.copy = device.createTexture({ label: 'domloom-particle-source', size: [sharp(rect[2]), sharp(rect[3])],
      format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    const view = this.texture.createView();
    const copyView = this.copy.createView();
    const params = { binding: 0, resource: { buffer: this.buffer } };
    const input = device.createBindGroup({ layout: crop.getBindGroupLayout(0), entries: [
      params, { binding: 1, resource: source }, { binding: 2, resource: this.sampler },
    ] });
    this.output = device.createBindGroup({ layout: dots.getBindGroupLayout(0), entries: [
      params, { binding: 1, resource: view },
    ] });
    this.held = device.createBindGroup({ layout: still.getBindGroupLayout(0), entries: [
      params, { binding: 1, resource: copyView }, { binding: 2, resource: this.sampler },
    ] });
    device.queue.writeBuffer(this.buffer, 0, data);
    const encoder = device.createCommandEncoder({ label: 'domloom-sample-flight' });
    for (const target of [view, copyView]) {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear',
        clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' }] });
      pass.setPipeline(crop);
      pass.setBindGroup(0, input);
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([encoder.finish()]);
    this.dots = dots;
    this.still = still;
    this.count = cols * rows;
    return true;
  }

  update(to, progress, bend) {
    if (!this.texture) return;
    this.data.set(to, 8);
    this.data[14] = progress;
    this.data[15] = bend;
  }

  /** A pass with a picture of its own to take, from what this one's stage shows now. */
  fork() {
    const pass = new ParticlePass();
    const { device, format, sampler, source, uniforms } = this;
    return Object.assign(pass, { device, format, sampler, source, uniforms });
  }

  /** A pass that takes over the picture this one has taken. */
  hand() {
    const pass = this.fork();
    for (const key of ['texture', 'copy', 'buffer', 'output', 'held', 'data', 'count', 'dots', 'still']) {
      pass[key] = this[key];
      this[key] = null;
    }
    return pass;
  }

  /** Draws on another canvas than the stage's: a is the source's place there, and w x h its size. */
  drawAt(pass, a, w, h) {
    this.data?.set(a, 4);
    this.draw(pass, w, h);
  }

  draw(pass, w = this.uniforms[U.viewport + 2], h = this.uniforms[U.viewport + 3]) {
    if (!this.texture || !this.data[14]) return;
    this.data[12] = w;
    this.data[13] = h;
    this.device.queue.writeBuffer(this.buffer, 0, this.data);
    pass.setPipeline(this.still);
    pass.setBindGroup(0, this.held);
    pass.draw(6);
    pass.setPipeline(this.dots);
    pass.setBindGroup(0, this.output);
    pass.draw(6, this.count);
  }

  clear() {
    this.texture?.destroy();
    this.copy?.destroy();
    this.buffer?.destroy();
    this.texture = this.copy = this.buffer = this.output = this.held = this.data = null;
    this.count = 0;
  }

  reset(device) {
    if (device && device !== this.device) return;
    this.clear();
    this.device = this.source = this.uniforms = this.sampler = this.dots = this.still = null;
  }
}
