// The colors as the styles have them, so that the brand page cannot say something else.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const styles = {
  dark: readFileSync(path.resolve('src/styles/theme.css'), 'utf8'),
  light: readFileSync(path.resolve('src/styles/brand-print.css'), 'utf8'),
} as const;

const cfg = {
  /** How bright each part of a color looks, and the numbers of WCAG 2.2. */
  parts: { red: 0.2126, green: 0.7152, blue: 0.0722 },
  light: { line: 0.04045, slope: 12.92, shift: 0.055, whole: 1.055, power: 2.4, base: 0.05 },
  hex: { radix: 16, most: 255 },
  places: 1,
} as const;

function value(name: string, from: keyof typeof styles = 'dark'): string {
  const line = new RegExp(`${name}: (?<hex>#[0-9a-f]{6})(?: !important)?;`, 'u');
  const found = line.exec(styles[from])?.groups?.hex;
  if (found === undefined) {
    throw new Error(`The ${from} styles have no ${name}`);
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

// The color of a text on another one: the ground or white, whichever is easier to read.
function ink(hex: string): string {
  const white = value('--sl-color-white');
  return contrast(hex, ground) > contrast(hex, white) ? ground : white;
}

// A page of the documentation in squares: the header, the menu with the chosen page, a heading, text
// and code. Each letter is the first one of a color.
const page = [
  'WW............LLLL.Q',
  'LLLLLLLLLLLLLLLLLLLL',
  'QQQ.L..WWWWWWW......',
  'QQ..L...............',
  'RWW.L..TTTTTTTTTTT..',
  'QQQ.L..TTTTTTT......',
  'QQ..L..PPPPPPPPPPPP.',
  '....L..PTTPQQQQPPPP.',
  'QQQ.L..PPPQQTTTTPPP.',
  'QQ..L..PPPPPPPPPPPP.',
].flatMap((row) => row.split(''));

const colors = [
  { letter: '.', name: 'Ground', variable: '--sl-color-black', use: 'The page' },
  { letter: 'P', name: 'Panel', variable: '--panel', use: 'Code, notes, dialogs' },
  { letter: 'L', name: 'Line', variable: '--line', use: 'Borders' },
  { letter: 'Q', name: 'Quiet', variable: '--sl-color-gray-3', use: 'What is read second' },
  { letter: 'T', name: 'Text', variable: '--sl-color-gray-2', use: 'Text' },
  {
    letter: 'W',
    name: 'White',
    variable: '--sl-color-white',
    use: 'Headings and the logo',
  },
  {
    letter: 'R',
    name: 'Rose',
    variable: '--sl-color-accent',
    use: 'What fits, or is chosen',
  },
  {
    letter: '',
    name: 'Pale',
    variable: '--sl-color-accent-high',
    use: 'Rose on a rose background',
  },
  { letter: '', name: 'Deep', variable: '--sl-color-accent-low', use: 'A background for rose' },
  {
    letter: '',
    name: 'Amber',
    variable: '--wrong',
    use: 'Errors, as red looks like rose',
  },
] as const;

/** Each color: its name, its variable, what it is for, and how many squares of the page have it. */
export const palette = colors.map(({ letter, name, variable, use }) => {
  const hex = value(variable);
  const squares = page.filter((one) => one === letter).length;
  const ratio = contrast(hex, ground).toFixed(cfg.places);
  return { name, variable, use, squares, hex, ink: ink(hex), contrast: ratio };
});

const prints = [
  { name: 'Paper', variable: '--ground', use: 'The page' },
  { name: 'Panel', variable: '--panel', use: 'Code and notes' },
  { name: 'Line', variable: '--line', use: 'Borders' },
  { name: 'Quiet', variable: '--quiet', use: 'What is read second' },
  { name: 'Text', variable: '--text', use: 'Text' },
  { name: 'Ink', variable: '--white', use: 'Headings and the logo' },
  { name: 'Dark rose', variable: '--rose', use: 'What fits, or is chosen' },
] as const;

/** The colors for a light ground, such as paper, with their contrast on it. */
export const paper = prints.map(({ name, variable, use }) => {
  const hex = value(variable, 'light');
  const ratio = contrast(hex, value('--ground', 'light')).toFixed(cfg.places);
  return { name, use, hex, ink: ink(hex), contrast: ratio };
});

/** The color of each square of the page, row by row. There are 200, and exactly one is rose. */
export const wall = page.map(
  (letter) => colors.find((one) => one.letter === letter)?.name ?? 'Ground',
);
