import type { FastifyBaseLogger } from 'fastify';
import type { DbTransaction, PrismaClient } from '../shared/db/prisma-client.js';

export type TickOutcome = 'ran' | 'skipped' | 'failed';

export interface JobDefinition {
  readonly name: string;
  /** The `pg_try_advisory_xact_lock` key; unique per job. */
  readonly lockKey: number;
  readonly intervalMs: number;
  /**
   * One unit of work inside the tick's locked transaction. Returning `'more'` commits it and runs
   * another locked transaction at once, so a long backlog is drained one short transaction at a
   * time instead of holding locks across batches (D44).
   */
  run(tx: DbTransaction): Promise<void | 'more'>;
  /**
   * Work that must not run inside the locked transaction (a vendor call, D43). It runs after each
   * committed `run`, still single-flight; a throw is logged and the next interval retries.
   */
  afterCommit?(): Promise<void>;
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
      let outcome: TickOutcome;
      let more: boolean;
      do {
        ({ outcome, more } = await this.runOnce(job));
        if (outcome === 'ran') await job.afterCommit?.();
      } while (more && !this.stopped);
      return outcome;
    } catch (err) {
      this.log.error({ job: job.name, err }, 'job tick failed, retried at the next interval');
      return 'failed';
    }
  }

  /** One transaction that takes the advisory lock itself (D47) and runs the job once. */
  private runOnce(job: JobDefinition): Promise<{ outcome: TickOutcome; more: boolean }> {
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${job.lockKey}::bigint) AS locked`;
        if (rows[0]?.locked !== true) return { outcome: 'skipped' as const, more: false };
        const result = await job.run(tx);
        return { outcome: 'ran' as const, more: result === 'more' };
      },
      { timeout: TX_TIMEOUT_MS },
    );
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
