import { definePrimitive } from '../core/primitives.js';
import { pcg } from '../core/math.js';

// SHATTER: the old picture of a removed element breaks into Voronoi shards. A picture
// primitive that is also drawn during a transition (`transition: true`: core/shader.js
// composeTransition, core/mapper.js). The shards are drawn from the ghost texture
// through the inverse of each shard's own motion; no shard is ever an input target.
//
//   r  where the shards are now
//   p  the element's rect (x, y, w, h): the picture that breaks
//   q  burst origin (x, y), seed, where its parts are (Scene.extend)
//   h  [1] seconds since the break, [2] grid columns, [3] grid rows
//
// The cells are a jittered grid (one seed per cell); each shard moves as a pure function of
// (id, seed, time). That motion is the same for every pixel, so it is worked out once a frame
// (partsOf), and a pixel only looks into the shards whose box holds it. Worked out per pixel it
// took an iPad (M1) 20 ms a frame. The part of a shard:
//
//   r  the box of the shard where it is now
//   p  where its seed is now (x, y), first row of the inverse of its turn and scale
//   q  second row of it, the glint on its edge, its depth (0 near, 1 far)
//   h  [0] its id, [1] opacity, [2] how far on its way (0..1)

const MAX_SHARDS = 48;
const TOTAL = 1.35; // seconds: a beat cracked, then the fall
const GRAVITY = 1400;

const G = {
  hash: (id, n, sd) => pcg((Math.imul(id, 9781) + Math.imul(n, 6271) + Math.imul(sd, 1237) + 17) >>> 0) / 4294967296,
};

/** The grid of cells for a rect: about 28 shards, never more than MAX_SHARDS. */
export function grid(w, h) {
  const size = Math.sqrt(Math.max(w * h, 1) / 28);
  let gx = Math.min(16, Math.max(1, Math.round(w / size)));
  let gy = Math.min(16, Math.max(1, Math.round(h / size)));
  while (gx * gy > MAX_SHARDS) {
    if (gx / w > gy / h) gx--;
    else gy--;
  }
  return [gx, gy];
}

const WGSL = /* wgsl */ `
fn shHash(id: u32, n: u32, sd: u32) -> f32 {
  return hash01(id * 9781u + n * 6271u + sd * 1237u + 17u);
}

// The seed of cell id: a jittered point in it (in the element's rect).
fn shSeed(it: Item, id: u32, gx: u32, gy: u32) -> vec2f {
  let sd = u32(it.q.z + 0.5);
  let cw = it.p.z / f32(gx);
  let ch = it.p.w / f32(gy);
  return it.p.xy + vec2f((f32(id % gx) + 0.2 + 0.6 * shHash(id, 100u, sd)) * cw,
                         (f32(id / gx) + 0.2 + 0.6 * shHash(id, 101u, sd)) * ch);
}

// The shards over p: rgb and opacity (w), or w = -1 where no shard covers p. The edge
// light of the crack lines goes into light.
fn shardsPicture(p: vec2f, light: ptr<function, vec3f>) -> vec4f {
  let n = u32(u.misc.x);
  var best = vec4f(0.0, 0.0, 0.0, -1.0);
  var bestLight = vec3f(0.0);
  var bestAlpha = 0.0;
  var bestNear = -1.0;
  for (var i = 0u; i < n; i++) {
    let it = items[i];
    if (u32(it.h.x + 0.5) != 27u || !insideR(p, it.r)) { continue; }
    let gx = u32(it.h.z + 0.5);
    let gy = u32(it.h.w + 0.5);
    let sd = u32(it.q.z + 0.5);
    let reach = 1.6 * length(it.p.zw / vec2f(f32(gx), f32(gy)));
    let span = u32(it.q.w + 0.5);
    let first = u32(u.misc.w + 0.5) + span / 64u;
    // Nearest first: the first one that covers p hides the others.
    for (var j = first; j < first + span % 64u; j++) {
      if (!insideR(p, items[j].r)) { continue; }
      let part = items[j];
      let z = part.q.w;
      let nearness = 1.0 - z;
      if (nearness <= bestNear) { break; }
      let k = u32(part.h.x + 0.5);
      let s = shSeed(it, k, gx, gy);
      let r0 = p - part.p.xy;
      let dq = vec2f(dot(part.p.zw, r0), dot(part.q.xy, r0));
      if (dot(dq, dq) > reach * reach) { continue; }
      let q = s + dq;
      // The distance to the nearest crack (the bisector with a neighbouring seed) or edge.
      var de = min(min(q.x - it.p.x, it.p.x + it.p.z - q.x), min(q.y - it.p.y, it.p.y + it.p.w - q.y));
      let ci = i32(k % gx);
      let cj = i32(k / gx);
      for (var dj = -1; dj <= 1 && de > 0.0; dj++) {
        for (var di = -1; di <= 1; di++) {
          let ni = ci + di;
          let nj = cj + dj;
          if ((di == 0 && dj == 0) || ni < 0 || nj < 0 || ni >= i32(gx) || nj >= i32(gy)) { continue; }
          let m = shSeed(it, u32(nj) * gx + u32(ni), gx, gy);
          de = min(de, (dot(q - m, q - m) - dot(dq, dq)) / (2.0 * distance(m, s)));
        }
      }
      if (de <= 0.0) { continue; }
      let fade = part.h.y;
      let moving = part.h.z;
      let glint = part.q.z;
      let dpx = de / length(part.p.zw);
      let old = ghostAt(q);
      var col = overBg(old);
      col = mix(col, col * (0.55 + 0.9 * u.holo.rgb), 0.4 * moving);
      col *= 1.0 - 0.42 * z * moving;
      // Seen from behind: dark glass, tinted.
      if (part.p.z * part.q.y - part.p.w * part.q.x < 0.0) { col = mix(col * 0.22, u.holo.rgb * 0.34, 0.55); }
      // The edge catches light as the shard turns.
      var tint = u.holo.rgb;
      if (shHash(k, 8u, sd) > 0.84) { tint = mix(u.holo.rgb, u.hot.rgb, 0.8); }
      let crack = 0.4 + 0.9 * smoothstep(0.0, 0.16, it.h.y);
      let edgeLight = exp(-dpx / 1.3) * crack * fade;
      bestLight = (tint * (0.5 + 1.1 * glint) + vec3f(1.0, 0.95, 0.97) * glint * 0.7) * edgeLight
        + tint * exp(-dpx / 5.0) * 0.12 * fade * moving;
      best = vec4f(col, smoothstep(0.0, 1.1, dpx) * fade);
      bestAlpha = old.a;
      bestNear = nearness;
      break;
    }
  }
  if (best.w >= 0.0) { *light += bestLight; }
  shownAlpha = max(shownAlpha, bestAlpha);
  return best;
}
`;

const seedIn = ([rx, ry, rw, rh], gx, gy, sd) => (id) => [
  rx + (((id % gx) + 0.2 + 0.6 * G.hash(id, 100, sd)) * rw) / gx,
  ry + ((Math.floor(id / gx) + 0.2 + 0.6 * G.hash(id, 101, sd)) * rh) / gy,
];

/** The outline of shard k at rest: the element's rect, cut by the bisector with each seed around. */
function outline(k, [rx, ry, rw, rh], gx, gy, seedOf) {
  let shape = [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]];
  const [sx, sy] = seedOf(k);
  const ci = k % gx, cj = Math.floor(k / gx);
  for (let nj = Math.max(cj - 1, 0); nj <= Math.min(cj + 1, gy - 1); nj++) {
    for (let ni = Math.max(ci - 1, 0); ni <= Math.min(ci + 1, gx - 1); ni++) {
      if (ni === ci && nj === cj) continue;
      const [mx, my] = seedOf(nj * gx + ni);
      // Positive on the shard's side.
      const side = ([x, y]) => (x - mx) ** 2 + (y - my) ** 2 - (x - sx) ** 2 - (y - sy) ** 2;
      const cut = [];
      shape.forEach((a, i) => {
        const b = shape[(i + 1) % shape.length];
        const da = side(a), db = side(b);
        if (da >= 0) cut.push(a);
        if (da >= 0 !== db >= 0) {
          const f = da / (da - db);
          cut.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        }
      });
      shape = cut;
    }
  }
  return shape;
}

/** The shards of an element at its time, inside `rect`, nearest first (the twin of covers, below). */
function partsOf(rect, p, q, [tau, gx, gy]) {
  const [ox, oy, seed] = q;
  const sd = Math.round(seed) >>> 0;
  const seedOf = seedIn(p, gx, gy, sd);
  const burst = 260 + 0.9 * Math.min(Math.hypot(p[2], p[3]), 400);
  const list = [];
  for (let k = 0; k < Math.min(gx * gy, MAX_SHARDS); k++) {
    const f0 = 0.72 + 0.3 * G.hash(k, 6, sd);
    const fade = 1 - smooth((tau - f0) / 0.3);
    if (fade <= 0.003) continue;
    const [sx0, sy0] = seedOf(k);
    const ax = sx0 - ox, ay = sy0 - oy;
    const l = Math.hypot(ax, ay);
    const ha = G.hash(k, 1, sd);
    const angle = (l > 1 ? Math.atan2(ay, ax) : ha * 6.2832) + (ha - 0.5) * 0.8;
    const speed = burst * (0.22 + 0.42 * G.hash(k, 2, sd));
    // The element cracks and holds for a beat, then the crack runs outward from the
    // origin: nearer shards break loose first, and gravity takes them down.
    const tk = Math.max(tau - (0.24 + Math.min(l, 600) / 2600), 0);
    const along = (speed * (1 - Math.exp(-3 * tk))) / 3;
    const x = sx0 + Math.cos(angle) * along;
    const y = sy0 + Math.sin(angle) * along + 0.5 * GRAVITY * tk * tk - (30 + 110 * G.hash(k, 3, sd)) * tk;
    const theta = (G.hash(k, 4, sd) - 0.5) * 7 * tk;
    const he = G.hash(k, 5, sd);
    const facing = Math.cos(he > 0.5 ? (2 + he * 4) * tk : 0);
    if (Math.abs(facing) < 0.06) continue; // edge on
    const size = 1 - 0.32 * smooth(tk);
    const wide = facing * size;
    const cs = Math.cos(theta), sn = Math.sin(theta);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [vx, vy] of outline(k, p, gx, gy, seedOf)) {
      const dx = (vx - sx0) * wide, dy = (vy - sy0) * size;
      const px = x + cs * dx - sn * dy, py = y + sn * dx + cs * dy;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px);
      y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    // A pixel of slack for the rounding of the shader's numbers.
    x0 = Math.max(x0 - 1, rect[0]); x1 = Math.min(x1 + 1, rect[0] + rect[2]);
    y0 = Math.max(y0 - 1, rect[1]); y1 = Math.min(y1 + 1, rect[1] + rect[3]);
    if (!(x1 > x0 && y1 > y0)) continue;
    const glint = (0.5 + 0.5 * Math.sin(theta * 2.2 + tau * 8 + G.hash(k, 8, sd) * 6.2832)) ** 10;
    list.push({
      rect: [x0, y0, x1 - x0, y1 - y0],
      p: [x, y, cs / wide, sn / wide],
      q: [-sn / size, cs / size, glint, G.hash(k, 7, sd)],
      h: [k, fade, smooth(tk / 0.6)],
    });
  }
  return list.sort((a, b) => a.q[3] - b.q[3]);
}

// The shard of p, in JavaScript: true where a shard covers it (the twin of shardsPicture), from
// the item alone, without its parts.
function covers(x, y, d, b) {
  const rx = d[b + 8], ry = d[b + 9], rw = d[b + 10], rh = d[b + 11];
  const ox = d[b + 12], oy = d[b + 13], sd = Math.round(d[b + 14]) >>> 0;
  const tau = d[b + 1];
  const gx = Math.round(d[b + 2]), gy = Math.round(d[b + 3]);
  const diag = Math.hypot(rw, rh);
  const burst = 260 + 0.9 * Math.min(diag, 400);
  const cw = rw / gx, ch = rh / gy;
  const reach = 1.6 * Math.hypot(cw, ch);
  const seedOf = (id) => [
    rx + ((id % gx) + 0.2 + 0.6 * G.hash(id, 100, sd)) * cw,
    ry + (Math.floor(id / gx) + 0.2 + 0.6 * G.hash(id, 101, sd)) * ch,
  ];
  const total = Math.min(gx * gy, MAX_SHARDS);
  for (let k = 0; k < total; k++) {
    const [sx0, sy0] = seedOf(k);
    const ax = sx0 - ox, ay = sy0 - oy;
    const l = Math.hypot(ax, ay);
    const ha = G.hash(k, 1, sd);
    let dx = Math.cos(ha * 6.2832), dy = Math.sin(ha * 6.2832);
    if (l > 1) { dx = ax / l; dy = ay / l; }
    const sway = (ha - 0.5) * 0.8;
    const cw0 = Math.cos(sway), sw0 = Math.sin(sway);
    [dx, dy] = [dx * cw0 - dy * sw0, dx * sw0 + dy * cw0];
    const speed = burst * (0.22 + 0.42 * G.hash(k, 2, sd));
    const tk = Math.max(tau - (0.24 + Math.min(l, 600) / 2600), 0);
    const along = (speed * (1 - Math.exp(-3 * tk))) / 3;
    const px = sx0 + dx * along;
    const py = sy0 + dy * along + 0.5 * GRAVITY * tk * tk - (30 + 110 * G.hash(k, 3, sd)) * tk;
    const theta = (G.hash(k, 4, sd) - 0.5) * 7 * tk;
    const he = G.hash(k, 5, sd);
    const flip = he > 0.5 ? (2 + he * 4) * tk : 0;
    const size = 1 - 0.32 * smooth(tk);
    const sx = Math.cos(flip);
    if (Math.abs(sx) < 0.06) continue;
    const scx = sx * size, scy = size;
    const r0x = x - px, r0y = y - py;
    const cs = Math.cos(theta), sn = Math.sin(theta);
    const qx = sx0 + (cs * r0x + sn * r0y) / scx;
    const qy = sy0 + (-sn * r0x + cs * r0y) / scy;
    const dqx = qx - sx0, dqy = qy - sy0;
    if (dqx * dqx + dqy * dqy > reach * reach) continue;
    let de = Math.min(qx - rx, rx + rw - qx, qy - ry, ry + rh - qy);
    const ci = k % gx, cj = Math.floor(k / gx);
    for (let dj = -1; dj <= 1 && de > 0; dj++) {
      for (let di = -1; di <= 1; di++) {
        const ni = ci + di, nj = cj + dj;
        if ((di === 0 && dj === 0) || ni < 0 || nj < 0 || ni >= gx || nj >= gy) continue;
        const [mx, my] = seedOf(nj * gx + ni);
        de = Math.min(de, ((qx - mx) ** 2 + (qy - my) ** 2 - (dqx * dqx + dqy * dqy)) / (2 * Math.hypot(mx - sx0, my - sy0)));
      }
    }
    if (de <= 0) continue;
    const f0 = 0.72 + 0.3 * G.hash(k, 6, sd);
    if (1 - smooth((tau - f0) / 0.3) <= 0.003) continue;
    return true;
  }
  return false;
}

function smooth(t) {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

export const SHARDS = definePrimitive({
  kind: 27,
  name: 'shards',
  picture: {
    name: 'shardsPicture',
    order: 90,
    transition: true,
    wgsl: WGSL,
    // Shards take no input: null where one covers, undefined elsewhere.
    js(x, y, d, b) {
      const bx = d[b + 4], by = d[b + 5];
      if (x < bx || y < by || x >= bx + d[b + 6] || y >= by + d[b + 7]) return undefined;
      return covers(x, y, d, b) ? null : undefined;
    },
  },
  // An exit style for stage.discard / transition({ exit: 'shatter' }) (core/stage.js):
  // the item that shows an element of rect `rect` `ms` after it was removed, or null once gone.
  exit: {
    name: 'shatter',
    ms: TOTAL * 1000,
    item(rect, ms, { origin, seed, whole }) {
      const tau = ms / 1000;
      if (tau >= TOTAL) return null;
      const [x, y, w, h] = rect;
      const [gx, gy] = grid(w, h);
      const burst = 260 + 0.9 * Math.min(Math.hypot(w, h), 400);
      const reach = 0.45 * burst + 0.3 * Math.hypot(w, h) + 20;
      const rise = 140;
      const fall = 0.5 * GRAVITY * TOTAL * TOTAL;
      let bx = x - reach, by = y - reach - rise, bw = w + 2 * reach, bh = h + 2 * reach + rise + fall;
      if (whole) {
        const l = Math.max(bx, whole[0]), t = Math.max(by, whole[1]);
        bw = Math.min(bx + bw, whole[0] + whole[2]) - l;
        bh = Math.min(by + bh, whole[1] + whole[3]) - t;
        bx = l;
        by = t;
        if (bw <= 0 || bh <= 0) return null;
      }
      const o = origin ?? [x + w / 2, y + h / 2];
      const p = [x, y, w, h];
      const q = [o[0], o[1], seed, 0];
      const parts = partsOf([bx, by, bw, bh], p, q, [tau, gx, gy]);
      if (parts.length) {
        bx = Math.min(...parts.map((s) => s.rect[0]));
        by = Math.min(...parts.map((s) => s.rect[1]));
        bw = Math.max(...parts.map((s) => s.rect[0] + s.rect[2])) - bx;
        bh = Math.max(...parts.map((s) => s.rect[1] + s.rect[3])) - by;
      }
      return { rect: [bx, by, bw, bh], p, q, h: [tau, gx, gy], parts };
    },
  },
});
