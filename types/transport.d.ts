export interface TransferOptions {
  /** Milliseconds, clamped to 120–3000. Defaults to 720. */
  duration?: number;
  signal?: AbortSignal;
}

/** Resolves true on completion, false on cancellation or when effects are unavailable. */
export declare function transfer(from: Element, to: Element, options?: TransferOptions): Promise<boolean>;
