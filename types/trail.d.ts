export interface TrailOptions {
  /** Any CSS colour, `var(--name)` too. Defaults to the light of the skin (`--loom-holo`). */
  color?: string;
  /** Milliseconds until the light lands, clamped to 200–3000. Defaults to 700. Its tail goes out after that. */
  duration?: number;
  /** Milliseconds before it leaves. */
  delay?: number;
  signal?: AbortSignal;
}

/**
 * A streak of light from one element to another: of any stage, of a dialog that shuts, or of the
 * plain page. It is drawn over the page and its dialogs, takes no press and leaves nothing behind.
 * A destination that is assembling (one just added and marked `removable`, or given to
 * `stage.reveal()`) waits for it to land.
 * Resolves true when it lands. Resolves false, mostly at once, when there is no light to see: no
 * WebGPU, reduced motion, either element out of sight, or an abort. Do what follows in both cases.
 */
export declare function trail(from: Element, to: Element, options?: TrailOptions): Promise<boolean>;
