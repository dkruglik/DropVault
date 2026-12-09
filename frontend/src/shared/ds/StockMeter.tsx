export interface StockMeterProps {
  available: number;
  reserved: number;
  sold: number;
}

const SEGMENTS = [
  { key: 'available', color: 'var(--mantine-color-dv-8)', pattern: 'solid', image: 'none' },
  { key: 'reserved', color: 'var(--mantine-color-yellow-7)', pattern: 'diagonal', image: 'repeating-linear-gradient(45deg, transparent 0 3px, rgba(255,255,255,.7) 3px 5px)' },
  { key: 'sold', color: 'var(--mantine-color-gray-7)', pattern: 'dots', image: 'radial-gradient(rgba(255,255,255,.8) 1px, transparent 1.5px)' },
] as const;

/** Three always-present segments in a fixed order inside a fixed-height track, so updates never shift the layout. */
export function StockMeter(props: StockMeterProps) {
  const total = props.available + props.reserved + props.sold;
  const pct = (n: number): string => `${total === 0 ? 0 : (n / total) * 100}%`;
  return (
    <div>
      <div
        role="img"
        aria-label={`Stock: ${props.available} available, ${props.reserved} reserved, ${props.sold} sold of ${total}`}
        data-testid="stock-track"
        style={{ display: 'flex', height: '0.75rem', overflow: 'hidden', borderRadius: '999px', background: 'var(--mantine-color-gray-2)' }}
      >
        {SEGMENTS.map((s) => (
          <div key={s.key} data-testid={`stock-${s.key}`} style={{ width: pct(props[s.key]), background: s.color, backgroundImage: s.image, backgroundSize: '6px 6px', flex: 'none' }} />
        ))}
      </div>
      <ul data-testid="stock-legend" style={{ display: 'flex', gap: '1rem', listStyle: 'none', margin: '0.25rem 0 0', padding: 0 }}>
        {SEGMENTS.map((s) => (
          <li key={s.key} style={{ fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <span
              aria-hidden="true"
              data-testid={`stock-swatch-${s.key}`}
              data-pattern={s.pattern}
              style={{ width: '0.75rem', height: '0.75rem', borderRadius: '2px', background: s.color, backgroundImage: s.image, backgroundSize: '6px 6px' }}
            />
            {s.key} {props[s.key]}
          </li>
        ))}
      </ul>
    </div>
  );
}
