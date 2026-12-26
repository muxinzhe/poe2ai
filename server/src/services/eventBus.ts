import type { BuildChangeEvent } from '../../../shared/types.js';

export type BuildEventListener = (event: BuildChangeEvent) => void;

export class BuildEventBus {
  private readonly listeners = new Set<BuildEventListener>();

  subscribe(listener: BuildEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(action: BuildChangeEvent['action'], buildId?: string): void {
    const event: BuildChangeEvent = {
      type: 'build_changed',
      action,
      ...(buildId ? { buildId } : {}),
      timestamp: new Date().toISOString(),
    };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken subscriber callbacks
      }
    }
  }
}
