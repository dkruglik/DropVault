import { MultiSelect, type MultiSelectProps } from '@mantine/core';

export function DvMultiSelect({ comboboxProps, ...props }: MultiSelectProps) {
  return <MultiSelect clearable searchable comboboxProps={{ hideDetached: false, ...comboboxProps }} {...props} />;
}
