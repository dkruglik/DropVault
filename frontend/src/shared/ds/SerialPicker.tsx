import { useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import classes from './SerialPicker.module.css';
import { nextIndex } from './serialKeys';

export type SerialState = 'free' | 'reserved' | 'sold' | 'mine';
export interface SerialCell {
  serial: number;
  state: SerialState;
}

export interface SerialPickerProps {
  cells: readonly SerialCell[];
  selected: readonly number[];
  onSelectionChange: (next: number[]) => void;
  /** Cells per row; keyboard Up/Down move by this many cells. */
  columns?: number;
  /** Selecting a further free cell is ignored once this many are selected. */
  maxSelection?: number;
  label: string;
}

const GLYPH: Record<SerialState, string> = { free: '', reserved: '⏳', sold: '×', mine: '★' };
interface InputArgs extends Omit<SerialPickerProps, 'label'> {
  columns: number;
  gridRef: RefObject<HTMLDivElement | null>;
  setActive: (index: number) => void;
}

function useGridInput({ cells, selected, onSelectionChange, columns, maxSelection, gridRef, setActive }: InputArgs) {
  const toggle = (cell: SerialCell): void => {
    if (!isSelectable(cell.state)) return;
    if (selected.includes(cell.serial)) onSelectionChange(selected.filter((s) => s !== cell.serial));
    else if (maxSelection === undefined || selected.length < maxSelection) onSelectionChange([...selected, cell.serial]);
  };

  const moveTo = (target: number): void => {
    setActive(target);
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-index="${target}"]`);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number): void => {
    const cell = cells[index];
    if (cell !== undefined && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      toggle(cell);
      return;
    }
    const target = nextIndex(event.key, event.ctrlKey || event.metaKey, index, cells.length, columns);
    if (target === null || event.altKey) return;
    event.preventDefault();
    moveTo(target);
  };

  return { toggle, onKeyDown };
}

function toRows(cells: readonly SerialCell[], columns: number): SerialCell[][] {
  const rows: SerialCell[][] = [];
  for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
  return rows;
}

const isSelectable = (state: SerialState): boolean => state === 'free' || state === 'mine';

export function SerialPicker({ cells, selected, onSelectionChange, columns = 10, maxSelection, label }: SerialPickerProps) {
  const [active, setActive] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const { toggle, onKeyDown } = useGridInput({ cells, selected, onSelectionChange, columns, maxSelection, gridRef, setActive });

  return (
    <div
      ref={gridRef}
      role="grid"
      aria-label={label}
      aria-multiselectable="true"
      className={classes.grid}
      style={{ '--dv-serial-columns': columns } as React.CSSProperties}
    >
      {toRows(cells, columns).map((row, r) => (
        <div role="row" key={r} className={classes.row}>
          {row.map((cell, c) => {
            const index = r * columns + c;
            return (
              <SerialCellView
                key={cell.serial}
                cell={cell}
                index={index}
                active={index === Math.min(active, cells.length - 1)}
                selected={selected.includes(cell.serial)}
                onFocus={() => setActive(index)}
                onToggle={() => toggle(cell)}
                onKeyDown={(e) => onKeyDown(e, index)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface CellViewProps {
  cell: SerialCell;
  index: number;
  active: boolean;
  selected: boolean;
  onFocus: () => void;
  onToggle: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

function SerialCellView({ cell, index, active, selected, onFocus, onToggle, onKeyDown }: CellViewProps) {
  const selectable = isSelectable(cell.state);
  return (
    <div
      role="gridcell"
      data-index={index}
      data-state={cell.state}
      tabIndex={active ? 0 : -1}
      aria-label={`Serial ${cell.serial}, ${cell.state}`}
      aria-selected={selectable ? selected : undefined}
      aria-disabled={selectable ? undefined : true}
      className={[classes.cell, classes[cell.state], selected ? classes.selected : ''].join(' ')}
      onFocus={onFocus}
      onClick={onToggle}
      onKeyDown={onKeyDown}
    >
      <span aria-hidden="true">{cell.serial}</span>
      <span aria-hidden="true">{selected ? '\u2713' : GLYPH[cell.state]}</span>
    </div>
  );
}
