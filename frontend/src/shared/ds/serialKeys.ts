const PAGE_ROWS = 10;

function pageDown(index: number, last: number, columns: number): number {
  const target = index + PAGE_ROWS * columns;
  if (target <= last) return target;
  const sameColumnInLastRow = last - (last % columns) + (index % columns);
  return Math.min(sameColumnInLastRow, last);
}

/** Index to focus after `key` in a grid of `count` cells with `columns` columns; null when the key is not handled. */
export function nextIndex(key: string, ctrl: boolean, index: number, count: number, columns: number): number | null {
  const rowStart = index - (index % columns);
  const last = count - 1;
  switch (key) {
    case 'ArrowRight':
      return Math.min(index + 1, last);
    case 'ArrowLeft':
      return Math.max(index - 1, 0);
    case 'ArrowDown':
      return index + columns <= last ? index + columns : index;
    case 'ArrowUp':
      return index - columns >= 0 ? index - columns : index;
    case 'Home':
      return ctrl ? 0 : rowStart;
    case 'End':
      return ctrl ? last : Math.min(rowStart + columns - 1, last);
    case 'PageDown':
      return pageDown(index, last, columns);
    case 'PageUp':
      return Math.max(index - PAGE_ROWS * columns, index % columns);
    default:
      return null;
  }
}
