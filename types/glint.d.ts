export interface GlintOptions {
  /** Any CSS colour, `var(--name)` too. Defaults to the light of the skin (`--loom-holo`). */
  color?: string;
  /** Where the light goes. Defaults to 'right'. */
  direction?: 'right' | 'left' | 'up' | 'down';
  /** Milliseconds of the pass, clamped to 120–3000. Defaults to 560. */
  duration?: number;
  /** Milliseconds before it starts: a growing one makes a wave over many rows. */
  delay?: number;
  /** The part of the element it crosses, 0–1. Defaults to 1. */
  cover?: number;
}

/**
 * One pass of light over what an element of a stage shows: letters, bars and edges catch it, the
 * ground hardly does. Nothing moves and no text is covered. Asked for again while it runs, the pass
 * goes to its end and one more follows, with the last options given.
 * Resolves true when the pass is over, false without effects (no WebGPU, reduced motion) or when
 * the element goes out of the page.
 */
export declare function glint(element: Element, options?: GlintOptions): Promise<boolean>;
