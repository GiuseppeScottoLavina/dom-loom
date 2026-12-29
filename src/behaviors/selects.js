import { createListElement } from '../core/list-elements.js';
import { RectSpring, Spring } from '../core/spring.js';
import { fitsUnder, floatList, floatMoves, floatOf, insideList, listenPicks, revealOption, roomUnder } from './float.js';
import { hideOverlay, showOverlay } from './overlays.js';

let selectIds = 0;

/** Each stage's Selects: the one whose stage holds a list draws its light. */
const painters = new WeakMap();

/** An option's height in the default skin, to guess a list's height before it opens. */
const OPTION_GUESS = 38;

/**
 * <select> (one value, no size): a pointer opens a listbox under it instead of the
 * browser's popup, which a canvas cannot draw: a mouse as it presses, a finger as it lifts
 * (it may be about to scroll). The list opens inside the stage when it
 * fits under the select; otherwise it opens over the page, in the top layer: a popover
 * with an overlay stage of its own, anchored to the select (above it when there is no
 * room below), which opens and shuts with motion. Either way the page does not move.
 * On touch browsers the focusable combobox is separate from the native form control
 * so keyboard-accessory navigation cannot invoke the OS picker. Desktop uses native
 * keyboard navigation until the stage list opens.
 */
export class Selects {
  constructor(stage) {
    this.stage = stage;
    this.lists = new Map();
    this.active = null;
    this.marker = { el: null, rect: new RectSpring({ stiffness: 700, damping: 34, epsilon: 0.05 }), alpha: new Spring(0, { stiffness: 300, damping: 30, epsilon: 0.003 }) };
    painters.set(stage, this);
    this.proxies = new Map();
    this.resize = null;
    this.attributes = null;
    const own = (el) => this.lists.get(el) ?? this.proxies.get(el);
    const controlOf = (e) => e.target.closest?.('select, [data-loom-select-trigger]');
    // The select whose list a press has just opened or closed: its click does nothing more.
    let pressed = null;
    // The one a finger is on: its click opens or closes the list.
    let touched = null;
    stage.listen('pointerdown', () => { pressed = touched = null; }, { capture: true });
    stage.listen('click', (e) => {
      const control = controlOf(e);
      const s = own(control) ?? own(e.target.closest?.('label')?.control);
      if (!s || (!s.trigger && touched !== s) || (control && pressed === s) || s.select.matches(':disabled')) return;
      e.preventDefault();
      (s.trigger ?? s.select).focus({ preventScroll: true });
      if (s.open) this.close(s);
      else this.open(s);
    });
    stage.listenGlobal('resize', () => this.sync());
    stage.listen('change', e => { const s = own(e.target); if (s?.trigger) this.syncTrigger(s); });
    stage.listen('input', e => { const s = own(e.target); if (s?.trigger) this.syncTrigger(s); });
    stage.listen('invalid', e => {
      const s = own(e.target);
      if (!s?.trigger) return;
      e.preventDefault();
      s.trigger.setAttribute('aria-invalid', 'true');
      s.trigger.focus();
    }, { capture: true });
    // A list in the popover is outside the stage's content, but its events bubble here.
    const listOf = (option) => [...this.lists.values()].find((x) => x.list.contains(option));
    stage.listen('pointerdown', (e) => {
      const s = own(controlOf(e));
      const select = s?.select;
      if (!s || e.button !== 0 || select.matches(':disabled') || e.defaultPrevented) return;
      // A finger may be about to scroll the page: its list waits for the click, which a scroll cancels.
      if (e.pointerType !== 'mouse') {
        touched = s;
        return;
      }
      pressed = s;
      // The browser's popup would open on this press: the stage's list opens instead.
      e.preventDefault();
      (s.trigger ?? select).focus({ preventScroll: true });
      if (s.open) this.close(s);
      else this.open(s);
    });
    // WebKit can activate the control on release independently of pointerdown. A touchend is not
    // cancelled: no click would follow it.
    const preventPicker = (e) => {
      const s = own(controlOf(e));
      if (s && !s.select.matches(':disabled')) e.preventDefault();
    };
    stage.listen('mousedown', (e) => {
      if (e.button === 0) preventPicker(e);
    });
    stage.listen('click', (e) => {
      if (e.detail > 0) preventPicker(e);
    });
    // A tap outside the active control must dismiss the list even without a focus change.
    // Let the outside target receive its click before changing inline layout.
    const dismissOutside = (e) => {
      const s = this.active;
      if (s && !s.select.contains(e.target) && !s.trigger?.contains(e.target) && !s.list.contains(e.target)) this.close(s);
    };
    stage.listenGlobal('click', dismissOutside);
    // The mouse opens another stage's list as it presses: this one shuts then, not at the click.
    stage.listenGlobal('pointerdown', (e) => {
      if (this.active && e.pointerType === 'mouse' && controlOf(e)) dismissOutside(e);
    }, { capture: true });
    // A pointer over a select whose list will open over the page: its popover gets ready.
    stage.listen('pointerover', (e) => {
      const s = own(controlOf(e));
      if (s && !roomUnder(stage, s.select, s.select.options.length * OPTION_GUESS + 10)) floatOf(stage);
    });
    stage.listen('keydown', (e) => {
      const s = own(e.target);
      if (!s || s.select.matches(':disabled')) return;
      if (!s.open) {
        if (s.trigger && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
          e.preventDefault();
          this.open(s);
        }
        return;
      }
      const n = s.options.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const direction = e.key === 'ArrowDown' ? 1 : -1;
        for (let i = 1; i <= n; i++) {
          const index = (s.index + direction * i + n) % n;
          if (s.options[index].getAttribute('aria-disabled') !== 'true') {
            this.highlight(s, index, true);
            break;
          }
        }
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
      if (s?.open && !s.list.contains(e.relatedTarget) && !holds(s.list, s.trigger ?? s.select)) this.close(s);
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
    const known = [...this.lists.values()].filter((s) => s.trigger);
    for (const select of this.stage.source.querySelectorAll('select:not([multiple])')) {
      if (this.lists.has(select) || select.size > 1 || select.closest('loom-stage') !== this.stage) continue;
      const list = createListElement('ul');
      list.className = 'loom-listbox';
      list.id = `loom-select-${++selectIds}`;
      list.dataset.forSelect = '';
      // Desktop keyboard and screen-reader activation uses the native select;
      // the touch trigger exposes this list when it is created.
      list.setAttribute('aria-hidden', 'true');
      list.hidden = true;
      (select.closest('label') ?? select).after(list);
      const s = { select, list, options: [], index: -1, open: false, floating: false };
      this.lists.set(select, s);
      // Touch browsers can open the OS picker when their keyboard accessory
      // navigates to a select, without dispatching a cancelable pointer event.
      // Keep the select as the form value and give focus to a separate control.
      if (navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches) this.createTrigger(s);
    }
    for (const [select, s] of this.lists) {
      if (!this.stage.source.contains(select) || select.closest('loom-stage') !== this.stage || select.multiple || select.size > 1) {
        this.close(s);
        this.lists.delete(select);
        s.list.remove();
        if (s.trigger) {
          this.removeTrigger(s);
        }
      }
    }
    const still = known.filter((s) => this.lists.get(s.select) === s);
    for (const s of still) this.describeTrigger(s);
    this.placeTriggers(still);
  }
  createTrigger(s) {
    if (s.select.inert) return;
    const trigger = document.createElement('span');
    trigger.dataset.loomSelectTrigger = '';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', s.list.id);
    // A box of a known size, out of sight until it is over its select (see placeTriggers).
    Object.assign(trigger.style, { left: '0px', top: '0px', width: '10px', height: '10px', visibility: 'hidden' });
    s.trigger = trigger;
    this.proxies.set(trigger, s);
    s.select.after(trigger);
    s.select.inert = true;
    if (!this.resize) {
      this.resize = new ResizeObserver(() => this.sync());
      this.resize.observe(this.stage.source);
      this.attributes = new MutationObserver(records => {
        if (records.some(({ target }) => target.matches('select, option, optgroup, fieldset'))) this.sync();
      });
      this.attributes.observe(this.stage.source, {
        subtree: true, attributes: true,
        attributeFilter: ['disabled', 'aria-label', 'aria-labelledby', 'tabindex', 'selected', 'required']
      });
    }
    // It is told of the select's size right after the layout of this frame, before the paint: the
    // trigger gets its place then, and no layout has to be done here.
    this.resize.observe(s.select);
    s.list.removeAttribute('aria-hidden');
    s.list.setAttribute('role', 'listbox');
    this.describeTrigger(s);
  }
  removeTrigger(s) {
    this.resize.unobserve(s.select);
    this.proxies.delete(s.trigger);
    s.trigger.remove();
    s.select.inert = false;
  }
  dispose() {
    this.resize?.disconnect();
    this.attributes?.disconnect();
    for (const s of this.lists.values()) {
      if (s.trigger) this.removeTrigger(s);
      s.list.remove();
    }
    this.lists.clear();
  }
  syncTrigger(s) {
    this.describeTrigger(s);
    this.placeTriggers([s]);
  }
  /** What a trigger says of its select. */
  describeTrigger({ select, trigger }) {
    const say = (name, value) => {
      if (trigger.getAttribute(name) !== value) trigger.setAttribute(name, value);
    };
    const disabled = select.matches(':disabled');
    const tabIndex = disabled ? -1 : select.tabIndex;
    if (trigger.tabIndex !== tabIndex) trigger.tabIndex = tabIndex;
    say('aria-disabled', String(disabled));
    say('aria-required', String(select.required));
    if (select.validity.valid) trigger.removeAttribute('aria-invalid');
    const labelledBy = select.getAttribute('aria-labelledby');
    const label = labelledBy?.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ') ||
      select.getAttribute('aria-label') || [...select.labels].map(label => {
        const copy = label.cloneNode(true);
        copy.querySelectorAll('select, [data-loom-select-trigger], .loom-listbox, [aria-hidden=true]').forEach(node => node.remove());
        return copy.textContent.trim();
      }).join(' ');
    const value = select.selectedOptions[0]?.label ?? '';
    say('aria-label', [label, value].filter(Boolean).join(', '));
  }
  /**
   * Puts each trigger over its select. All of them are measured, then all are moved: one at a time,
   * each had the browser lay the page out again. A native select and an absolutely positioned
   * sibling can have different offset parents (notably a table cell in WebKit): the trigger moves
   * by how far its box is from the select's.
   */
  placeTriggers(list) {
    const places = list.map(({ select, trigger }) => {
      const width = select.offsetWidth;
      const height = select.offsetHeight;
      if (!width || !height) return { visibility: 'hidden' };
      const box = select.getBoundingClientRect();
      const at = trigger.getBoundingClientRect();
      const now = (name) => parseFloat(trigger.style[name]) || 0;
      const move = (name, by, size) => {
        const to = now(name) + by / (size || 1);
        return Math.abs(to - now(name)) < 0.02 ? trigger.style[name] : `${to}px`;
      };
      return {
        left: move('left', box.left - at.left, at.width / trigger.offsetWidth),
        top: move('top', box.top - at.top, at.height / trigger.offsetHeight),
        width: `${width}px`, height: `${height}px`, visibility: getComputedStyle(select).visibility,
      };
    });
    this.placeAfter(list);
    places.forEach((place, i) => {
      const { style } = list[i].trigger;
      for (const [name, value] of Object.entries(place)) if (style[name] !== value) style[name] = value;
    });
  }
  /**
   * While an element around a select has a transform or a filter (a row that comes in), the trigger's
   * place counts from that element, and from another one when it is over: it is placed again then.
   */
  placeAfter(list) {
    const moving = this.stage.source.getAnimations?.({ subtree: true }).filter((a) => a.playState === 'running' && a.effect.getComputedTiming().endTime !== Infinity);
    if (!moving?.length) return;
    for (const s of list) {
      const around = moving.filter(({ effect: { target } }) => target !== s.select && target?.contains(s.select));
      if (!around.length || s.settling) continue;
      s.settling = true;
      void Promise.allSettled(around.map((a) => a.finished)).then(() => {
        s.settling = false;
        if (s.trigger?.isConnected) this.placeTriggers([s]);
      });
    }
  }
  render(s) {
    s.list.replaceChildren(...[...s.select.options].map((o) => {
      const li = createListElement('li');
      li.setAttribute('role', 'option');
      li.textContent = o.label;
      li.dataset.value = o.value;
      li.id = `${s.list.id}-option-${o.index}`;
      if (o.disabled || o.closest('optgroup')?.disabled) li.setAttribute('aria-disabled', 'true');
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
    if (s.trigger) this.syncTrigger(s);
    s.trigger?.setAttribute('aria-expanded', 'true');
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
    s.trigger?.setAttribute('aria-expanded', 'false');
    s.trigger?.removeAttribute('aria-activedescendant');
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
    s.trigger?.setAttribute('aria-activedescendant', option.id);
    if (reveal) revealOption(s.list, option);
    const painter = this.painter(s);
    const m = painter.marker;
    // Without the GPU nothing draws the marker: the style sheet lights the option.
    if (!painter.stage.gpu) {
      s.list.querySelector('[data-loom-active]')?.removeAttribute('data-loom-active');
      option.setAttribute('data-loom-active', '');
    }
    const to = painter.stage.rectOf(option);
    if (m.alpha.x < 0.05 || m.el?.parentElement !== s.list) m.rect.snap(to);
    m.rect.set(to);
    m.alpha.set(1);
    m.el = option;
    painter.stage.wake();
  }
  pick(s, option) {
    // A list that shuts is still seen for a moment: it has given its value.
    if (!s.open || !option || option.getAttribute('aria-disabled') === 'true') return;
    const changed = s.select.value !== option.dataset.value;
    s.select.value = option.dataset.value;
    this.close(s);
    if (changed) {
      s.select.dispatchEvent(new Event('input', { bubbles: true }));
      s.select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (s.trigger) this.syncTrigger(s);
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
