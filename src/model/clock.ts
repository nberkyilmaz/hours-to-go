/**
 * A flight being timed on this device (D59). Only the moment it started is kept, so the clock runs on with the app
 * closed, the phone asleep, or no signal.
 */
import { decimal } from '../i18n';
import type { Entry } from './entry';
import type { Quick } from './quick';

const KEY = 'hours-to-go/flight-clock';
const DRAFT_KEY = 'hours-to-go/flight-clock-draft';

/** What was chosen in the form before the clock was started from it, to open with again on landing. */
export interface ClockDraft {
  entry: Partial<Pick<Entry, 'aircraft' | 'registration' | 'from' | 'to' | 'remarks'>>;
  quick: Omit<Quick, 'time'> | null;
}

/** When the clock was started, or null when it isn't running. */
export function clockStart(): number | null {
  try {
    const kept = Number(localStorage.getItem(KEY));
    return Number.isFinite(kept) && kept > 0 ? kept : null;
  } catch {
    return null;
  }
}

/** Returns when it started. Where storage is refused it still runs for as long as the app stays open. */
export function startClock(now: number = Date.now()): number {
  try {
    localStorage.setItem(KEY, String(now));
  } catch {
    // The caller holds the time for now.
  }
  return now;
}

export function clearClock(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Nothing was kept, then.
  }
}

export function keepClockDraft(draft: ClockDraft | null): void {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Then the form opens empty on landing, as it did before there was a draft.
  }
}

const FIELDS = ['aircraft', 'registration', 'from', 'to', 'remarks'] as const;
const KINDS = ['dual', 'solo', 'pic'];

/** The draft kept with the clock, or null; anything that isn't one is ignored rather than trusted. */
export function clockDraft(): ClockDraft | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
    if (typeof kept !== 'object' || kept === null) return null;
    const { entry, quick } = kept as { entry?: Record<string, unknown>; quick?: Record<string, unknown> | null };
    const fields: ClockDraft['entry'] = {};
    // An empty field is kept too: a cross-country clears To, and the last flight's field mustn't fill it back in.
    for (const f of FIELDS) if (typeof entry?.[f] === 'string') fields[f] = entry[f] as string;
    const q =
      quick && typeof quick === 'object'
        ? {
            kind: KINDS.includes(quick.kind as string) ? (quick.kind as Quick['kind']) : null,
            night: quick.night === true,
            xc: quick.xc === true,
            hood: quick.hood === true,
            hoodTime: typeof quick.hoodTime === 'string' ? quick.hoodTime : '',
            landings: Number.isInteger(quick.landings) && (quick.landings as number) >= 0 ? (quick.landings as number) : 1,
          }
        : null;
    return { entry: fields, quick: q };
  } catch {
    return null;
  }
}

export const clockMinutes = (start: number, now: number = Date.now()) => Math.max(0, Math.round((now - start) / 60_000));

/** As a pilot logs it, in tenths of an hour. */
export const clockHours = (minutes: number) => decimal((Math.round(minutes / 6) / 10).toFixed(1));
