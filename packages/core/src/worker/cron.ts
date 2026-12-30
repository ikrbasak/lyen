type Field = {
  readonly all: boolean;
  readonly has: (value: number) => boolean;
};

const cfg = {
  fields: [
    { name: 'minute', min: 0, max: 59 },
    { name: 'hour', min: 0, max: 23 },
    { name: 'day', min: 1, max: 31 },
    { name: 'month', min: 1, max: 12 },
    { name: 'weekday', min: 0, max: 7 },
  ],
  week: 7,
  // Long enough to reach the next February 29, even around the year 2100.
  years: 9,
} as const;

function bad(text: string): Error {
  return new Error(`Invalid cron "${text}"`);
}

// One item of a list: `*`, `5`, `1-5`, `*/15` or `10-30/5`.
function values(item: string, { min, max }: { min: number; max: number }): readonly number[] {
  const found = /^(?:\*|(?<from>\d+)(?:-(?<to>\d+))?)(?:\/(?<step>\d+))?$/u.exec(item)?.groups;
  if (!found) {
    return [];
  }
  const step = Number(found.step ?? 1);
  const from = Number(found.from ?? min);
  const open = found.from === undefined || found.step !== undefined;
  const to = Number(found.to ?? (open ? max : from));
  if (step < 1 || from < min || to > max || from > to) {
    return [];
  }
  return Array.from(
    { length: Math.floor((to - from) / step) + 1 },
    (_item, at) => from + at * step,
  );
}

function parse(text: string): readonly Field[] {
  const parts = text.trim().split(/\s+/u);
  if (parts.length !== cfg.fields.length) {
    throw bad(text);
  }
  return cfg.fields.map((range, at) => {
    const part = parts[at] ?? '';
    const lists = part.split(',').map((item) => values(item, range));
    if (lists.some((list) => list.length === 0)) {
      throw bad(text);
    }
    const set = new Set(lists.flat());
    return { all: part === '*', has: (value) => set.has(value) };
  });
}

/** Works out when a schedule comes next. */
export type Clock = (after: number) => number;

/**
 * Reads a schedule of five fields: minute, hour, day, month and weekday, where
 * both 0 and 7 are Sunday. A time that a clock change skips comes right after
 * the change, and a time that it repeats comes once. Throws if the text is
 * invalid, the zone is unknown, or the time never comes.
 *
 * @param text - Such as `0 9 * * 1-5`.
 * @param zone - Such as `Europe/Paris`.
 * @returns A function from a time to the next one, in milliseconds since 1970.
 */
export function clock(text: string, zone: string): Clock {
  const [minute, hour, day, month, weekday] = parse(text);
  if (!minute || !hour || !day || !month || !weekday) {
    throw bad(text);
  }

  function isday(at: Temporal.PlainDateTime): boolean {
    const week =
      weekday?.has(at.dayOfWeek) === true || weekday?.has(at.dayOfWeek % cfg.week) === true;
    const date = day?.has(at.day) === true;
    // As in every cron, a day has to match only one of the two if both are given.
    return day?.all === true || weekday?.all === true ? week && date : week || date;
  }

  function search(from: Temporal.PlainDateTime): Temporal.PlainDateTime {
    const end = from.add({ years: cfg.years });
    let at = from.round({ smallestUnit: 'minute', roundingMode: 'floor' }).add({ minutes: 1 });
    while (Temporal.PlainDateTime.compare(at, end) < 0) {
      if (month?.has(at.month) !== true) {
        at = at.with({ day: 1, hour: 0, minute: 0 }).add({ months: 1 });
      } else if (!isday(at)) {
        at = at.with({ hour: 0, minute: 0 }).add({ days: 1 });
      } else if (hour?.has(at.hour) !== true) {
        at = at.with({ minute: 0 }).add({ hours: 1 });
      } else if (minute?.has(at.minute) === true) {
        return at;
      } else {
        at = at.add({ minutes: 1 });
      }
    }
    throw new Error(`The cron "${text}" never comes`);
  }

  function next(after: number): number {
    const from = Temporal.Instant.fromEpochMilliseconds(after).toZonedDateTimeISO(zone);
    // A schedule for every hour goes on through a clock change.
    const place = hour?.all === true ? from.offset : zone;
    let at = from.toPlainDateTime();
    for (;;) {
      at = search(at);
      const time = at.toZonedDateTime(place).epochMilliseconds;
      if (time > after) {
        return time;
      }
    }
  }
  next(Date.now());
  return next;
}
