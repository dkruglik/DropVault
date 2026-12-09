import { DEFAULT_THEME } from '@mantine/core';
import { describe, expect, it } from 'vitest';
import { theme } from './theme';

describe('theme', () => {
  it('uses its own primary colour, radius and font instead of the Mantine defaults', () => {
    expect(theme.primaryColor).not.toBe(DEFAULT_THEME.primaryColor);
    expect(theme.defaultRadius).not.toBe(DEFAULT_THEME.defaultRadius);
    expect(theme.fontFamily).not.toBe(DEFAULT_THEME.fontFamily);
    expect(theme.colors?.[theme.primaryColor ?? '']).toHaveLength(10);
  });
});
