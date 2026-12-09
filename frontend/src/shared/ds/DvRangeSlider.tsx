import { Input, RangeSlider, type RangeSliderProps } from '@mantine/core';

export interface DvRangeSliderProps extends RangeSliderProps {
  label: string;
}

export function DvRangeSlider({ label, ...props }: DvRangeSliderProps) {
  return (
    <Input.Wrapper label={label}>
      <RangeSlider
        minRange={0}
        thumbFromLabel={`${label} minimum`}
        thumbToLabel={`${label} maximum`}
        {...props}
      />
    </Input.Wrapper>
  );
}
