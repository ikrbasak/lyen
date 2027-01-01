// The colors as `theme.css` has them, so that the brand page cannot say something else.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const css = readFileSync(path.resolve('src/styles/theme.css'), 'utf8');

const cfg = {
  /** How bright each part of a color looks, and the numbers of WCAG 2.2. */
  parts: { red: 0.2126, green: 0.7152, blue: 0.0722 },
  light: { line: 0.04045, slope: 12.92, shift: 0.055, whole: 1.055, power: 2.4, base: 0.05 },
  hex: { radix: 16, most: 255 },
  places: 1,
} as const;

function value(name: string): string {
  const found = new RegExp(`${name}: (?<hex>#[0-9a-f]{6});`, 'u').exec(css)?.groups?.hex;
  if (found === undefined) {
    throw new Error(`theme.css has no ${name}`);
  }
  return found;
}

function light(hex: string): number {
  const { line, slope, shift, whole, power } = cfg.light;
  const found = /^#(?<red>..)(?<green>..)(?<blue>..)$/u.exec(hex)?.groups;
  const part = (text = ''): number => {
    const at = Number.parseInt(text, cfg.hex.radix) / cfg.hex.most;
    return at <= line ? at / slope : ((at + shift) / whole) ** power;
  };
  const { red, green, blue } = cfg.parts;
  return part(found?.red) * red + part(found?.green) * green + part(found?.blue) * blue;
}

// The contrast of two colors, from 1 to 21.
function contrast(one: string, two: string): number {
  const [low = 0, high = 0] = [light(one), light(two)].toSorted((first, next) => first - next);
  return (high + cfg.light.base) / (low + cfg.light.base);
}

const ground = value('--sl-color-black');

const colors = [
  { name: 'Ground', variable: '--sl-color-black', use: 'The page', squares: 118 },
  { name: 'Panel', variable: '--panel', use: 'Code, notes, dialogs', squares: 38 },
  { name: 'Line', variable: '--line', use: 'Borders', squares: 16 },
  { name: 'Quiet', variable: '--sl-color-gray-3', use: 'What is read second', squares: 10 },
  { name: 'Text', variable: '--sl-color-gray-2', use: 'Text', squares: 12 },
  {
    name: 'White',
    variable: '--sl-color-white',
    use: 'Headings, the body of the logo',
    squares: 5,
  },
  {
    name: 'Rose',
    variable: '--sl-color-accent',
    use: 'What fits, what is chosen, what matters now',
    squares: 1,
  },
  {
    name: 'Pale',
    variable: '--sl-color-accent-high',
    use: 'Rose on a rose background',
    squares: 0,
  },
  { name: 'Deep', variable: '--sl-color-accent-low', use: 'A background for rose', squares: 0 },
  {
    name: 'Amber',
    variable: '--wrong',
    use: 'Errors. Red next to rose would look the same',
    squares: 0,
  },
] as const;

/** Each color: its name, its variable, what it is for, and how many of 200 squares it gets. */
export const palette = colors.map(({ name, variable, use, squares }) => {
  const hex = value(variable);
  return { name, variable, use, squares, hex, contrast: contrast(hex, ground).toFixed(cfg.places) };
});
