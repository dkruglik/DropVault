import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { installShutdown } from './shutdown.js';

function setup(): { proc: EventEmitter; close: ReturnType<typeof vi.fn>; exit: ReturnType<typeof vi.fn> } {
  const proc = new EventEmitter();
  const close = vi.fn(() => Promise.resolve());
  const exit = vi.fn();
  installShutdown({ close }, proc, exit as unknown as (code: number) => void);
  return { proc, close, exit };
}

describe('installShutdown', () => {
  it.each(['SIGTERM', 'SIGINT'])('closes the app then exits 0 on %s, once', async (signal) => {
    const { proc, close, exit } = setup();
    proc.emit(signal);
    proc.emit(signal);
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('exits 1 when close fails', async () => {
    const proc = new EventEmitter();
    const exit = vi.fn();
    installShutdown({ close: () => Promise.reject(new Error('x')) }, proc, exit as unknown as (code: number) => void);
    proc.emit('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });
});
