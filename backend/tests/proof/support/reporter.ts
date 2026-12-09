import type { Reporter, TestModule } from 'vitest/node';
import type { ProofMeta } from './meta.js';

/** One proof file per KPI (D25); fewer reported files than this is a failure, not a smaller report. */
const EXPECTED_PROOF_FILES = 4;

interface Row {
  readonly name: string;
  readonly kpi: string;
  readonly pass: boolean;
  readonly available: number | null;
  readonly reserved: number | null;
  readonly sold: number | null;
  readonly ms: number;
  readonly proofKpi: ProofMeta['orderKpi'] | null;
  readonly details: Record<string, unknown>;
}

function rowsOf(modules: ReadonlyArray<TestModule>): Row[] {
  return modules.flatMap((m): Row[] => {
    const tests = [...m.children.allTests()];
    if (m.state() === 'failed' && tests.length === 0) {
      const file = m.moduleId.split('/').pop() ?? m.moduleId;
      return [{ name: file, kpi: `${file} (failed to load)`, pass: false, available: null, reserved: null, sold: null, ms: 0, proofKpi: null, details: {} }];
    }
    return tests.map((t): Row => {
      const meta = t.meta().proof as ProofMeta | undefined;
      return {
        name: t.name, kpi: meta?.kpi ?? t.name, pass: t.result().state === 'passed',
        available: meta?.stock.available ?? null, reserved: meta?.stock.reserved ?? null, sold: meta?.stock.sold ?? null,
        ms: Math.round(t.diagnostic()?.duration ?? 0), proofKpi: meta?.orderKpi ?? null, details: meta?.details ?? {},
      };
    });
  });
}

/** The global D22 KPI at the end of the run; the Prisma modules load only here, so other runs never touch them. */
async function readKpi(): Promise<{ paidUnfulfilled: number; refundFailed: number }> {
  const { loadProofConfig } = await import('../../../src/config/index.js');
  const { createPrismaClient } = await import('../../../src/shared/db/prisma-client.js');
  const { PaidUnfulfilledQuery } = await import('../../../src/modules/payments/application/paid-unfulfilled.query.js');
  const { PrismaKpiReader } = await import('../../../src/modules/payments/infrastructure/prisma-readers.js');
  const { SystemClock } = await import('../../../src/shared/clock/index.js');
  const prisma = createPrismaClient(loadProofConfig(), { poolMax: 2 });
  try {
    return await new PaidUnfulfilledQuery(new PrismaKpiReader(prisma), new SystemClock()).execute();
  } finally {
    await prisma.$disconnect();
  }
}

function table(rows: readonly Row[]): string {
  const stock = (r: Row): string => (r.available === null ? '-' : `${r.available}/${r.reserved}/${r.sold}`);
  const lines = rows.map((r) => `${r.kpi.padEnd(44)} | ${(r.pass ? 'PASS' : 'FAIL').padEnd(4)} | ${stock(r).padEnd(11)} | ${String(r.ms).padStart(6)} ms`);
  const head = `${'KPI'.padEnd(44)} | ${'    '} | ${'avail/res/sold'.padEnd(11)} | ${'time'.padStart(9)}`;
  return [head, '-'.repeat(head.length), ...lines].join('\n');
}

/** Prints the proof table and one `PROOF_REPORT {json}` line (D22: `paidUnfulfilled`, expected 0). */
export default class ProofReporter implements Reporter {
  async onTestRunEnd(modules: ReadonlyArray<TestModule>): Promise<void> {
    const proofModules = modules.filter((m) => m.moduleId.includes('/tests/proof/'));
    if (proofModules.length === 0) return;
    const rows = rowsOf(proofModules).sort((x, y) => x.kpi.localeCompare(y.kpi, 'en', { numeric: true }));
    const kpi = await readKpi().catch(() => ({ paidUnfulfilled: -1, refundFailed: -1 }));
    const passed = rows.filter((r) => r.pass).length;
    const ownKpi = rows.reduce((sum, r) => sum + (r.proofKpi?.paidUnfulfilled ?? 0), 0);
    const incomplete = proofModules.length < EXPECTED_PROOF_FILES;
    const report = {
      passed, failed: rows.length - passed, incomplete, kpi, proofOwnPaidUnfulfilled: ownKpi,
      proofs: rows.map((r) => ({ ...r, stock: { available: r.available, reserved: r.reserved, sold: r.sold } })),
    };
    process.stdout.write(`\n${table(rows)}\npaidUnfulfilled=${kpi.paidUnfulfilled} (expected 0)  refundFailed=${kpi.refundFailed}\n`);
    if (incomplete) process.stdout.write(`FAIL: only ${proofModules.length} of ${EXPECTED_PROOF_FILES} proof files reported\n`);
    process.stdout.write(`PROOF_REPORT ${JSON.stringify(report)}\n`);
    if (kpi.paidUnfulfilled !== 0 || kpi.refundFailed < 0 || incomplete) process.exitCode = 1;
  }
}
