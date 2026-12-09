import type { Clock } from '../../../shared/clock/index.js';
import type { MetadataCache } from '../application/ports.js';

interface Entry<V> {
  readonly value: V;
  readonly expiresAt: number;
}

/** In-process LRU with a TTL on a `Map` (insertion order = recency); no dependency (D7). */
export class TtlLruCache<V> implements MetadataCache<V> {
  private readonly entries = new Map<string, Entry<V>>();
  private versionCounter = 0;

  constructor(
    private readonly clock: Clock,
    private readonly ttlMs: number,
    private readonly maxKeys: number,
  ) {}

  get version(): number {
    return this.versionCounter;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    this.entries.delete(key);
    if (entry.expiresAt <= this.clock.now().getTime()) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, loadedAtVersion?: number): void {
    if (loadedAtVersion !== undefined && loadedAtVersion !== this.versionCounter) return;
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.clock.now().getTime() + this.ttlMs });
    while (this.entries.size > this.maxKeys) {
      const oldest = this.entries.keys().next();
      if (oldest.done === true) break;
      this.entries.delete(oldest.value);
    }
  }

  clear(): void {
    this.versionCounter += 1;
    this.entries.clear();
  }
}
