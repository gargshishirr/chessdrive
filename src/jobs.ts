import type { Job, Outcome } from './worker.ts';

/**
 * Runs `count` jobs across the CPU cores and hands the results back in order.
 * One core is left free so the page stays smooth.
 */
export async function runJobs(
  count: number,
  job: (index: number) => Job,
  done: (outcome: Outcome) => void,
  signal: AbortSignal,
): Promise<void> {
  const cores = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
  const workers = Array.from(
    { length: Math.min(count, cores) },
    () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  );
  const early = new Map<number, Outcome>();
  let started = 0;
  let finished = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      signal.addEventListener('abort', () => reject(signal.reason));
      if (count === 0) resolve();

      for (const worker of workers) {
        const next = () => {
          if (started === count) return;
          const index = started++;
          worker.onmessage = ({ data }: MessageEvent<Outcome>) => {
            early.set(index, data);
            try {
              for (let ready = early.get(finished); ready; ready = early.get(finished)) {
                early.delete(finished++);
                done(ready);
              }
              if (finished === count) resolve();
              else next();
            } catch (error) {
              reject(error);
            }
          };
          worker.postMessage(job(index));
        };
        worker.onerror = (event) => reject(new Error(event.message || 'A background worker failed'));
        next();
      }
    });
  } finally {
    for (const worker of workers) worker.terminate();
  }
}
