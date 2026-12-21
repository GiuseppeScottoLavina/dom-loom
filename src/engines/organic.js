import { ITEM_FLOATS, U, UNIFORM_FLOATS } from '../core/scene.js';
import { MORPH } from '../primitives/morph.js';

const pipelines = new WeakMap();

// Each workgroup owns a matched pair. The tail of the scene storage holds
// one global estimate (with both background colours) and 32 horizontal and
// vertical profiles per pair.
// These records never count as primitives or enter the input mapper.
export const PROFILE_ITEMS = 33;

export function prepareOrganic(scene) {
  let pairs = 0, active = false;
  for (let i = 0; i < scene.count; i++) {
    const k = i * ITEM_FLOATS;
    if (scene.data[k] !== MORPH) continue;
    pairs++;
    const t = scene.data[k + 1];
    if (t > 0 && t < 1) active = true;
  }
  if (!active) return null;
  return {
    extra: pairs * PROFILE_ITEMS,
    encode(device, encoder, uniforms, sampler, src, items, ghost) {
      let pipeline = pipelines.get(device);
      if (!pipeline) {
        pipeline = device.createComputePipeline({
          label: 'domloom-organic', layout: 'auto',
          compute: { module: device.createShaderModule({ code }), entryPoint: 'profiles' },
        });
        pipelines.set(device, pipeline);
      }
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ buffer: uniforms }, sampler, src, { buffer: items }, ghost]
          .map((resource, binding) => ({ binding, resource })),
      });
      const pass = encoder.beginComputePass({ label: 'domloom-organic' });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(pairs);
      pass.end();
    },
  };
}

const code = /* wgsl */ `
struct Item { h: vec4f, r: vec4f, p: vec4f, q: vec4f }
@group(0) @binding(0) var<uniform> u: array<vec4f, ${UNIFORM_FLOATS / 4}>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var<storage, read_write> items: array<Item>;
@group(0) @binding(4) var ghost: texture_2d<f32>;
var<workgroup> weights: array<vec2f, 1024>;
var<workgroup> totals: array<vec2f, 32>;

fn weight(tex: texture_2d<f32>, box: vec4f, pos: vec2f, bg: vec4f) -> f32 {
  let d = textureSampleLevel(tex, samp, box.xy + pos * box.zw, 0.0) - bg;
  return smoothstep(0.01, 0.25, dot(d, d));
}

// Centre and standard deviation of each endpoint, in box coordinates.
// A zero spread flags an empty line and selects the global fallback.
fn moments(first: u32, stride: u32, whole: bool) -> vec4f {
  var mass = vec2f(0.0);
  var sum = vec2f(0.0);
  var square = vec2f(0.0);
  for (var j = 0u; j < 32u; j++) {
    let x = (f32(j) + 0.5) / 32.0;
    var w = weights[first + stride * j];
    if (whole) { w = totals[j]; }
    mass += w;
    sum += w * x;
    square += w * x * x;
  }
  let m = max(mass, vec2f(0.001));
  let mean = sum / m;
  let spread = sqrt(max(vec2f(0.0009765625), square / m - mean * mean));
  return vec4f(mean, select(vec2f(0.0), spread, mass > vec2f(0.25)));
}

@compute @workgroup_size(32)
fn profiles(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) line: u32) {
  let n = u32(u[${U.count / 4}].x);
  var ordinal = 0u;
  var pair: Item;
  for (var i = 0u; i < n; i++) {
    if (items[i].h.x != ${MORPH}.0) { continue; }
    if (ordinal == id.x) { pair = items[i]; break; }
    ordinal++;
  }
  let a = pair.p / u[${U.ghostCss / 4}].xyxy;
  let b = (pair.q - vec4f(0.0, u[${U.source / 4}].z, 0.0, 0.0)) / u[${U.source / 4}].xyxy;
  let bgA = textureSampleLevel(ghost, samp, a.xy + a.zw * 0.01, 0.0);
  let bgB = textureSampleLevel(src, samp, b.xy + b.zw * 0.01, 0.0);
  var row = vec2f(0.0);
  for (var j = 0u; j < 32u; j++) {
    let pos = (vec2f(f32(j), f32(line)) + 0.5) / 32.0;
    let w = vec2f(weight(ghost, a, pos, bgA), weight(src, b, pos, bgB));
    weights[line * 32u + j] = w;
    row += w;
  }
  totals[line] = row;
  workgroupBarrier();
  let base = n + id.x * ${PROFILE_ITEMS}u;
  let x = moments(line * 32u, 1u, false);
  let y = moments(line, 32u, false);
  items[base + 1u + line] = Item(x, y, vec4f(0.0), vec4f(0.0));
  let globalY = moments(0u, 1u, true);
  var col = vec2f(0.0);
  for (var j = 0u; j < 32u; j++) { col += weights[j * 32u + line]; }
  workgroupBarrier();
  totals[line] = col;
  workgroupBarrier();
  if (line == 0u) {
    // The background estimates travel with the profiles: the fragment shader needs them
    // to tell each shape from its box.
    items[base] = Item(moments(0u, 1u, true), globalY, bgA, bgB);
  }
}
`;
