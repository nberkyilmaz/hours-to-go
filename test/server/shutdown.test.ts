// @vitest-environment node
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { closeOnSignals } from '../../server/shutdown';

function stopping(close: () => Promise<unknown>) {
  const proc = new EventEmitter();
  const exit = vi.fn<(code: number) => void>();
  const log = vi.fn<(message: string) => void>();
  closeOnSignals({ close }, log, proc as unknown as Pick<NodeJS.Process, 'once'>, exit);
  return { proc, exit, log };
}

describe('stopping the server', () => {
  it('closes it on SIGTERM, then exits cleanly', async () => {
    const close = vi.fn(async () => undefined);
    const { proc, exit } = stopping(close);
    proc.emit('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(close).toHaveBeenCalledOnce();
  });

  it('does the same on Ctrl+C', async () => {
    const close = vi.fn(async () => undefined);
    const { proc, exit } = stopping(close);
    proc.emit('SIGINT');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  });

  it('waits for requests in flight before exiting', async () => {
    let finish!: () => void;
    const { proc, exit } = stopping(() => new Promise<void>((resolve) => (finish = resolve)));
    proc.emit('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(exit).not.toHaveBeenCalled();
    finish();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  });

  it('exits with a failure, and says why, when closing fails', async () => {
    const { proc, exit, log } = stopping(async () => {
      throw new Error('pool already ended');
    });
    proc.emit('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(log).toHaveBeenCalledWith('closing failed: pool already ended');
  });

  it('leaves a second signal to the default, so a stuck close can still be killed', () => {
    const proc = new EventEmitter();
    closeOnSignals({ close: () => new Promise(() => {}) }, () => {}, proc as unknown as Pick<NodeJS.Process, 'once'>, () => {});
    proc.emit('SIGTERM');
    expect(proc.listenerCount('SIGTERM')).toBe(0);
  });
});
