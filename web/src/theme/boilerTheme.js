import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

// Astryx controls in the page's materials: soot ink on fly ash (light), ash ink on oxide and soot (dark).
export const boilerTheme = defineTheme({
  name: 'boiler',
  extends: neutralTheme,
  tokens: {
    '--color-accent': ['#2b1a16', '#f6b04a'],
    '--color-on-accent': ['#eef0f0', '#2b1a16'],
    '--color-text-primary': ['#2b1a16', '#f3ebe4'],
    '--color-text-secondary': ['#54443f', '#dccbc1'],
    '--color-background-surface': ['#e6e9ea', '#2a1713'],
    '--color-background-popover': ['#eef0f0', '#2a1713'],
    '--color-border-control': ['#6d5d58', '#b79c90'],
    '--color-track': ['#2b1a1633', '#f3ebe43d'],
    '--font-family-body': "'Hind', system-ui, sans-serif",
    '--font-family-heading': "'Khand', 'Arial Narrow', sans-serif",
  },
});
