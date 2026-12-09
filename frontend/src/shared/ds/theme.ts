import { createTheme, type MantineColorsTuple } from '@mantine/core';

// Own palette: shade 7 (#4263b1) gives 6.2:1 against white text (WCAG 1.4.3).
const dv: MantineColorsTuple = [
  '#eef3ff',
  '#dce4f5',
  '#b9c7e8',
  '#94a8db',
  '#748dd0',
  '#5f7cca',
  '#5474c8',
  '#4263b1',
  '#3a58a0',
  '#2c4b8f',
];

export const theme = createTheme({
  colors: { dv },
  primaryColor: 'dv',
  primaryShade: 7,
  defaultRadius: 'lg',
  fontFamily: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  headings: { fontFamily: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif', fontWeight: '700' },
  focusRing: 'always',
  components: {
    Button: { defaultProps: { size: 'md' } },
    Badge: { defaultProps: { variant: 'light', radius: 'sm' } },
    Card: { defaultProps: { withBorder: true, padding: 'md', shadow: 'sm' } },
  },
});
