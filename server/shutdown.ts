/**
 * Close the server when the host asks it to stop.
 *
 * Docker and Render stop a service with SIGTERM. In a container the server is the first process, and Node gives the
 * first process no default handler, so without this the signal is ignored: the stop waits ten seconds and then kills
 * it, mid-request, with the database pool still open. Closing lets requests already in flight finish, then ends the
 * pool through the app's onClose hook. A second signal while closing is left to the default: the host's kill.
 */
export function closeOnSignals(
  app: { close(): PromiseLike<unknown> },
  log: (message: string) => void = console.log,
  proc: Pick<NodeJS.Process, 'once'> = process,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    proc.once(signal, () => {
      log(`${signal}: closing`);
      Promise.resolve(app.close()).then(
        () => exit(0),
        (err: unknown) => {
          log(`closing failed: ${err instanceof Error ? err.message : String(err)}`);
          exit(1);
        },
      );
    });
  }
}
