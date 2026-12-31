import type { ForwardRefExoticComponent, HTMLAttributes, ReactNode, RefAttributes, RefObject } from 'react';
import type { DiscardOptions, LoomStage as LoomStageElement, TransitionOptions } from './index.js';

export interface LoomStageProps extends HTMLAttributes<LoomStageElement> {
  skin?: string;
  'glass-for'?: string;
  sound?: boolean;
  haptics?: boolean;
  static?: boolean;
  loading?: 'eager' | 'lazy';
  /** Around an app's main view: plain HTML at rest, drawn only for its transitions (transition()). */
  page?: boolean;
  /** On a page stage: the canvas pixels per CSS pixel of its transitions (default 1 on the polyfill, the screen's density on a browser's own HTML-in-Canvas). */
  'transition-dpr'?: number | string;
  /** No panel (background, padding, frame): the page shows through. For a stage around a layout element, or a page's toasts. */
  bare?: boolean;
  /** The parent sets the stage's height (a stretched flex or grid item), and the content takes all of it. */
  fill?: boolean;
  /** Room around the content for what the stage draws past its controls (the reticle), without moving the layout: true for both axes, or one of them. */
  bleed?: boolean | 'inline' | 'block';
  /** 'none': the stage starts without the boot sweep. */
  boot?: 'none';
  /** The most frames a second the stage draws, to spare the GPU and the battery (default: the nearest `fps` around it, or the display's rate). */
  fps?: number;
  /** A stage inside a dialog or a popover: transparent; the value is the edge it opens from. */
  overlay?: boolean | 'center' | 'left' | 'right' | 'top' | 'bottom' | 'zoom';
  onFallback?: (error: unknown) => void;
  onReady?: (renderer: 'webgpu' | 'dom') => void;
  children?: ReactNode;
}

export declare const LoomStage: ForwardRefExoticComponent<LoomStageProps & RefAttributes<LoomStageElement>>;
export declare function useLoomEvent<E extends Event = CustomEvent>(ref: RefObject<LoomStageElement | null>, type: string, handler: ((event: E) => void) | null | undefined): void;
export declare function useLoomTransition(ref: RefObject<LoomStageElement | null>): (update: () => void, options?: TransitionOptions) => Promise<void>;
export declare function useLoomDiscard(ref: RefObject<LoomStageElement | null>): (el: Element, update: () => void, options?: DiscardOptions) => Promise<void>;

/** The attributes DomLoom reads on ordinary elements. In JSX, write them as strings: sortable="". */
interface DomLoomAttributes {
  hold?: string;
  sortable?: '' | 'sortable';
  nosort?: '' | 'nosort';
  /** On a text field or a textarea: each character typed tears and settles into its letter. */
  keystroke?: 'glitch';
  /** 'row': removable, but not drawn as a chip. */
  removable?: '' | 'removable' | 'row';
  rating?: '' | 'rating';
  interval?: '' | 'interval';
  /** 'viewport': a page's toasts, at the bottom of the viewport (in a bare stage of their own). */
  toasts?: '' | 'toasts' | 'viewport';
  dropzone?: '' | 'dropzone';
  badge?: '' | 'badge';
  tilt?: '' | 'tilt';
  carousel?: '' | 'carousel';
  loupe?: string;
  'loupe-size'?: string;
  magnetic?: string;
  glass?: string;
  'glass-thickness'?: string;
  portal?: string;
  /** How much larger a portal shows its target, around its focus ('2.5'). */
  'portal-zoom'?: number | string;
  /** A selector inside the target: the element a zoomed portal centres on. */
  'portal-focus'?: string;
  transfer?: string;
  'transfer-duration'?: number | string;
  soft?: string;
  physics?: string;
  impulse?: string;
  heat?: string;
  ink?: string;
  emissive?: string;
  hologram?: string;
  lit?: string;
  fluid?: string;
  water?: string;
  /** Seconds without the user before the water rests (20; '0': never). */
  'water-idle'?: string;
  /** The name of a stacked chart whose layers pour when they change. */
  vessel?: string;
  /** On an element around stages: the most frames a second they draw. */
  fps?: number | string;
  exit?: 'shatter' | string;
  split?: '' | 'split';
  /** A meter, a progress or a vessel in the shape of a ring. */
  ring?: '' | 'ring';
  /** 'focus': the reticle follows keyboard focus here, not the pointer. */
  reticle?: 'focus';
  segments?: number | string;
}

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface HTMLAttributes<T> extends DomLoomAttributes {}
}
