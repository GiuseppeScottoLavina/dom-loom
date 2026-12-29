export interface TransferOptions {
  /** Milliseconds, clamped to 120–3000. Defaults to 720. */
  duration?: number;
  /**
   * Milliseconds before it leaves, for flights one after the other. To another stage or to the page
   * only. Until it leaves its destination may be out of sight.
   */
  delay?: number;
  signal?: AbortSignal;
}

/**
 * Flies the text, the icons and the edges of an element of a stage to another element: of the same
 * stage, of another one, or of the page. Outside the source's stage it flies over the page and its
 * dialogs, and goes on when the source's own dialog shuts. A destination that is assembling (one
 * just added and marked `removable`, or given to `stage.reveal()`) waits for it to land.
 * Resolves true on completion, false on cancellation, when the destination is out of sight or when
 * effects are unavailable.
 */
export declare function transfer(from: Element, to: Element, options?: TransferOptions): Promise<boolean>;
