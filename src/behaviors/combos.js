import { createListElement } from '../core/list-elements.js';
import { RectSpring, Spring } from '../core/spring.js';
import { fitsUnder, floatList, floatMoves, floatOf, insideList, listenPicks, revealOption } from './float.js';
import { hideOverlay, holdListHeight, showOverlay } from './overlays.js';

let comboIds = 0;

/** Each stage's Combos: the one whose stage holds a list draws its light. */
const painters = new WeakMap();

/**
 * <input list="…"> with its <datalist>: instead of the browser's popup (which a
 * canvas cannot draw), a listbox opens under the field inside the stage, filtered
 * as you type, driven by the arrow keys, Enter and Escape (the ARIA combobox
 * pattern). It unfolds and folds with motion. When it has no room in the stage under
 * the field, it opens over the page instead, in a popover anchored to the field (see
 * dom-loom/select), and the page does not move.
 */
export class Combos {
  constructor(stage) {
    this.stage = stage;
    this.combos = new Map();
    this.active = null; // the open combo
    this.marker = { el: null, rect: new RectSpring({ stiffness: 700, damping: 34, epsilon: 0.05 }), alpha: new Spring(0, { stiffness: 300, damping: 30, epsilon: 0.003 }) };
    painters.set(stage, this);
    const comboOf = (el) => this.combos.get(el);
    stage.listen('input', (e) => {
      const c = comboOf(e.target);
      if (c && !c.picking) this.filter(c, true);
    });
    // A click, not the focus: that also comes from a press that turns into a scroll, from a
    // dialog that opens, from Tab. Typing and the arrow keys open the list too.
    stage.listen('click', (e) => {
      const c = comboOf(e.target);
      if (c && !c.open) this.filter(c, true);
    });
    stage.listen('focusout', (e) => {
      const c = comboOf(e.target);
      if (c?.open && !c.list.contains(e.relatedTarget) && !holds(c.list, c.input)) this.close(c);
    });
    stage.listen('keydown', (e) => {
      const c = comboOf(e.target);
      if (!c) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!c.open) this.filter(c, true);
        else this.move(c, e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Enter' && c.open && c.index >= 0) {
        e.preventDefault();
        this.pick(c, c.options[c.index]);
      } else if (e.key === 'Escape' && c.open) {
        e.preventDefault();
        this.close(c);
      }
    });
    const holds = listenPicks(stage, '.loom-listbox', (option) => {
      const c = [...this.combos.values()].find((x) => x.list.contains(option));
      if (c?.open) this.pick(c, option);
    }, (event) => {
      // The first floating frame can still have the previous source scale.
      // A press on the canvas itself uses the list's current layout coordinates.
      const c = this.active;
      if (!c?.floating) return;
      const { stage: inner, host } = floatOf(stage);
      if (!host.matches(':popover-open') || event.target.closest('loom-stage') !== inner) return;
      const [x, y] = inner.pointOf(event);
      const contains = (el) => {
        const [left, top, width, height] = inner.rectOf(el);
        return x >= left && x < left + width && y >= top && y < top + height;
      };
      if (contains(c.list)) return c.options.find(contains);
    });
    stage.listen('pointerover', (e) => {
      const option = e.target.closest?.('.loom-listbox [role=option]');
      const c = option && [...this.combos.values()].find((x) => x.list.contains(option));
      if (c) this.highlight(c, c.options.indexOf(option));
    });
    // A list that scrolls under the light: the light follows its option (and stops at the edges).
    stage.listen('scroll', (e) => {
      if (e.target.classList?.contains('loom-listbox')) painters.get(e.target.closest('loom-stage'))?.stage.wake();
    }, { capture: true, passive: true });
    this.sync();
  }
  sync() {
    for (const input of this.stage.source.querySelectorAll('input[list]')) {
      const datalist = input.list ?? document.getElementById(input.getAttribute('list'));
      if (!datalist) continue;
      // The browser's popup is not drawn into a canvas: the stage shows its own.
      input.dataset.loomList = input.getAttribute('list');
      input.removeAttribute('list');
      const list = createListElement('ul');
      list.className = 'loom-listbox';
      list.id = `loom-listbox-${++comboIds}`;
      list.setAttribute('role', 'listbox');
      list.hidden = true;
      (input.closest('label') ?? input).after(list);
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-expanded', 'false');
      input.setAttribute('aria-controls', list.id);
      input.autocomplete = 'off';
      this.combos.set(input, { input, datalist, list, options: [], index: -1, open: false, floating: false });
    }
    for (const [input, c] of this.combos) if (!input.isConnected) this.combos.delete(input) && c.list.remove();
  }
  filter(c, openIt) {
    const query = c.input.value.trim().toLowerCase();
    const values = [...c.datalist.options].map((o) => o.value).filter((v) => v.toLowerCase().includes(query) && v.toLowerCase() !== query);
    // Nothing to offer: fold the list as it is (its picture is what folds away).
    if (!values.length) {
      this.close(c);
      return;
    }
    c.list.replaceChildren(...values.map((value, i) => {
      const li = createListElement('li');
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.id = `${c.list.id}-${i}`;
      li.textContent = value;
      return li;
    }));
    c.options = [...c.list.children];
    c.index = -1;
    c.input.removeAttribute('aria-activedescendant');
    if (openIt && !c.open) this.open(c);
    // Over the page, the popover follows the list's new size.
    else if (c.open && c.floating) showOverlay(floatOf(this.stage).host, c.input, { matchWidth: true });
    this.painter(c).marker.alpha.set(0);
    this.painter(c).stage.wake();
  }
  /** The Combos that draws the light on a list: the one of the stage that holds it. */
  painter(c) {
    return painters.get(c.list.parentElement?.closest('loom-stage')) ?? this;
  }
  place(c) {
    // Under the field, as wide as it; above it when there is no room in the stage.
    const field = this.stage.rectOf(c.input);
    const parent = c.list.offsetParent ?? this.stage.source;
    const origin = parent.getBoundingClientRect();
    const box = c.input.getBoundingClientRect();
    const height = c.list.offsetHeight;
    const room = this.stage.source.getBoundingClientRect().height - (field[1] + field[3]);
    const above = height > room - 8 && field[1] > height + 8;
    Object.assign(c.list.style, {
      left: `${box.left - origin.left}px`,
      top: `${(above ? box.top - height - 4 : box.bottom + 4) - origin.top}px`,
      width: `${box.width}px`,
    });
  }
  open(c) {
    if (this.active && this.active !== c) this.close(this.active);
    c.open = true;
    this.active = c;
    this.stage.play('open');
    c.floating = !fitsUnder(this.stage, c.input, c.list, c.input.closest('label') ?? c.input);
    if (c.floating) {
      const { host } = floatList(this.stage, c.list);
      showOverlay(host, c.input, { matchWidth: true });
      // Measure only after showPopover. A hidden list has no layout box.
      holdListHeight(host, c.list, c.lastHeight);
      c.input.setAttribute('aria-expanded', 'true');
      return;
    }
    this.stage._change(c.list, () => {
      c.list.hidden = false;
      this.place(c);
      c.input.setAttribute('aria-expanded', 'true');
    }, 'unfold');
  }
  close(c) {
    if (!c.open) return;
    c.open = false;
    if (this.active === c) this.active = null;
    this.painter(c).marker.alpha.set(0);
    this.stage.play('close');
    if (c.floating) {
      c.lastHeight = c.list.offsetHeight;
      // The popover shuts, then hides; the list stays in it until then.
      hideOverlay(floatOf(this.stage).host);
      c.input.setAttribute('aria-expanded', 'false');
      c.input.removeAttribute('aria-activedescendant');
      return;
    }
    this.stage._change(c.list, () => {
      c.list.hidden = true;
      c.input.setAttribute('aria-expanded', 'false');
      c.input.removeAttribute('aria-activedescendant');
    }, 'fold');
  }
  /** Lights an option; `reveal` (keys) scrolls the list to it, a pointer does not. */
  highlight(c, index, reveal = false) {
    const option = c.options[index];
    if (!option || !c.open || c.index === index) return;
    c.options[c.index]?.setAttribute('aria-selected', 'false');
    option.setAttribute('aria-selected', 'true');
    c.index = index;
    c.input.setAttribute('aria-activedescendant', option.id);
    if (reveal) revealOption(c.list, option);
    const painter = this.painter(c);
    const m = painter.marker;
    const to = painter.stage.rectOf(option);
    if (m.alpha.x < 0.05 || m.el?.parentElement !== c.list) m.rect.snap(to);
    m.rect.set(to);
    m.alpha.set(1);
    m.el = option;
    this.stage.play('hover');
    painter.stage.wake();
  }
  move(c, by) {
    const n = c.options.length;
    if (n) this.highlight(c, (c.index + by + n) % n, true);
  }
  pick(c, option) {
    this.close(c);
    c.picking = true;
    c.input.value = option.textContent;
    c.input.dispatchEvent(new Event('input', { bubbles: true }));
    c.input.dispatchEvent(new Event('change', { bubbles: true }));
    c.picking = false;
    this.stage.play('select');
  }
  /** Its list over the page is on its way open or shut (see Stage.atRest). */
  get moving() {
    return floatMoves(this.stage);
  }
  step(now, dt) {
    if (this.marker.el?.isConnected && this.marker.alpha.target > 0) this.marker.rect.set(this.stage.rectOf(this.marker.el));
    return this.marker.rect.step(dt) | this.marker.alpha.step(dt);
  }
  emit(scene) {
    const m = this.marker;
    if (m.alpha.x < 0.003 || !this.stage.visible(m.el)) return;
    // Only the part inside the list, which may scroll.
    const list = m.el.closest('.loom-listbox');
    const rect = list ? insideList(this.stage, list, m.rect.rect) : m.rect.rect;
    if (rect) this.stage.draw('option', scene, { el: m.el, rect, alpha: m.alpha.x, motion: m.rect });
  }
}
