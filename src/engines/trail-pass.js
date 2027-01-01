// A streak of light on the canvas of the flights (sky.js). It carries no pixels of the page: how far
// it is says everything, and the vertex shader works out the rest. One pipeline and one draw for
// its ribbon, its head, the rims of the source and of the target, and the sparks: a frame costs a
// uniform of 80 bytes.
const STEPS = 48; // pieces of the ribbon, along
const SPARKS = 72;
const COUNT = STEPS + 3 + SPARKS;

const shader = /* wgsl */ `
struct Flight {
  a: vec4f,     // the source's box, CSS px of the canvas
  b: vec4f,     // the target's
  view: vec4f,  // CSS width, height, bend, seed
  time: vec4f,  // the flight 0..1 until it lands, what comes after 0..1, ms since it left, ms of what comes after
  color: vec4f,
}
@group(0) @binding(0) var<uniform> f: Flight;

fn rand(n: f32) -> f32 { return fract(sin(n * 78.233 + f.view.w) * 43758.5453); }
fn ease(t0: f32) -> f32 {
  let t = clamp(t0, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t) * 0.75 + t * 0.25;
}
fn middle(box: vec4f) -> vec2f { return box.xy + 0.5 * box.zw; }
// The way: a bow to one side, and a short hop still rises.
fn way(t: f32) -> vec2f {
  let a = middle(f.a);
  let b = middle(f.b);
  let d = b - a;
  let rise = vec2f(0.0, -1.0) * mix(46.0, 0.0, clamp(length(d) / 300.0, 0.0, 1.0));
  let c = mix(a, b, 0.42) + vec2f(-d.y, d.x) * f.view.z * 1.5 + rise;
  return mix(mix(a, c, t), mix(c, b, t), t);
}
fn along(t: f32) -> vec2f {
  let d = way(min(t + 0.01, 1.0)) - way(max(t - 0.01, 0.0));
  return d / max(length(d), 1e-3);
}
// The tail's end: it stretches with the speed and comes in once the head has landed.
fn tailAt() -> f32 {
  return mix(ease((f.time.x - 0.44) / 0.56 * 0.82), 1.0, 1.0 - pow(1.0 - f.time.y, 2.0));
}

struct Out {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,                     // px: from the middle; of the ribbon, across it in y
  @location(1) s: f32,                        // along the ribbon, 0 (tail) .. 1 (head)
  @location(2) @interpolate(flat) box: vec4f, // half width, half height, radius, light
  @location(3) @interpolate(flat) kind: u32,
}
fn place(p: vec2f) -> vec4f {
  return vec4f(p / f.view.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
}
const RIBBON = 0u;
const LEAVES = 1u;
const HEAD = 2u;
const LANDS = 3u;
const SPARK = 4u;

@vertex fn vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> Out {
  let corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));
  let corner = corners[i];
  var out: Out;
  out.position = vec4f(-2.0, -2.0, 0.0, 1.0);
  let t = f.time.x;
  let after = f.time.y;
  let head = ease(t);

  if (index < ${STEPS}u) {
    let s = (f32(index) + 0.5 + 0.5 * corner.x) / ${STEPS}.0;
    let at = mix(tailAt(), head, s);
    let d = along(at);
    out.kind = RIBBON;
    out.at = vec2f((head - at) * distance(middle(f.b), middle(f.a)), corner.y * 24.0);
    out.s = s;
    out.position = place(way(at) + vec2f(-d.y, d.x) * out.at.y);
    return out;
  }

  if (index < ${STEPS + 3}u) {
    out.kind = index - ${STEPS}u + 1u;
    var c = way(head);
    var half = vec2f(0.0);
    var pad = 62.0;
    var radius = 0.0;
    var on = 1.0;
    if (out.kind == LEAVES) {
      // The rim of the source lights up, closes on the head and leaves with it.
      let k = smoothstep(0.02, 0.34, t);
      c = mix(middle(f.a), c, k);
      half = (0.5 * f.a.zw + 4.0) * (1.0 - k);
      radius = mix(min(10.0, min(half.x, half.y)), min(half.x, half.y), k);
      pad = 24.0;
      on = smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.24, 0.36, t));
    } else if (out.kind == HEAD) {
      on = smoothstep(0.08, 0.3, t) * (1.0 - smoothstep(0.0, 0.45, after));
    } else {
      c = middle(f.b);
      half = 0.5 * f.b.zw + 7.0 * (1.0 - pow(1.0 - after, 3.0));
      radius = min(min(half.x, half.y), 10.0);
      pad = 30.0;
      on = select(0.0, pow(1.0 - after, 2.2), after > 0.0);
    }
    if (on <= 0.0) { return out; }
    out.at = corner * (half + pad);
    out.box = vec4f(half, radius, on);
    out.position = place(c + out.at);
    return out;
  }

  // Sparks that the head sheds on the way: each has its moment, slows down and goes out.
  let n = f32(index - ${STEPS + 3}u) + 1.0;
  let born = 0.1 + 0.88 * (n - 1.0 + rand(n)) / ${SPARKS}.0;
  let now = t + after * f.time.w / max(f.time.z - after * f.time.w, 1.0);
  let age = (now - born) / (0.16 + 0.26 * rand(n + 0.3));
  if (age <= 0.0 || age >= 1.0) { return out; }
  let d = along(ease(born));
  let normal = vec2f(-d.y, d.x);
  let side = (rand(n + 0.7) - 0.5) * 2.0;
  let gone = 1.0 - pow(1.0 - age, 2.4);
  let go = d * (14.0 + 34.0 * rand(n + 0.1)) + normal * side * 30.0;
  let p = way(ease(born)) + normal * side * 3.0 + go * gone + vec2f(0.0, 15.0) * age * age;
  let axis = normalize(go + vec2f(1e-3, 0.0));
  let long = 5.0 * (1.0 - gone);
  out.kind = SPARK;
  out.at = corner * vec2f(long + 5.0, 5.0);
  out.box = vec4f(long, 0.0, 0.0, (1.0 - age) * (0.45 + 0.55 * rand(n + 0.9)));
  out.position = place(p + axis * out.at.x + vec2f(-axis.y, axis.x) * out.at.y);
  return out;
}

fn rim(at: vec2f, box: vec4f) -> f32 {
  let q = abs(at) - box.xy + box.z;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - box.z;
}
@fragment fn pixel(in: Out) -> @location(0) vec4f {
  let rgb = f.color.rgb;
  let white = vec3f(1.0);
  let p = in.at;
  var light = vec3f(0.0);
  if (in.kind == RIBBON) {
    // Two filaments that wind around each other, bright at the head and gone at the tail.
    let body = in.s * in.s;
    let turn = p.x * 0.055 - f.time.z * 0.016;
    let wind = 5.0 * sin(3.14159 * in.s) * sin(turn);
    let r = mix(0.6, 2.3, body);
    let one = (p.y - wind) / r;
    let two = (p.y + wind) / r;
    let core = exp(-one * one) * (0.75 + 0.25 * cos(turn)) + exp(-two * two) * (0.75 - 0.25 * cos(turn));
    let halo = exp(-p.y * p.y / mix(14.0, 90.0, body));
    light = (rgb * (core * 1.05 + halo * 0.42) * body + white * core * pow(in.s, 9.0) * 0.8)
      * (1.0 - smoothstep(17.0, 24.0, abs(p.y))) * (1.0 - f.time.y);
  } else if (in.kind == LEAVES || in.kind == LANDS) {
    let d = rim(p, in.box);
    light = (rgb * exp(-abs(d) / 5.0) * 0.6 + mix(rgb, white, 0.5) * exp(-d * d / 1.3) * 0.8)
      * in.box.w * (1.0 - smoothstep(16.0, 23.0, d));
  } else if (in.kind == HEAD) {
    let d = length(p);
    let star = exp(-abs(p.y) * 0.9 - abs(p.x) * 0.085) + 0.5 * exp(-abs(p.x) * 0.9 - abs(p.y) * 0.16);
    light = (rgb * (exp(-d * d / 240.0) * 0.8 + exp(-d * 0.1) * 0.26 + star * 0.5) + white * exp(-d * d / 15.0))
      * in.box.w * (1.0 - smoothstep(44.0, 62.0, d));
  } else {
    let d = length(vec2f(max(abs(p.x) - in.box.x, 0.0), p.y));
    light = (mix(rgb, white, 0.45) * exp(-d * d / 0.9) + rgb * exp(-d * d / 7.0) * 0.4) * in.box.w;
  }
  // It adds its light; half of it covers, or it would not show over a white page.
  return vec4f(light, min(max(light.r, max(light.g, light.b)), 1.0) * 0.5);
}`;

const pipelines = new WeakMap(); // device -> Map(format -> pipeline, or the promise of one)

function describe(device, format) {
  const module = device.createShaderModule({ label: 'domloom-trail', code: shader });
  const add = { srcFactor: 'one', dstFactor: 'one' };
  return { label: 'domloom-trail', layout: 'auto', vertex: { module, entryPoint: 'vertex' },
    fragment: { module, entryPoint: 'pixel', targets: [{ format, blend: { color: add, alpha: add } }] } };
}

function formatsOf(device) {
  let formats = pipelines.get(device);
  if (!formats) pipelines.set(device, formats = new Map());
  return formats;
}

/** Compiles ahead of the first trail, in the background. */
export function warmTrail(device, format) {
  const formats = formatsOf(device);
  if (formats.has(format)) return;
  const ready = device.createRenderPipelineAsync(describe(device, format)).then(
    (pipeline) => { if (formats.get(format) === ready) formats.set(format, pipeline); },
    () => { if (formats.get(format) === ready) formats.delete(format); },
  );
  formats.set(format, ready);
}

/** One trail: what sky.js asks of a flight's pass. `lands`: the part of its `ms` after which it has landed. */
export class TrailPass {
  constructor(device, format, { color, ms, lands }) {
    const formats = formatsOf(device);
    let pipeline = formats.get(format);
    if (!pipeline || pipeline.then) formats.set(format, pipeline = device.createRenderPipeline(describe(device, format)));
    Object.assign(this, { device, format, pipeline, ms, lands });
    this.data = new Float32Array(20);
    this.data.set([0, 0, 0, Math.random() * 40], 8);
    this.data.set([0, 0, 0, ms * (1 - lands)], 12);
    this.data.set(color, 16);
    this.buffer = device.createBuffer({ label: 'domloom-trail', size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.buffer } }] });
  }

  update(to, progress, bend) {
    this.data.set(to, 4);
    this.data[10] = bend;
    this.data[12] = Math.min(progress / this.lands, 1);
    this.data[13] = Math.max((progress - this.lands) / (1 - this.lands), 0);
    this.data[14] = progress * this.ms;
  }

  drawAt(pass, a, w, h) {
    this.data.set(a, 0);
    this.data[8] = w;
    this.data[9] = h;
    this.device.queue.writeBuffer(this.buffer, 0, this.data);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(6, COUNT);
  }

  clear() {
    this.buffer?.destroy();
    this.buffer = null;
  }
}
