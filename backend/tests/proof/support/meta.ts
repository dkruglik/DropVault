import type { TestContext } from 'vitest';

export interface StockNumbers {
  readonly available: number;
  readonly reserved: number;
  readonly sold: number;
}

/** What a proof test hands to the reporter through `task.meta` (no shared file, no host mount). */
export interface ProofMeta {
  readonly kpi: string;
  readonly stock: StockNumbers;
  /** Paid-but-unfulfilled and refund_failed orders of this proof's own offers (D22), read before cleanup. */
  readonly orderKpi: { readonly paidUnfulfilled: number; readonly refundFailed: number };
  readonly details: Record<string, unknown>;
}

declare module 'vitest' {
  interface TaskMeta {
    proof?: ProofMeta;
  }
}

export function recordProof(ctx: TestContext, meta: ProofMeta): void {
  ctx.task.meta.proof = meta;
}
