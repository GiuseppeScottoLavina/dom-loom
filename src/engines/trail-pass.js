// A streak of light on the canvas of the flights (sky.js). It carries no pixels of the page: how far
// it is says everything, and the vertex shader works out the rest. One pipeline and one draw for
// its ribbon, its head, the rims of the source and of the target, the sparks it sheds and those it
// throws as it lands: a frame costs a uniform of 112 bytes.
const STEPS = 48; // pieces of the ribbon, along
const SPARKS = 72; // on the way, for a power of 1
const THROWN = 80; // as it lands, for a whole burst
const SQUARE = 10; // px: the corners of the light around an element that has none of its own (a figure, a text)
const TAIL = 420; // ms after the landing, for the tail to come in and the target's rim to go dark
const SPLASH = 460; // ms more that a whole burst takes

const shader = /* wgsl */ `
struct Flight {
  a: vec4f,     // the source's box, CSS px of the canvas
  b: vec4f,     // the target's
  view: vec4f,  // CSS width, height, bend, seed
  time: vec4f,  // the flight 0..1 until it lands, its tail coming in 0..1, ms since it left, ms since it landed
  color: vec4f, // and how many sparks it sheds
  more: vec4f,  // size (1 for a power of 1), burst 0..1, the burst's time 0..1
  round: vec4f, // the corners of the source and of the target, px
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

fn streak(to: Out, corner: vec2f, p: vec2f, go: vec2f, long: f32, light: f32) -> Out {
  var out = to;
  let axis = normalize(go + vec2f(1e-3, 0.0));
  out.at = corner * vec2f(long + 5.0, 5.0);
  out.box = vec4f(long, 0.0, 0.0, light);
  out.position = place(p + axis * out.at.x + vec2f(-axis.y, axis.x) * out.at.y);
  return out;
}
// How far the ring of the burst goes from the target's rim, px.
fn reach() -> f32 { return (22.0 + 56.0 * f.more.y) * f.more.x * step(0.001, f.more.y); }
// Sparks thrown from the target's rim as the light lands: out, a little the way it came, and down.
fn thrown(to: Out, corner: vec2f, n: f32) -> Out {
  let age = (f.more.z - 0.07 * rand(n + 0.5)) / (0.4 + 0.5 * rand(n + 0.3));
  if (age <= 0.0 || age >= 1.0) { return to; }
  let angle = 6.28318 * rand(n);
  let out = vec2f(cos(angle), sin(angle));
  let half = 0.5 * f.b.zw + 6.0;
  let bow = min(f.round.y + 6.0, min(half.x, half.y));
  let edge = middle(f.b) + (half - bow) * clamp(out * 1.5, vec2f(-1.0), vec2f(1.0)) + out * bow;
  let far = rand(n + 0.1);
  let go = (out * vec2f(0.75, 1.0) + along(1.0) * 0.35) * (20.0 + 110.0 * far * far) * (0.35 + 0.65 * f.more.y) * f.more.x;
  let gone = 1.0 - pow(1.0 - age, 2.8);
  let p = edge + go * gone + vec2f(0.0, 34.0) * age * age;
  return streak(to, corner, p, go, 9.0 * (1.0 - gone) * f.more.x, pow(1.0 - age, 1.3) * (0.5 + 0.5 * rand(n + 0.9)));
}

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
    out.at = vec2f((head - at) * distance(middle(f.b), middle(f.a)), corner.y * 24.0 * f.more.x);
    out.s = s;
    out.position = place(way(at) + vec2f(-d.y, d.x) * out.at.y);
    return out;
  }

  if (index < ${STEPS + 3}u) {
    out.kind = index - ${STEPS}u + 1u;
    var c = way(head);
    var half = vec2f(0.0);
    var pad = 62.0 * f.more.x;
    var radius = 0.0;
    var on = 1.0;
    if (out.kind == LEAVES) {
      // The rim of the source lights up, closes on the head and leaves with it.
      let k = smoothstep(0.02, 0.34, t);
      c = mix(middle(f.a), c, k);
      half = (0.5 * f.a.zw + 4.0) * (1.0 - k);
      radius = mix(min(f.round.x + 4.0, min(half.x, half.y)), min(half.x, half.y), k);
      pad = 24.0;
      on = smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.24, 0.36, t));
    } else if (out.kind == HEAD) {
      on = smoothstep(0.08, 0.3, t) * (1.0 - smoothstep(0.0, 0.45, after));
    } else {
      c = middle(f.b);
      let wider = 7.0 * (1.0 - pow(1.0 - after, 3.0));
      half = 0.5 * f.b.zw + wider;
      radius = min(min(half.x, half.y), f.round.y + wider);
      pad = 30.0 + reach() + 18.0 * f.more.y;
      on = select(0.0, pow(1.0 - after, 2.2), after > 0.0);
      if (after <= 0.0 || (on <= 0.0 && f.more.y * (1.0 - f.more.z) <= 0.0)) { return out; }
    }
    if (on <= 0.0 && out.kind != LANDS) { return out; }
    out.at = corner * (half + pad);
    out.box = vec4f(half, radius, on);
    out.position = place(c + out.at);
    return out;
  }

  // Sparks that the head sheds on the way: each has its moment, slows down and goes out.
  let n = f32(index - ${STEPS + 3}u) + 1.0;
  out.kind = SPARK;
  if (n > f.color.w) { return thrown(out, corner, n); }
  let born = 0.1 + 0.88 * (n - 1.0 + rand(n)) / f.color.w;
  let now = t + f.time.w / max(f.time.z - f.time.w, 1.0);
  let age = (now - born) / (0.16 + 0.26 * rand(n + 0.3));
  if (age <= 0.0 || age >= 1.0) { return out; }
  let d = along(ease(born));
  let normal = vec2f(-d.y, d.x);
  let side = (rand(n + 0.7) - 0.5) * 2.0;
  let gone = 1.0 - pow(1.0 - age, 2.4);
  let go = (d * (14.0 + 34.0 * rand(n + 0.1)) + normal * side * 30.0) * f.more.x;
  let p = way(ease(born)) + normal * side * 3.0 + go * gone + vec2f(0.0, 15.0) * age * age;
  return streak(out, corner, p, go, 5.0 * (1.0 - gone) * f.more.x, (1.0 - age) * (0.45 + 0.55 * rand(n + 0.9)));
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
    let size = f.more.x;
    let wide = sin(3.14159 * in.s) * size;
    let wind = 5.0 * wide * sin(turn);
    let r = mix(0.6, 2.3, body) * sqrt(size);
    let one = (p.y - wind) / r;
    let two = (p.y + wind) / r;
    // A strong one has a third, wider and slower.
    let three = (p.y - 9.0 * wide * sin(turn * 0.71 + 2.1)) / (r * 0.7);
    let core = exp(-one * one) * (0.75 + 0.25 * cos(turn)) + exp(-two * two) * (0.75 - 0.25 * cos(turn))
      + exp(-three * three) * 0.6 * smoothstep(1.1, 1.45, size);
    let halo = exp(-p.y * p.y / (mix(14.0, 90.0, body) * size * size));
    light = (rgb * (core * 1.05 + halo * 0.42) * body + white * core * pow(in.s, 9.0) * 0.8)
      * (1.0 - smoothstep(17.0, 24.0, abs(p.y) / size)) * (1.0 - f.time.y);
  } else if (in.kind == LEAVES || in.kind == LANDS) {
    let d = rim(p, in.box);
    light = (rgb * exp(-abs(d) / 5.0) * 0.6 + mix(rgb, white, 0.5) * exp(-d * d / 1.3) * 0.8)
      * in.box.w * (1.0 - smoothstep(16.0, 23.0, d));
    if (in.kind == LANDS && f.more.y > 0.0) {
      // The blow: a ring runs out from the rim, a second one after it, and the target flashes.
      let time = f.more.z;
      let round = rim(p, vec4f(in.box.xy, min(in.box.x, in.box.y), 0.0)); // without corners
      let front = round - reach() * (1.0 - pow(1.0 - time, 3.0));
      let second = round - reach() * 0.6 * (1.0 - pow(1.0 - max(time - 0.1, 0.0) / 0.9, 3.0));
      let thin = 1.1 + 1.6 * (1.0 - time);
      let out = smoothstep(-3.0, 4.0, d); // never over what the target says
      let ring = exp(-front * front / (thin * thin)) + 0.45 * exp(-second * second / (thin * thin));
      let wake = select(exp(front / 15.0), exp(-front / 4.0), front > 0.0);
      let blow = pow(max(1.0 - f.time.w / 240.0, 0.0), 2.0);
      let near = p / (in.box.xy + 24.0);
      light += ((mix(rgb, white, 0.35) * ring * 0.95 + rgb * wake * 0.34) * out * pow(max(1.0 - time, 0.0), 1.5)
        + mix(rgb, white, 0.25) * exp(-dot(near, near) * 2.4) * blow * 0.3) * (0.3 + 0.7 * f.more.y);
    }
  } else if (in.kind == HEAD) {
    let q = p / f.more.x;
    let d = length(q);
    let star = exp(-abs(p.y) * 0.9 - abs(q.x) * 0.085) + 0.5 * exp(-abs(p.x) * 0.9 - abs(q.y) * 0.16);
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

/**
 * One trail: what sky.js asks of a flight's pass. `flown`: ms until it lands; `power` 0.4..2.5 and
 * `burst` 0..1; `corners` of the source and of the target, each [px, part of its shorter side]. `ms` is all it lasts, `lands` the part of that after which it has landed, `margin`
 * the room its light takes around the way.
 */
export class TrailPass {
  constructor(device, format, { color, flown, power = 1, burst = 0, corners = [[0, 0], [0, 0]] }) {
    const formats = formatsOf(device);
    let pipeline = formats.get(format);
    if (!pipeline || pipeline.then) formats.set(format, pipeline = device.createRenderPipeline(describe(device, format)));
    const size = power ** 0.6;
    const ms = flown + TAIL + SPLASH * burst;
    const sheds = Math.round(SPARKS * power);
    Object.assign(this, { device, format, pipeline, ms, flown, lands: flown / ms, burst, corners,
      count: STEPS + 3 + sheds + Math.round(THROWN * burst * size),
      margin: Math.ceil(Math.max(96 * size, burst ? (70 + 90 * burst) * size : 0)) });
    this.data = new Float32Array(28);
    this.data.set([0, 0, 0, Math.random() * 40], 8);
    this.data.set([...color, sheds, size, burst], 16);
    this.buffer = device.createBuffer({ label: 'domloom-trail', size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.buffer } }] });
  }

  /** The corners of the source (0) or of the target (1), px, in the size it has now. */
  round(end, [, , w, h]) {
    const [px, part] = this.corners[end];
    return px + part * Math.min(w, h) || SQUARE;
  }

  update(to, progress, bend) {
    this.data.set(to, 4);
    this.data[25] = this.round(1, to);
    this.data[10] = bend;
    const since = progress * this.ms;
    const after = Math.max(since - this.flown, 0);
    this.data.set([Math.min(since / this.flown, 1), Math.min(after / TAIL, 1), since, after], 12);
    this.data[22] = Math.min(after / (TAIL + SPLASH * this.burst), 1);
  }

  drawAt(pass, a, w, h) {
    this.data.set(a, 0);
    this.data[24] = this.round(0, a);
    this.data[8] = w;
    this.data[9] = h;
    this.device.queue.writeBuffer(this.buffer, 0, this.data);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(6, this.count);
  }

  clear() {
    this.buffer?.destroy();
    this.buffer = null;
  }
}
