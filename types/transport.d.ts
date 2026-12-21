export interface TransferOptions {
  /** Milliseconds, clamped to 120–3000. Defaults to 720. */
  duration?: number;
  signal?: AbortSignal;
  /** 'stretch' (default) maps the source box onto the destination box. 'height' scales it
   * uniformly to the destination's height from its start edge: use it for a line of text. */
  fit?: 'stretch' | 'height';
}

/** Resolves true on completion, false on cancellation or when effects are unavailable. */
export declare function transfer(from: Element, to: Element, options?: TransferOptions): Promise<boolean>;
