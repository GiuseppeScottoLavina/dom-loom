import type { LoomStage } from './core.js';

export interface VisualHistory {
  readonly length: number;
  readonly bytes: number;
  capture(): Promise<boolean>;
  show(canvas: HTMLCanvasElement, age?: number): boolean;
  clear(): void;
  dispose(): void;
}

export declare function createHistory(stage: LoomStage): VisualHistory;
