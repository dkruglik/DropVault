import type { FastifyBaseLogger } from 'fastify';
import type { DbTransaction, PrismaClient } from '../shared/db/prisma-client.js';

export type TickOutcome = 'ran' | 'skipped' | 'failed';

export interface JobDefinition {
  readonly name: string;
  /** The `pg_try_advisory_xact_lock` key; unique per job. */
  readonly lockKey: number;
  readonly intervalMs: number;
  run(tx: DbTransaction): Promise<void>;
}

interface JobState {
  readonly job: JobDefinition;
  running: boolean;
  rerun: boolean;
  timer: NodeJS.Timeout | undefined;
}

const TX_TIMEOUT_MS = 60_000;

/**
 * Interval runner (D47). Each tick is one transaction that first takes a transaction-scoped
 * advisory lock, so two processes never run the same job; an in-process flag stops overlapping
 * ticks, and a kick during a run repeats the tick instead of being dropped. Failures are logged
 * and the next interval retries (rule 23).
 */
export class Scheduler {
  private readonly jobs = new Map<string, JobState>();
  private readonly inflight = new Set<Promise<unknown>>();
  private stopped = false;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly log: FastifyBaseLogger,
  ) {}

  register(job: JobDefinition): void {
    this.jobs.set(job.name, { job, running: false, rerun: false, timer: undefined });
  }

  start(): void {
    this.stopped = false;
    for (const [name, state] of this.jobs) {
      state.timer = setInterval(() => this.track(this.tick(name)), state.job.intervalMs);
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const state of this.jobs.values()) clearInterval(state.timer);
    await Promise.allSettled([...this.inflight]);
  }

  kick(name: string): void {
    const state = this.stateOf(name);
    if (this.stopped) return;
    if (state.running) state.rerun = true;
    else this.track(this.tick(name));
  }

  async tick(name: string): Promise<TickOutcome> {
    const state = this.stateOf(name);
    if (state.running || this.stopped) return 'skipped';
    state.running = true;
    try {
      let outcome: TickOutcome;
      do {
        state.rerun = false;
        outcome = await this.runLocked(state.job);
      } while (state.rerun && !this.stopped);
      return outcome;
    } finally {
      state.running = false;
    }
  }

  private async runLocked(job: JobDefinition): Promise<TickOutcome> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const rows = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${job.lockKey}::bigint) AS locked`;
          if (rows[0]?.locked !== true) return 'skipped';
          await job.run(tx);
          return 'ran';
        },
        { timeout: TX_TIMEOUT_MS },
      );
    } catch (err) {
      this.log.error({ job: job.name, err }, 'job tick failed, retried at the next interval');
      return 'failed';
    }
  }

  private track(promise: Promise<unknown>): void {
    this.inflight.add(promise);
    void promise.finally(() => this.inflight.delete(promise));
  }

  private stateOf(name: string): JobState {
    const state = this.jobs.get(name);
    if (state === undefined) throw new Error(`unknown job ${name}`);
    return state;
  }
}
