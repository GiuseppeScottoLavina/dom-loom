import { createListElement } from '../core/list-elements.js';
import { RectSpring, Spring } from '../core/spring.js';
import { fitsUnder, floatList, floatOf, insideList, listenPicks, revealOption, roomUnder } from './float.js';
import { hideOverlay, showOverlay } from './overlays.js';

let selectIds = 0;

/** Each stage's Selects: the one whose stage holds a list draws its light. */
const painters = new WeakMap();

/** An option's height in the default skin, to guess a list's height before it opens. */
const OPTION_GUESS = 38;

/**
 * <select> (one value, no size): a pointer opens a listbox under it instead of the
 * browser's popup, which a canvas cannot draw. The list opens inside the stage when it
 * fits under the select; otherwise it opens over the page, in the top layer: a popover
 * with an overlay stage of its own, anchored to the select (above it when there is no
 * room below), which opens and shuts with motion. Either way the page does not move.
 * The keyboard and screen readers keep the select's own behaviour and popup, which are
 * fully accessible; while the stage's list is open, the arrow keys, Enter and Escape
 * drive it.
 */
export class Selects {
  constructor(stage) {
    this.stage = stage;
    this.lists = new Map();
    this.active = null;
    this.marker = { el: null, rect: new RectSpring({ stiffness: 700, damping: 34, epsilon: 0.05 }), alpha: new Spring(0, { stiffness: 300, damping: 30, epsilon: 0.003 }) };
    painters.set(stage, this);
    const own = (el) => this.lists.get(el);
    // A list in the popover is outside the stage's content, but its events bubble here.
    const listOf = (option) => [...this.lists.values()].find((x) => x.list.contains(option));
    stage.listen('pointerdown', (e) => {
      const select = e.target.closest?.('select');
      const s = own(select);
      if (!s || e.button !== 0 || select.matches(':disabled') || e.defaultPrevented) return;
      // The browser's popup would open on this press: the stage's list opens instead.
      e.preventDefault();
      // Focusing a select inside a touch gesture can present the system picker
      // even when pointerdown was cancelled. Keep desktop keyboard navigation.
      if (e.pointerType === 'mouse') select.focus({ preventScroll: true });
      else if (document.activeElement !== select) document.activeElement?.blur?.();
      if (s.open) this.close(s);
      else this.open(s);
    });
    // WebKit can activate the control on release independently of pointerdown.
    // Leave keyboard and assistive activation (detail zero) native.
    const preventPicker = (e) => {
      const select = e.target.closest?.('select');
      if (own(select) && !select.matches(':disabled')) e.preventDefault();
    };
    stage.listen('touchend', preventPicker, { passive: false });
    stage.listen('mousedown', (e) => {
      if (e.button === 0) preventPicker(e);
    });
    stage.listen('click', (e) => {
      if (e.detail > 0) preventPicker(e);
    });
    // Touch opens without focus, so focusout alone cannot dismiss the list.
    // Let the outside target receive its click before changing inline layout.
    const dismissOutside = (e) => {
      const s = this.active;
      if (s && !s.select.contains(e.target) && !s.list.contains(e.target)) this.close(s);
    };
    stage.listenGlobal('click', dismissOutside);
    // Another stage's touch select consumes touchend and generates no click.
    stage.listenGlobal('pointerdown', (e) => {
      if (this.active && e.target.closest?.('select')) dismissOutside(e);
    }, { capture: true });
    // A pointer over a select whose list will open over the page: its popover gets ready.
    stage.listen('pointerover', (e) => {
      const s = own(e.target.closest?.('select'));
      if (s && !roomUnder(stage, s.select, s.select.options.length * OPTION_GUESS + 10)) floatOf(stage);
    });
    stage.listen('keydown', (e) => {
      const s = own(e.target);
      if (!s?.open) return;
      const n = s.options.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.highlight(s, (s.index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n, true);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.pick(s, s.options[s.index]);
      } else if (e.key === 'Escape' || e.key === 'Tab') {
        if (e.key === 'Escape') e.preventDefault();
        this.close(s);
      }
    });
    stage.listen('focusout', (e) => {
      const s = own(e.target);
      if (s?.open && !s.list.contains(e.relatedTarget) && !holds(s.list, s.select)) this.close(s);
    });
    const holds = listenPicks(stage, '.loom-listbox[data-for-select]', (option) => {
      const s = listOf(option);
      if (s && option.getAttribute('aria-disabled') !== 'true') this.pick(s, option);
    });
    stage.listen('pointerover', (e) => {
      const option = e.target.closest?.('.loom-listbox[data-for-select] [role=option]');
      const s = option && listOf(option);
      if (s) this.highlight(s, s.options.indexOf(option));
    });
    // A list that scrolls under the light: the light follows its option (and stops at the edges).
    stage.listen('scroll', (e) => {
      if (e.target.classList?.contains('loom-listbox')) painters.get(e.target.closest('loom-stage'))?.stage.wake();
    }, { capture: true, passive: true });
    this.sync();
  }
  sync() {
    for (const select of this.stage.source.querySelectorAll('select:not([multiple])')) {
      if (this.lists.has(select) || select.size > 1) continue;
      const list = createListElement('ul');
      list.className = 'loom-listbox';
      list.id = `loom-select-${++selectIds}`;
      list.dataset.forSelect = '';
      // The keyboard and screen readers use the select itself: this list is the pointer's.
      list.setAttribute('aria-hidden', 'true');
      list.hidden = true;
      (select.closest('label') ?? select).after(list);
      this.lists.set(select, { select, list, options: [], index: -1, open: false, floating: false });
    }
    for (const [select, s] of this.lists) if (!select.isConnected) this.lists.delete(select) && s.list.remove();
  }
  render(s) {
    s.list.replaceChildren(...[...s.select.options].map((o) => {
      const li = createListElement('li');
      li.setAttribute('role', 'option');
      li.textContent = o.label;
      li.dataset.value = o.value;
      if (o.disabled) li.setAttribute('aria-disabled', 'true');
      if (o.selected) li.setAttribute('aria-selected', 'true');
      return li;
    }));
    s.options = [...s.list.children];
    s.index = s.select.selectedIndex;
  }
  /** The Selects that draws the light on a list: the one of the stage that holds it. */
  painter(s) {
    return painters.get(s.list.parentElement?.closest('loom-stage')) ?? this;
  }
  place(s) {
    const parent = s.list.offsetParent ?? this.stage.source;
    const origin = parent.getBoundingClientRect();
    const box = s.select.getBoundingClientRect();
    const height = s.list.offsetHeight;
    const room = this.stage.source.getBoundingClientRect().bottom - box.bottom;
    const above = height > room - 8 && box.top - this.stage.source.getBoundingClientRect().top > height + 8;
    Object.assign(s.list.style, {
      left: `${box.left - origin.left}px`,
      top: `${(above ? box.top - height - 4 : box.bottom + 4) - origin.top}px`,
      width: `${box.width}px`,
    });
  }
  open(s) {
    if (this.active && this.active !== s) this.close(this.active);
    s.open = true;
    this.active = s;
    this.render(s);
    this.stage.play('open');
    s.floating = !fitsUnder(this.stage, s.select, s.list, s.select.closest('label') ?? s.select);
    if (!s.floating) {
      this.stage._change(s.list, () => {
        s.list.hidden = false;
        this.place(s);
      }, 'unfold').then(() => this.highlight(s, s.index, true));
      return;
    }
    showOverlay(floatList(this.stage, s.list).host, s.select, { matchWidth: true });
    requestAnimationFrame(() => this.highlight(s, s.index, true));
  }
  close(s) {
    if (!s.open) return;
    s.open = false;
    if (this.active === s) this.active = null;
    this.painter(s).marker.alpha.set(0);
    this.stage.play('close');
    // Over the page: the popover shuts, then hides (the list stays in it until then).
    if (s.floating) {
      hideOverlay(floatOf(this.stage).host);
      return;
    }
    this.stage._change(s.list, () => {
      s.list.hidden = true;
    }, 'fold');
  }
  /** Lights an option; `reveal` (keys, opening) scrolls the list to it, a pointer does not. */
  highlight(s, index, reveal = false) {
    const option = s.options[index];
    if (!option || !s.open) return;
    s.index = index;
    if (reveal) revealOption(s.list, option);
    const painter = this.painter(s);
    const m = painter.marker;
    const to = painter.stage.rectOf(option);
    if (m.alpha.x < 0.05 || m.el?.parentElement !== s.list) m.rect.snap(to);
    m.rect.set(to);
    m.alpha.set(1);
    m.el = option;
    painter.stage.wake();
  }
  pick(s, option) {
    if (!option) return;
    const changed = s.select.value !== option.dataset.value;
    s.select.value = option.dataset.value;
    this.close(s);
    if (changed) {
      s.select.dispatchEvent(new Event('input', { bubbles: true }));
      s.select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    this.stage.play('select');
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
