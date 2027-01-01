export interface SplashOptions {
  /** Where it falls: the middle of an element, or [x, y] in the window. Defaults to the middle of the one it falls on. */
  at?: Element | [x: number, y: number];
  /** 0.1–2, defaults to 1. */
  strength?: number;
  /** The light on the rings: any CSS colour, `var(--name)` too. Defaults to the light of the skin (`--loom-holo`). */
  color?: string;
}

/**
 * A drop falls on what an element of a stage shows: rings run out from there, bend the picture and
 * catch light. An element with `fluid` swirls too, and the layers of a `[vessel]` rock. A click still
 * lands on what is shown under the pointer.
 * Resolves true when the water is calm again, false without effects (no WebGPU, reduced motion) or
 * when the element goes out of the page.
 */
export declare function splash(element: Element, options?: SplashOptions): Promise<boolean>;
