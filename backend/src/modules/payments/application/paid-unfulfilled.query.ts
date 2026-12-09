import type { Clock } from '../../../shared/clock/index.js';
import type { KpiReader, PaidUnfulfilledKpi } from './ports.js';

/** D22 KPI: money taken with no unit delivered and not returned within 60 s, and every `refund_failed` order. */
export class PaidUnfulfilledQuery {
  constructor(
    private readonly reader: KpiReader,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<PaidUnfulfilledKpi> {
    return this.reader.read(this.clock.now());
  }
}
