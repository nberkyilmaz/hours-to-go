import { dateFormat, decimal, t, type Lang } from '../i18n';
/**
 * One line of the logbook, with the same columns as a Canadian pilot's
 * personal log.
 *
 * The ten flight-time columns (single- and multi-engine, day and night, dual,
 * PIC and co-pilot) add up to the grand total. Cross-country and instrument
 * columns log part of that same time a second way, so they are never added
 * to the total. FTD time is instrument ground time and is not flight time.
 *
 * A line can also be "brought forward": totals copied from a paper logbook,
 * so a pilot who already has hours does not retype every flight.
 */

export const FLIGHT_COLUMNS = [
  'seDayDual',
  'seDayPic',
  'seNightDual',
  'seNightPic',
  'meDayDual',
  'meDayPic',
  'meDayCopilot',
  'meNightDual',
  'meNightPic',
  'meNightCopilot',
] as const;
export const XC_COLUMNS = ['xcDayDual', 'xcDayPic', 'xcNightDual', 'xcNightPic'] as const;
export const INSTRUMENT_COLUMNS = ['actualImc', 'hood', 'ftd'] as const;
export const TIME_COLUMNS = [...FLIGHT_COLUMNS, ...XC_COLUMNS, ...INSTRUMENT_COLUMNS] as const;
export const COUNT_COLUMNS = ['approaches', 'dayLandings', 'nightLandings'] as const;

export type FlightColumn = (typeof FLIGHT_COLUMNS)[number];
export type TimeColumn = (typeof TIME_COLUMNS)[number];
export type CountColumn = (typeof COUNT_COLUMNS)[number];
export type Column = TimeColumn | CountColumn;

/** An answer to one of the questions on a paper totals line. */
export type Answer = 'all' | 'none' | 'some';

export const AFTER_PPL_FIELDS = ['dual', 'dualNight', 'dualNightXc', 'dualXc', 'dualInst', 'ftd', 'solo', 'soloNight', 'soloNightLandings'] as const;
export type AfterPplField = (typeof AFTER_PPL_FIELDS)[number];

export const AFTER_PPL_LABEL: Record<AfterPplField, string> = {
  dual: 'Dual',
  dualNight: 'Dual at night',
  dualNightXc: 'Dual night cross-country',
  dualXc: 'Dual cross-country (day and night)',
  dualInst: 'Dual instrument (actual + hood)',
  ftd: 'FTD',
  solo: 'Solo',
  soloNight: 'Solo at night',
  soloNightLandings: 'Solo night takeoffs & landings',
};

/**
 * What a paper totals line can't show in its columns but Transport Canada
 * asks about: which PIC time was solo, and how much came after the PPL (the
 * CPL counts only training after it). Answered once, on the same line.
 */
export interface Breakdown {
  /** How much of the PIC time was solo; null until the pilot answers. */
  solo: Answer | null;
  /** Minutes, when `solo` is 'some'. */
  soloDay: number;
  soloNight: number;
  soloXc: number;
  /** How much of the line was flown after the PPL was issued; null until answered. */
  afterPpl: Answer | null;
  /** When `afterPpl` is 'some'. Minutes, landings a tally. */
  after: Record<AfterPplField, number>;
}

export function blankBreakdown(): Breakdown {
  const after = {} as Record<AfterPplField, number>;
  for (const f of AFTER_PPL_FIELDS) after[f] = 0;
  return { solo: null, soloDay: 0, soloNight: 0, soloXc: 0, afterPpl: null, after };
}

interface EntryText {
  id: string;
  /** Totals copied from a paper logbook rather than a single flight. */
  forward: boolean;
  /** YYYY-MM-DD. For a brought-forward line, the date of the last flight in it. */
  date: string;
  /** Aircraft type (C172, PA-28), or the device for an FTD session. */
  aircraft: string;
  registration: string;
  from: string;
  to: string;
  /**
   * A flight: the PIC time on it was flown alone. Paper logs keep solo inside
   * the PIC columns, but Transport Canada counts solo separately for the PPL,
   * night rating and CPL. Paper totals answer this in `breakdown` instead.
   */
  solo: boolean;
  /**
   * When a line has both solo and other night time, how many of its night
   * takeoffs and landings were solo. The paper log doesn't say, and the
   * night rating and CPL each need 10.
   */
  soloNightLandings: number;
  /** Paper totals only. */
  breakdown: Breakdown | null;
  remarks: string;
}

/** Time columns are whole minutes so sums stay exact; count columns are tallies. */
export type Entry = EntryText & Record<Column, number>;

export const COLUMN_LABEL: Record<Column, string> = {
  seDayDual: 'Dual',
  seDayPic: 'PIC',
  seNightDual: 'Dual',
  seNightPic: 'PIC',
  meDayDual: 'Dual',
  meDayPic: 'PIC',
  meDayCopilot: 'Co-pilot',
  meNightDual: 'Dual',
  meNightPic: 'PIC',
  meNightCopilot: 'Co-pilot',
  xcDayDual: 'Dual',
  xcDayPic: 'PIC',
  xcNightDual: 'Dual',
  xcNightPic: 'PIC',
  actualImc: 'Actual IMC',
  hood: 'Hood',
  ftd: 'FTD',
  approaches: 'IFR approaches',
  dayLandings: 'Day',
  nightLandings: 'Night',
};

export interface ColumnGroup {
  title: string;
  columns: readonly Column[];
}

/** The column groups, in the order a Canadian personal log prints them. */
export const LOG_GROUPS: readonly ColumnGroup[] = [
  { title: 'Single-engine day', columns: ['seDayDual', 'seDayPic'] },
  { title: 'Single-engine night', columns: ['seNightDual', 'seNightPic'] },
  { title: 'Multi-engine day', columns: ['meDayDual', 'meDayPic', 'meDayCopilot'] },
  { title: 'Multi-engine night', columns: ['meNightDual', 'meNightPic', 'meNightCopilot'] },
  { title: 'Cross-country day', columns: ['xcDayDual', 'xcDayPic'] },
  { title: 'Cross-country night', columns: ['xcNightDual', 'xcNightPic'] },
  { title: 'Instrument', columns: ['actualImc', 'hood', 'ftd', 'approaches'] },
  { title: 'Takeoffs & landings', columns: ['dayLandings', 'nightLandings'] },
];

export const isTimeColumn = (c: Column): c is TimeColumn => (TIME_COLUMNS as readonly string[]).includes(c);

/** Totals a line contributes, worked out from its columns. All minutes except the landings. */
export interface Derived {
  dual: number;
  dualNight: number;
  pic: number;
  picNight: number;
  copilot: number;
  copilotNight: number;
  /** The grand total: every flight-time column. */
  total: number;
  night: number;
  multi: number;
  solo: number;
  soloNight: number;
  soloXc: number;
  soloNightLandings: number;
  xcDual: number;
  xcPic: number;
  xcNightDual: number;
  xcNightPic: number;
  /** Actual plus hood, in the aircraft. */
  inst: number;
  /**
   * The paper log does not say whether instrument time was dual, so on a
   * line with dual time it counts as dual up to that line's dual time.
   */
  dualInst: number;
  ftd: number;
}

const derivedCache = new WeakMap<Entry, Derived>();

/** Night time on the line that wasn't PIC, so its night landings weren't all solo. */
export const mixedNight = (e: Pick<Entry, 'seNightDual' | 'meNightDual' | 'meNightCopilot'>) =>
  e.seNightDual + e.meNightDual + e.meNightCopilot > 0;

/** Solo time and solo night landings on a line. */
function soloPart(e: Entry, pic: number, picNight: number, xcPic: number) {
  const landings = (soloNight: number) =>
    soloNight === 0 ? 0 : asksSoloNightLandings(e) ? Math.min(e.soloNightLandings, e.nightLandings) : e.nightLandings;
  const b = e.forward ? e.breakdown : null;
  if (!b) {
    // A flight, or paper totals saved before the questions existed: the Solo tick box.
    return e.solo
      ? { solo: pic, soloNight: picNight, soloXc: xcPic, soloNightLandings: landings(picNight) }
      : { solo: 0, soloNight: 0, soloXc: 0, soloNightLandings: 0 };
  }
  if (b.solo === 'all') return { solo: pic, soloNight: picNight, soloXc: xcPic, soloNightLandings: landings(picNight) };
  if (b.solo === 'some') {
    const soloNight = Math.min(b.soloNight, picNight);
    return {
      solo: Math.min(b.soloDay, pic - picNight) + soloNight,
      soloNight,
      soloXc: Math.min(b.soloXc, xcPic),
      soloNightLandings: landings(soloNight),
    };
  }
  return { solo: 0, soloNight: 0, soloXc: 0, soloNightLandings: 0 };
}

/**
 * Whether the line's night landings could be partly solo and partly not, so
 * the pilot has to say how many were solo.
 */
export function asksSoloNightLandings(e: Entry): boolean {
  if (e.nightLandings === 0) return false;
  const b = e.forward ? e.breakdown : null;
  if (!b) return e.solo && mixedNight(e);
  if (b.solo === 'all') return mixedNight(e);
  return b.solo === 'some' && b.soloNight > 0;
}

/**
 * The part of a line flown on or after `pplDate`, or null when none was.
 * A flight is all one side or the other; paper totals say how much.
 */
export function afterPplPart(e: Entry, pplDate: string): Entry | null {
  if (e.date < pplDate) return null;
  const answer = e.forward ? e.breakdown?.afterPpl : 'all';
  if (answer === 'none') return null;
  if (answer !== 'some' || !e.breakdown) return e;
  const a = e.breakdown.after;
  const part = blankEntry(true, e.date);
  part.id = e.id;
  part.breakdown = null;
  part.seNightDual = a.dualNight;
  part.seDayDual = Math.max(0, a.dual - a.dualNight);
  part.xcNightDual = a.dualNightXc;
  part.xcDayDual = Math.max(0, a.dualXc - a.dualNightXc);
  part.hood = a.dualInst;
  part.ftd = a.ftd;
  part.seNightPic = a.soloNight;
  part.seDayPic = Math.max(0, a.solo - a.soloNight);
  part.solo = true;
  part.nightLandings = a.soloNightLandings;
  part.soloNightLandings = a.soloNightLandings;
  return part;
}

/**
 * Paper totals with the after-PPL question answered. Totals saved before the questions existed meant their Solo tick
 * box for all their PIC time, so that's kept as the solo answer.
 */
export function withAfterPpl(e: Entry, answer: Answer): Entry {
  const b = e.breakdown ?? { ...blankBreakdown(), solo: e.solo ? 'all' : derive(e).pic > 0 ? 'none' : null };
  return { ...e, solo: false, breakdown: { ...b, afterPpl: answer } };
}

/**
 * Paper totals split where the PPL was issued (D73): the totals copied from the page of the PPL flight test become a
 * line of their own, and the rest a second line from the PPL on, so the CPL counts by date instead of by nine boxes.
 * `now` keeps its id and its answers about solo time, which are about the time since. Before the PPL, PIC time could
 * only be solo, on a student pilot permit.
 */
export function splitAtPpl(now: Entry, atPpl: Entry, pplDate: string): { before: Entry; since: Entry } {
  // Built whole: `derive` keeps what it works out for each line, so a line isn't changed once it has been read.
  const pic = derive({ ...atPpl }).pic;
  const before: Entry = {
    ...atPpl,
    forward: true,
    aircraft: now.aircraft,
    registration: now.registration,
    solo: false,
    soloNightLandings: 0,
    breakdown: { ...blankBreakdown(), solo: pic > 0 ? 'all' : null, afterPpl: atPpl.date >= pplDate ? 'none' : null },
  };
  const since: Entry = { ...now, breakdown: { ...(now.breakdown ?? blankBreakdown()), afterPpl: 'all' } };
  for (const c of [...TIME_COLUMNS, ...COUNT_COLUMNS]) since[c] = now[c] - atPpl[c];
  return { before, since };
}

/** Paper totals the CPL counts in full until the pilot says how much came after the PPL (D11). */
export const asksAfterPpl = (e: Entry, pplDate: string) => e.forward && e.date >= pplDate && !e.breakdown?.afterPpl && derive(e).total + e.ftd > 0;

export function derive(e: Entry): Derived {
  const hit = derivedCache.get(e);
  if (hit) return hit;
  const dualNight = e.seNightDual + e.meNightDual;
  const dual = e.seDayDual + e.meDayDual + dualNight;
  const picNight = e.seNightPic + e.meNightPic;
  const pic = e.seDayPic + e.meDayPic + picNight;
  const copilotNight = e.meNightCopilot;
  const copilot = e.meDayCopilot + copilotNight;
  const inst = e.actualImc + e.hood;
  const xcPic = e.xcDayPic + e.xcNightPic;
  const d: Derived = {
    dual,
    dualNight,
    pic,
    picNight,
    copilot,
    copilotNight,
    total: dual + pic + copilot,
    night: dualNight + picNight + copilotNight,
    multi: e.meDayDual + e.meDayPic + e.meDayCopilot + e.meNightDual + e.meNightPic + e.meNightCopilot,
    ...soloPart(e, pic, picNight, xcPic),
    xcDual: e.xcDayDual + e.xcNightDual,
    xcPic,
    xcNightDual: e.xcNightDual,
    xcNightPic: e.xcNightPic,
    inst,
    dualInst: Math.min(inst, dual),
    ftd: e.ftd,
  };
  derivedCache.set(e, d);
  return d;
}

export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
export function today(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** `months` after a YYYY-MM-DD date. The 31st becomes the last day of a shorter month. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const LONG_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' };

/** "March 1, 2028". */
export const dateText = (date: string, language?: Lang) => dateFormat(LONG_DATE, language).format(new Date(`${date}T00:00:00Z`));

export function blankEntry(forward = false, date: string = today()): Entry {
  const e = {
    id: newId(),
    forward,
    date,
    aircraft: '',
    registration: '',
    from: '',
    to: '',
    solo: false,
    soloNightLandings: 0,
    breakdown: forward ? blankBreakdown() : null,
    remarks: '',
  } as Entry;
  for (const c of [...TIME_COLUMNS, ...COUNT_COLUMNS]) e[c] = 0;
  return e;
}

/**
 * Reads a duration typed the way pilots write it: decimal hours ("1.3") or
 * hours and minutes ("1:18"). Blank means zero. Returns minutes, or null when
 * the text is not a duration.
 */
export function parseDuration(text: string): number | null {
  const s = text.trim();
  if (s === '') return 0;
  const hm = /^(\d+):([0-5]\d)$/.exec(s);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2]);
  const dec = /^(\d*)(?:[.,](\d*))?$/.exec(s);
  if (dec && (dec[1] || dec[2])) {
    return Math.round(Number(`${dec[1] || '0'}.${dec[2] || '0'}`) * 60);
  }
  return null;
}

/** Minutes as decimal hours with one decimal, the way a logbook shows them. */
export function formatHours(minutes: number): string {
  return decimal((minutes / 60).toFixed(1));
}

/** Decimal hours when that is exact, otherwise h:mm, so editing never rounds a time away. */
export function durationText(minutes: number): string {
  if (!minutes) return '';
  if (minutes % 6 === 0) return formatHours(minutes);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Like formatHours but never rounds a shortfall down to zero. */
export function formatHoursUp(minutes: number): string {
  return decimal((Math.ceil(minutes / 6) / 10).toFixed(1));
}

/** Errors by field; `time` is for the line as a whole, the rest name a box or a question. */
export type ErrorKey =
  | keyof Entry
  | 'time'
  | 'soloAnswer'
  | 'soloDay'
  | 'soloNight'
  | 'soloXc'
  | 'afterAnswer'
  | `after.${AfterPplField}`
  /** The totals at the PPL, when paper totals are split in two there (D73). */
  | `ppl.${Column | 'time'}`
  | 'pplDate'
  | 'pplIssued';
export type EntryErrors = Partial<Record<ErrorKey, string>>;

export function validateEntry(e: Entry): EntryErrors {
  const err: EntryErrors = {};
  const d = derive(e);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) err.date = t('Enter a date.');
  if (d.total === 0 && e.ftd === 0) err.time = t('Enter the time in one of the flight-time columns, or FTD time.');

  const dualDay = d.dual - d.dualNight;
  const picDay = d.pic - d.picNight;
  if (e.xcDayDual > dualDay) err.xcDayDual = t('More than the day dual time on this line.');
  if (e.xcDayPic > picDay) err.xcDayPic = t('More than the day PIC time on this line.');
  if (e.xcNightDual > d.dualNight) err.xcNightDual = t('More than the night dual time on this line.');
  if (e.xcNightPic > d.picNight) err.xcNightPic = t('More than the night PIC time on this line.');
  if (d.inst > d.total) err.hood = t('Actual plus hood is more than the flight time on this line.');

  if (!e.forward && e.solo && d.pic === 0) err.solo = t('Solo needs PIC time on this line.');
  if (asksSoloNightLandings(e) && e.soloNightLandings > e.nightLandings) {
    err.soloNightLandings = t('Can’t be more than the night takeoffs & landings on this line.');
  }
  if (e.forward && e.breakdown) Object.assign(err, validateBreakdown(e, e.breakdown, d));
  return err;
}

function validateBreakdown(e: Entry, b: Breakdown, d: Derived): EntryErrors {
  const err: EntryErrors = {};
  const over = (what: string) => t('More than the {what} in these totals.', { what });
  if (b.solo === 'some') {
    if (b.soloDay > d.pic - d.picNight) err.soloDay = over(t('day PIC time'));
    if (b.soloNight > d.picNight) err.soloNight = over(t('night PIC time'));
    if (b.soloXc > d.xcPic) err.soloXc = over(t('PIC cross-country'));
  }
  if (b.afterPpl === 'some') {
    const a = b.after;
    const check = (f: AfterPplField, limit: number, what: string) => {
      if (a[f] > limit) err[`after.${f}`] = over(what);
    };
    check('dual', d.dual, t('dual time'));
    check('dualNight', Math.min(d.dualNight, a.dual), t('dual night time'));
    check('dualNightXc', Math.min(e.xcNightDual, a.dualNight), t('dual night cross-country'));
    check('dualXc', d.xcDual, t('dual cross-country'));
    check('dualInst', Math.min(d.dualInst, a.dual), t('dual instrument time'));
    check('ftd', e.ftd, t('FTD time'));
    check('solo', d.solo, t('solo time'));
    check('soloNight', Math.min(d.soloNight, a.solo), t('solo night time'));
    check('soloNightLandings', d.soloNightLandings, t('solo night takeoffs & landings'));
    if (a.dualNightXc > a.dualXc && !err['after.dualXc']) err['after.dualXc'] = t('Include the night cross-country here too.');
  }
  return err;
}

const LONG_FLIGHT = 8 * 60;

/** Allowed, but worth asking about once: one mistyped key changes every figure in the app. */
export function doubtsAbout(e: Entry, today: string): string[] {
  const doubts: string[] = [];
  if (e.date > today) doubts.push(t('That date is in the future.'));
  const total = derive(e).total;
  if (!e.forward && total > LONG_FLIGHT) doubts.push(t('{hours} h on one flight? Did you mean {other}?', { hours: formatHours(total), other: formatHours(Math.round(total / 10)) }));
  return doubts;
}

/** What the form knows of the pilot's licence, for the doubts about PIC time. */
export interface LicenceKnown {
  /** A PPL, CPL or ATPL is ticked in Profile. */
  licensed: boolean;
  /** The PPL's issue date, when given. */
  pplDate: string;
}

/**
 * Choices that don't go together, asked about once in the form like the doubts above (D81): each is almost always a
 * slip, and each would count toward the wrong requirement. The CSV's own count of doubts doesn't include these.
 */
export function choiceDoubts(e: Entry, known: LicenceKnown): string[] {
  if (e.forward) return [];
  const doubts: string[] = [];
  const d = derive(e);
  if (e.solo && e.hood > 0) doubts.push(t('Hood time needs someone beside you keeping watch, so that flight wasn’t solo.'));
  if (e.xcDayDual + e.xcDayPic + e.xcNightDual + e.xcNightPic > 0 && e.to.trim() === '') doubts.push(t('A cross-country with nothing in To: where did you land?'));
  if (d.pic > 0 && !e.solo) {
    if (!known.licensed) doubts.push(t('PIC with no licence ticked in Profile? If you were alone, it’s Solo; if you hold one, tick it in Profile.'));
    else if (known.pplDate && e.date < known.pplDate) doubts.push(t('PIC before your PPL ({date})? If you were alone, it’s Solo.', { date: dateText(known.pplDate) }));
  }
  return doubts;
}

/** A line with FTD time and no flight time: a simulator session. */
export const isFtdOnly = (e: Entry) => derive(e).total === 0 && e.ftd > 0;
