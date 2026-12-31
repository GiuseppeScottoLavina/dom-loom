/**
 * What a view must not have while Chrome holds its page stage alone, with a view transition of the
 * element (see #activatePage in stage.js). HTML drawn in a canvas inside such an element has two faults
 * in Chrome 159: a clip-path wipes out what comes before it in the picture, or takes the tab down where
 * something around it has an opacity or a filter; and so does a mix-blend-mode. An element that is clipped and has
 * an opacity of its own is drawn as it should. Where the document is held there is neither.
 */
const PSEUDO = /::[\w-]+(\([^()]*\))?/g;
const MANY = 1000; // elements to look at one by one: more take a phone longer than holding the document costs it
const known = new WeakMap(); // a style sheet -> { length, found }

/** The selectors of the elements that a style sheet clips or blends; null where the page may not read it. */
function selectorsOf(sheet) {
  let rules;
  try {
    rules = sheet.cssRules;
  } catch {
    return null;
  }
  let kept = known.get(sheet);
  if (kept?.length !== rules.length) known.set(sheet, (kept = { length: rules.length, found: search(rules, '') }));
  return kept.found;
}

function search(rules, parent) {
  const found = [];
  for (const rule of rules) {
    let selector = parent;
    if (rule.selectorText) selector = parent ? rule.selectorText.replace(/&/g, `:is(${parent})`) : rule.selectorText;
    const { style } = rule;
    if (selector && style && (style.clipPath || style.mixBlendMode)) {
      // An element for its ::before: `a::before` is a, `a > ::before` is a > *.
      found.push(selector.replace(/(^|[\s>+~,(])(?=::)/g, '$1*').replace(PSEUDO, ''));
    }
    if (rule.styleSheet) found.push(...(selectorsOf(rule.styleSheet) ?? ['*']));
    else if (rule.cssRules?.length) found.push(...search(rule.cssRules, selector));
  }
  return found;
}

const clipped = (css) => css.clipPath !== 'none';
const blended = (css) => css.mixBlendMode !== 'normal';
const layered = (el, css) => css.opacity !== '1' || css.filter !== 'none' || css.backdropFilter !== 'none' || css.maskImage !== 'none'
  || css.viewTransitionName !== 'none' || el.getAnimations().length > 0;

/** The elements of a view that may be clipped or blended: all of them, where a style sheet cannot be read. */
function suspects(source) {
  const selectors = new Set(['[style*="clip-path"]', '[style*="mix-blend-mode"]', '[clip-path]']);
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    for (const selector of selectorsOf(sheet) ?? ['*']) selectors.add(selector);
  }
  try {
    return [...source.querySelectorAll(selectors.has('*') ? '*' : [...selectors].join())];
  } catch {
    return [...source.querySelectorAll('*')];
  }
}

/** The elements whose clip-path is in motion, and whether a blend mode is: by a script, a CSS animation or a transition. */
function motions(source) {
  const clips = new Map();
  let blends = false;
  for (const { effect } of source.getAnimations({ subtree: true })) {
    for (const frame of effect?.getKeyframes?.() ?? []) {
      if ('clipPath' in frame) clips.set(effect.target, clips.get(effect.target) || Boolean(effect.pseudoElement));
      if ('mixBlendMode' in frame) blends = true;
    }
  }
  return { clips, blends };
}

/**
 * Whether the stage of `source` can be held alone: the elements to give an opacity of their own
 * meanwhile, or null where the document is to be held.
 */
export function clipsIn(source) {
  const clips = [];
  const moving = motions(source);
  const all = new Set([...suspects(source), ...moving.clips.keys()]);
  if (moving.blends || all.size > MANY) return null;
  for (const el of all) {
    if (!el.checkVisibility()) continue;
    const css = getComputedStyle(el);
    const ends = ['::before', '::after'].map((end) => getComputedStyle(el, end)).filter((end) => end.content !== 'none');
    if (blended(css) || ends.some(blended)) return null;
    const end = ends.some(clipped) || moving.clips.get(el);
    if (!end && !clipped(css) && !moving.clips.has(el)) continue;
    const home = el.closest('.loom-source');
    let around = end ? el : el.parentElement;
    while (home.contains(around) && !layered(around, getComputedStyle(around))) around = around.parentElement;
    const inside = home.contains(around);
    // In a stage of the view, which keeps its picture meanwhile, only what is around it can do harm.
    if (home !== source && !inside) continue;
    // An opacity of its own does not help a ::before, which cannot be given one, nor a part of an SVG in a faded one.
    if (end || (inside && el.ownerSVGElement)) return null;
    if (css.opacity === '1') clips.push(el);
  }
  return clips;
}
