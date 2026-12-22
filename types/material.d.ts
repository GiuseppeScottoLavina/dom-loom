// dom-loom/material: light, heat, ink and holographic layers (see docs/material-engines.md).
// Markup: [emissive="#rrggbb"], [heat], [ink="#rrggbb"], [hologram] with [depth] children.

export interface ScorchOptions {
  /** Where the hit lands along the element, as a fraction of its width. Defaults to 0.5. */
  at?: number;
  /** How hard: 1 is a hard hit. Heat adds up to 2. Defaults to 1. */
  amount?: number;
  /** The share of the heat that goes over the whole element (the filled part of a meter or a
   * progress bar), so that it warms as hits come close together. Defaults to 0.45. */
  whole?: number;
}

/** Heats an element of a stage, a bar above all. A visual effect only. Returns false when
 * effects are unavailable (no WebGPU, reduced motion, not in a stage). */
export declare function scorch(el: Element, options?: ScorchOptions): boolean;
