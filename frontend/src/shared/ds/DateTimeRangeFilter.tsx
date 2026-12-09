import { Button, Group, Popover, Stack, Text } from '@mantine/core';
import { DatePicker, TimeInput } from '@mantine/dates';
import dayjs from 'dayjs';
import { useState } from 'react';

/** ISO 8601 instants. `from` is inclusive and `to` is exclusive; both null means no filter. */
export interface DateTimeRange {
  from: string | null;
  to: string | null;
}

interface Draft {
  dates: [string | null, string | null];
  fromTime: string;
  toTime: string;
}

export interface DateTimeRangeFilterProps {
  label: string;
  value: DateTimeRange;
  onChange: (next: DateTimeRange) => void;
}

const DATE = 'YYYY-MM-DD';
const TIME = 'HH:mm';

function toDraft(value: DateTimeRange): Draft {
  const from = value.from === null ? null : dayjs(value.from);
  const to = value.to === null ? null : dayjs(value.to);
  return {
    dates: [from?.format(DATE) ?? null, to?.format(DATE) ?? null],
    fromTime: from?.format(TIME) ?? '00:00',
    toTime: to?.format(TIME) ?? '00:00',
  };
}

function combine(date: string, time: string) {
  return dayjs(`${date}T${time}`);
}

function summary(label: string, value: DateTimeRange): string {
  if (value.from === null || value.to === null) return `${label}: any`;
  const fmt = 'D MMM HH:mm';
  return `${label}: ${dayjs(value.from).format(fmt)} to ${dayjs(value.to).format(fmt)}`;
}

export function DateTimeRangeFilter({ label, value, onChange }: DateTimeRangeFilterProps) {
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(value));
  const [error, setError] = useState<string | null>(null);

  const setOpenedSynced = (next: boolean): void => {
    if (next) {
      setDraft(toDraft(value));
      setError(null);
    }
    setOpened(next);
  };

  const update = (next: Draft): void => {
    setDraft(next);
    const [d0, d1] = next.dates;
    if (d0 === null || d1 === null || next.fromTime === '' || next.toTime === '') return;
    const from = combine(d0, next.fromTime);
    const to = combine(d1, next.toTime);
    if (to.isBefore(from)) {
      setError('The end must not be before the start.');
      return;
    }
    setError(null);
    onChange({ from: from.toISOString(), to: to.toISOString() });
  };

  const clear = (): void => {
    setDraft(toDraft(NO_RANGE));
    setError(null);
    onChange(NO_RANGE);
  };

  return (
    <Popover opened={opened} onChange={setOpenedSynced} trapFocus returnFocus closeOnEscape hideDetached={false}>
      <Popover.Target>
        <Button variant="default" aria-haspopup="dialog" aria-expanded={opened} onClick={() => setOpenedSynced(!opened)}>
          {summary(label, value)}
        </Button>
      </Popover.Target>
      <Popover.Dropdown role="dialog" aria-label={label}>
        <RangePanel draft={draft} error={error} update={update} clear={clear} />
      </Popover.Dropdown>
    </Popover>
  );
}

interface PanelProps {
  draft: Draft;
  error: string | null;
  update: (next: Draft) => void;
  clear: () => void;
}

function RangePanel({ draft, error, update, clear }: PanelProps) {
  return (
    <Stack gap="sm">
      <DatePicker
        type="range"
        allowSingleDateInRange
        getDayProps={(date) => ({ 'aria-label': dayjs(date).format('D MMMM YYYY') })}
        value={draft.dates}
        onChange={(dates) => update({ ...draft, dates })}
      />
      <Group grow align="flex-start">
        <TimeInput label="From time" value={draft.fromTime} onChange={(e) => update({ ...draft, fromTime: e.currentTarget.value })} />
        <TimeInput label="To time (exclusive)" value={draft.toTime} onChange={(e) => update({ ...draft, toTime: e.currentTarget.value })} />
      </Group>
      {error !== null && (
        <Text role="alert" size="sm" c="red.8">
          {error}
        </Text>
      )}
      <Button variant="subtle" onClick={clear}>
        Clear
      </Button>
    </Stack>
  );
}

const NO_RANGE: DateTimeRange = { from: null, to: null };
