import {
  NumberInput,
  PasswordInput,
  Select,
  TextInput,
  type NumberInputProps,
  type PasswordInputProps,
  type SelectProps,
  type TextInputProps,
} from '@mantine/core';

export function DvTextInput(props: TextInputProps) {
  return <TextInput {...props} />;
}

export function DvPasswordInput(props: PasswordInputProps) {
  return <PasswordInput {...props} />;
}

export function DvSelect({ comboboxProps, ...props }: SelectProps) {
  return <Select clearable comboboxProps={{ hideDetached: false, ...comboboxProps }} {...props} />;
}

export function DvNumberInput(props: NumberInputProps) {
  return <NumberInput {...props} />;
}
