const SELECTOR = '[water]';
const IDLE = 20; // s without the user before the water comes to rest
const RISE = 1.1; // s from still to moving
const FALL = 1.8; // s from moving to still
const LOOK = 250; // ms between two looks at whether the water is in sight

const number = (value, fallback, max) => {
  const v = parseFloat(value ?? '');
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : fallback;
};

/**
 * An element with the `water` attribute lies under water: a slow swell and caustics that keep
 * moving. It is the one effect that asks for frames without the user doing anything, so
 * it runs only while somebody is there to see it: it comes to rest (no frames) after
 * `water-idle` seconds (20) without a pointer, a key or a scroll, off screen, in a hidden page,
 * behind a modal dialog, and it never starts with reduced motion. The user's next move wakes it.
 * `water="0.5"` is the strength.
 */
export class Waters {
  constructor(stage) {
    this.stage = stage;
    this.amount = 0; // 0 still .. 1 moving
    this.clock = 0; // s: the water's own time, which stops with it
    this.lastUser = performance.now();
    this.lookedAt = -Infinity;
    this.inSight = false;
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'resize', 'visibilitychange']) {
      stage.listenGlobal(type, () => this.user(), { passive: true, capture: true });
    }
  }

  elements() {
    return [...this.stage.source.querySelectorAll(SELECTOR)].filter((el) => this.stage.visible(el));
  }

  /** The user did something somewhere on the page: water in sight moves. */
  user() {
    const now = performance.now();
    this.lastUser = now;
    if (this.amount > 0 || this.stage.reduced || !this.stage.gpu || now - this.lookedAt < LOOK) return;
    if (this.look(now)) this.stage.wake();
  }

  /** Whether any of the water can be seen: in the viewport, with the page shown and no modal dialog over it. */
  look(now) {
    this.lookedAt = now;
    this.inSight = false;
    const doc = this.stage.ownerDocument;
    const els = this.stage.source.querySelector(SELECTOR) && !doc.hidden ? this.elements() : [];
    if (!els.length) return false;
    const { innerWidth, innerHeight } = doc.defaultView;
    const modal = [...doc.querySelectorAll('dialog:modal')].at(-1);
    this.inSight = (!modal || modal.contains(this.stage)) && els.some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    });
    return this.inSight;
  }

  awake(now) {
    if (now - this.lookedAt >= LOOK) this.look(now);
    if (!this.inSight) return false;
    return this.elements().some((el) => {
      const idle = number(el.getAttribute('water-idle'), IDLE, 86400);
      return idle === 0 || now - this.lastUser < idle * 1000;
    });
  }

  step(now, dt) {
    const stage = this.stage;
    if (stage.reduced || !stage.gpu) {
      this.amount = 0;
      return false;
    }
    const awake = this.awake(now);
    if (!awake && this.amount === 0) {
      this.lookedAt = -Infinity; // at rest: the user's next move looks again at once
      return false;
    }
    // Out of sight nobody sees it stop; in sight it calms down.
    if (!awake && !this.inSight) this.amount = 0;
    else this.amount = Math.min(Math.max(this.amount + (awake ? dt / RISE : -dt / FALL), 0), 1);
    this.clock += Math.min(dt, 0.1);
    return awake || this.amount > 0;
  }

  emit(scene) {
    if (this.amount <= 0) return;
    const amount = this.amount * this.amount * (3 - 2 * this.amount);
    for (const el of this.elements()) {
      const strength = number(el.getAttribute('water'), 1, 3);
      if (strength > 0) this.stage.draw('water', scene, { el, rect: this.stage.rectOf(el), strength, amount, time: this.clock });
    }
  }
}
