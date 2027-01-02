// Excel saves days and times as numbers, and only the format of a cell tells them from others.

const day = 86_400;
const cfg = {
  // The last day that Excel knows is in the year 9999.
  last: 2_958_466,
  // Days between the first one of Excel and the one of JavaScript, 1970-01-01.
  epoch: { old: 24_107, usual: 25_569 },
  // Excel believes that there was a February 29 in 1900, as its first days show.
  leap: 60,
  digits: 15,
  second: 1000,
  hour: 3600,
  minute: 60,
  percent: 100,
} as const;

/** How the number of a cell is meant. */
export type Format = {
  readonly day: boolean;
  readonly time: boolean;
  /** Hours that go on after 24. */
  readonly span: boolean;
  readonly percent: boolean;
};

// Formats that every file can use without saying what they are, with the numbers of each. Those of
// Asia differ by language, but all of them are days or times.
const built = {
  '0%': '9 10',
  'yyyy-mm-dd': '14 15 16 17 27 28 29 30 31 36 50 51 52 53 54 55 56 57 58',
  'hh:mm': '18 19 20 21 32 33 34 35 45 47',
  'yyyy-mm-dd hh:mm': '22',
  '[h]:mm:ss': '46',
} as const;

const known = new Map(
  Object.entries(built).flatMap(([code, ids]) =>
    ids.split(' ').map((id): [number, string] => [Number(id), code]),
  ),
);

// Works out what a format is for, from its number or from how it is written.
export function classify(id: number, code: string = known.get(id) ?? ''): Format {
  const [first = ''] = code.split(';');
  const span = /\[(?:h+|m+|s+)\]/iu.test(first);
  const bare = first
    .replaceAll(/"[^"]*"|\\.|[_*].|\[[^\]]*\]/gu, '')
    .replaceAll(/am\/pm|a\/p|general/giu, '');
  const time = /[hs]/iu.test(bare);
  return {
    span,
    time,
    day: /[yd]/iu.test(bare) || (!time && !span && /m/iu.test(bare)),
    percent: bare.includes('%'),
  };
}

function two(value: number): string {
  return String(value).padStart('00'.length, '0');
}

function clock(seconds: number): string {
  const rest = seconds % cfg.minute;
  const minutes = Math.floor((seconds % cfg.hour) / cfg.minute);
  const text = `${two(Math.floor(seconds / cfg.hour))}:${two(minutes)}`;
  return rest === 0 ? text : `${text}:${two(rest)}`;
}

// Writes a number as people see it, except that every day is `2026-12-31`.
export function show(value: number, format: Format | undefined, old: boolean): string {
  const plain = String(Number(value.toPrecision(cfg.digits)));
  if (!format || value < 0 || value >= cfg.last) {
    return plain;
  }
  const seconds = Math.round(value * day);
  if (format.span) {
    return clock(seconds);
  }
  if (format.day) {
    const early = !old && value < cfg.leap ? 1 : 0;
    const days = Math.floor(seconds / day) - (old ? cfg.epoch.old : cfg.epoch.usual) + early;
    const date = new Date(days * day * cfg.second).toISOString().slice(0, 'yyyy-mm-dd'.length);
    return format.time ? `${date} ${clock(seconds % day)}` : date;
  }
  if (format.time) {
    return clock(seconds % day);
  }
  return format.percent ? `${Number((value * cfg.percent).toPrecision(cfg.digits))}%` : plain;
}
