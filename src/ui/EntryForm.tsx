import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AFTER_PPL_FIELDS,
  AFTER_PPL_LABEL,
  COLUMN_LABEL,
  COUNT_COLUMNS,
  FLIGHT_COLUMNS,
  LOG_GROUPS,
  TIME_COLUMNS,
  asksSoloNightLandings,
  blankBreakdown,
  blankEntry,
  choiceDoubts,
  dateText,
  derive,
  doubtsAbout,
  durationText,
  formatHours,
  isTimeColumn,
  newId,
  parseDuration,
  splitAtPpl,
  today,
  validateEntry,
  type AfterPplField,
  type Answer,
  type Column,
  type ColumnGroup,
  type Entry,
  type EntryErrors,
} from '../model/entry';
import { blankQuick, quickFrom, quickText, type Quick, type QuickKind } from '../model/quick';
import type { ClockDraft } from '../model/clock';
import { decimal, t } from '../i18n';

/** Which boxes the form shows. The line underneath is the same in every case. */
export type FormLayout = 'flight' | 'ftd' | 'forward';

export interface Suggestions {
  aircraft: string[];
  registrations: string[];
  places: string[];
}

interface Props {
  initial: Entry;
  isNew: boolean;
  layout: FormLayout;
  suggestions: Suggestions;
  /** The PPL issue date: '' when held but undated, undefined when no PPL is held. */
  pplDate: string | undefined;
  /** A PPL, CPL or ATPL is held: PIC time that isn't solo needs one. */
  licensed: boolean;
  /**
   * Resolves true once saved; the form stays open otherwise. `before` is the line up to the PPL, when paper totals are
   * split there (D73).
   */
  onSave: (entry: Entry, before?: Entry) => Promise<true | null>;
  /** Sets the PPL's issue date, when it's held with none and the totals are split there. */
  onPplDate?: ((date: string) => void) | undefined;
  onClose: () => void;
  /** Only for a line already logged. */
  onDelete?: (() => void) | undefined;
  /** Only for a flight or session already logged: starts a new one from it. */
  onLogAgain?: (() => void) | undefined;
  /** The time from the flight clock, already in the pilot's own decimals. */
  clockTime?: string | undefined;
  /** Only for a new flight with no clock running: starts one instead, keeping what was chosen for the landing. */
  onStartClock?: ((draft: ClockDraft) => void) | undefined;
  /** The choices kept with the clock, when this opens on landing. */
  quickStart?: ClockDraft['quick'] | undefined;
  /** Opened from Progress to say how much of these totals came after the PPL: starts at that question, on Some (D70). */
  askAfterPpl?: boolean | undefined;
}

type ColumnText = Record<Column, string>;
type SoloText = Record<'soloDay' | 'soloNight' | 'soloXc', string>;
type AfterText = Record<AfterPplField, string>;

const countText = (n: number) => (n ? String(n) : '');

function columnText(e: Entry): ColumnText {
  const t = {} as ColumnText;
  for (const c of TIME_COLUMNS) t[c] = durationText(e[c]);
  for (const c of COUNT_COLUMNS) t[c] = countText(e[c]);
  return t;
}

const group = (title: string): ColumnGroup => LOG_GROUPS.find((g) => g.title === title)!;
const SINGLE = [group('Single-engine day'), group('Single-engine night')];
const MULTI = [group('Multi-engine day'), group('Multi-engine night')];
const XC = [group('Cross-country day'), group('Cross-country night')];
const INSTRUMENT = group('Instrument');
const LANDINGS = group('Takeoffs & landings');
const FTD_ONLY: ColumnGroup = { title: 'FTD session', columns: ['ftd', 'approaches'] };

/** One row, with the plain words under whichever is chosen (D49), so the keyboard doesn't hide the rest of the form. */
const KINDS: { kind: QuickKind; label: string; short: string; means: string }[] = [
  { kind: 'dual', label: t('Dual, with an instructor'), short: t('Dual'), means: t('With an instructor beside you.') },
  { kind: 'solo', label: t('Solo'), short: t('Solo'), means: t('Alone in the aircraft.') },
  { kind: 'pic', label: t('PIC, with passengers'), short: 'PIC', means: t('You’re in command, with passengers.') },
];

const TITLE: Record<FormLayout, { add: string; edit: string; discard: string }> = {
  flight: { add: t('Log a flight'), edit: t('Edit flight'), discard: t('Discard this flight?') },
  ftd: { add: t('Log an FTD session'), edit: t('Edit FTD session'), discard: t('Discard this session?') },
  forward: { add: t('Totals from your paper logbook'), edit: t('Totals from your paper logbook'), discard: t('Discard this entry?') },
};

/** What's wrong with a box of hours, in the pilot's own decimals. */
const notHours = () => t('Hours, like {decimal} or 1:18.', { decimal: decimal('1.3') });

/** Reads a box; null when it isn't a number of the right kind. */
const readCount = (s: string) => (s.trim() === '' ? 0 : /^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

export function EntryForm({ initial, isNew, layout, suggestions, pplDate, licensed, onSave, onPplDate, onClose, onDelete, onLogAgain, clockTime, onStartClock, quickStart, askAfterPpl: openAtAfterPpl = false }: Props) {
  const legacy = initial.forward && !initial.breakdown;
  const b0 = initial.breakdown ?? blankBreakdown();
  // Saved with the nine boxes, before totals could be split at the PPL (D73): they stay as they were.
  const nineBoxes = b0.afterPpl === 'some';
  // Solo is a tick on the line as well as a choice in the quick form: landed with the clock, the choice comes back from
  // what was kept, and the tick has to come with it.
  const [entry, setEntry] = useState<Entry>(() => (quickStart?.kind ? { ...initial, solo: quickStart.kind === 'solo' } : initial));
  // Null is the paper columns: a flight that doesn't fit the quick form opens there.
  const [quick, setQuick] = useState<Quick | null>(() => {
    if (layout !== 'flight') return null;
    const flown = quickFrom(initial);
    if (!isNew) return flown;
    // A new line can start already filled in: flown again, or the suggested next flight. One the
    // quick form can't show goes to the columns, or what it can't show would be saved unseen.
    if (!flown && [...TIME_COLUMNS, ...COUNT_COLUMNS].some((c) => initial[c] > 0)) return null;
    const first = quickStart ? { ...quickStart, time: '' } : flown ? { ...flown, landings: flown.landings || 1 } : blankQuick();
    return clockTime ? { ...first, time: clockTime } : first;
  });
  const [showWhere, setShowWhere] = useState((!initial.aircraft && !initial.registration) || (quick?.xc === true && !initial.to));
  const [text, setText] = useState<ColumnText>(() => ({ ...columnText(initial), ...(quick && isNew ? quickText(quick) : {}) }));
  const [soloAnswer, setSoloAnswer] = useState<Answer | null>(legacy ? (initial.solo ? 'all' : null) : b0.solo);
  const [soloText, setSoloText] = useState<SoloText>({
    soloDay: durationText(b0.soloDay),
    soloNight: durationText(b0.soloNight),
    soloXc: durationText(b0.soloXc),
  });
  const [soloLandings, setSoloLandings] = useState(() => countText(initial.soloNightLandings));
  const [afterAnswer, setAfterAnswer] = useState<Answer | null>(b0.afterPpl ?? (openAtAfterPpl ? 'some' : null));
  const [afterText, setAfterText] = useState<AfterText>(() => {
    const t = {} as AfterText;
    for (const f of AFTER_PPL_FIELDS) t[f] = f === 'soloNightLandings' ? countText(b0.after[f]) : durationText(b0.after[f]);
    return t;
  });
  // "Some of it": the totals on the page of the PPL flight test, which become a line of their own (D73).
  const [pplText, setPplText] = useState<ColumnText>(() => columnText(blankEntry(true)));
  const [pplLineDate, setPplLineDate] = useState(pplDate ?? '');
  // The PPL's date when it has none yet, kept here until the totals are saved: a date box has a whole date in it after
  // the first figure of the year, and saving each one would leave the year 0002 in Profile.
  const [pplIssued, setPplIssued] = useState('');
  const issued = pplDate || pplIssued;
  const [pplLineId] = useState(newId);
  const [errors, setErrors] = useState<EntryErrors>({});
  const [saving, setSaving] = useState(false);
  const [showMulti, setShowMulti] = useState(() => MULTI.some((g) => g.columns.some((c) => initial[c] > 0)));
  // What the last Save asked about, so that saving again means "yes, keep it".
  const [doubts, setDoubts] = useState<string[]>([]);
  const doubtsOf = (e: Entry) => [...doubtsAbout(e, today()), ...choiceDoubts(e, { licensed, pplDate: pplDate ?? '' })];
  const [asking, setAsking] = useState(false);
  // Counts the failed saves, so each one takes the pilot to what's wrong.
  const [tried, setTried] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLFormElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inHistory = useRef(false);
  const opener = useRef<HTMLElement | null>(null);

  const typed = JSON.stringify({ entry, text, soloAnswer, soloText, soloLandings, afterAnswer, afterText, pplText, pplLineDate, pplIssued });
  const [opened] = useState(typed);
  const changed = useRef(false);
  changed.current = typed !== opened;

  /** Leaves the form, and takes the history entry that lets Back close it with it. */
  const leave = () => {
    if (inHistory.current) {
      inHistory.current = false;
      window.history.back();
    }
    onClose();
  };
  /** Leaves for a new form. It must wait for Back to finish, or the new form's history entry is the one undone. */
  const leaveThen = (next: () => void) => {
    if (inHistory.current) {
      inHistory.current = false;
      const onPop = () => {
        window.removeEventListener('popstate', onPop);
        next();
      };
      window.addEventListener('popstate', onPop);
      window.history.back();
      onClose();
    } else {
      onClose();
      next();
    }
  };
  /** Cancel, Esc, the backdrop or Back: nothing typed goes without asking. */
  const tryClose = () => {
    if (changed.current) setAsking(true);
    else leave();
  };

  // A native modal: focus stays in it and the page behind is inert. Focus goes to the sheet, not a
  // box, because a box would raise a phone's keyboard or date wheel before anything is chosen.
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!d.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    // Asked for from Progress: straight to the question, which is at the foot of a long form.
    const question = openAtAfterPpl ? d.querySelector<HTMLElement>('#sec-after-ppl') : null;
    if (question) {
      // Only the form's body scrolls: scrollIntoView would move the whole sheet, Cancel with it.
      const b = body.current;
      if (b) b.scrollTop += question.getBoundingClientRect().top - b.getBoundingClientRect().top - 8;
      d.querySelector<HTMLElement>('#f-ppl-issued, #p-seDayDual, #f-after-dual')?.focus({ preventScroll: true });
      return;
    }
    // A new flight starts at the time, the one thing that's always needed. One being changed, or landed with the
    // clock's time, has it already: a phone's keyboard would only cover what's there to check.
    ((isNew && !clockTime ? d.querySelector<HTMLElement>('#q-time') : null) ?? sheet.current)?.focus();
  }, []);

  // A phone's keyboard covers the screen without resizing it, so the sheet follows what's still
  // visible, and Save stays above the keys.
  useEffect(() => {
    const view = window.visualViewport;
    const d = dialog.current;
    if (!view || !d) return;
    const fit = () => {
      d.style.setProperty('--sheet-height', `${view.height}px`);
      d.style.setProperty('--sheet-top', `${view.offsetTop}px`);
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, []);

  // After the modal has gone: until then the page behind it can't take focus.
  useEffect(() => () => opener.current?.focus(), []);

  // On a phone Back is the natural way out, and without this it would leave the app with the flight.
  useEffect(() => {
    if (!inHistory.current) {
      window.history.pushState({ sheet: true }, '');
      inHistory.current = true;
    }
    const onBack = () => {
      if (!inHistory.current) return;
      inHistory.current = false;
      if (changed.current) {
        window.history.pushState({ sheet: true }, '');
        inHistory.current = true;
        setAsking(true);
      } else {
        onClose();
      }
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [onClose]);

  // A failed save goes to the first thing wrong; the message can be well below the fold.
  useEffect(() => {
    if (tried === 0) return;
    const wrong = body.current?.querySelector<HTMLElement>('.field-error, .has-error');
    if (!wrong) return;
    wrong.scrollIntoView?.({ block: 'center' });
    const scope = wrong.closest('fieldset, .field, .form-section');
    const box = scope?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? scope?.querySelector<HTMLElement>('input, select, textarea');
    box?.focus({ preventScroll: true });
  }, [tried]);

  const set = <K extends keyof Entry>(k: K, v: Entry[K]) => setEntry((e) => ({ ...e, [k]: v }));
  const setColumn = (c: Column, v: string) => setText((t) => ({ ...t, [c]: v }));
  const setPplColumn = (c: Column, v: string) => setPplText((t) => ({ ...t, [c]: v }));
  const changeQuick = (next: Partial<Quick>) => {
    if (!quick) return;
    const q = { ...quick, ...next };
    setQuick(q);
    setText((t) => ({ ...t, ...quickText(q) }));
    setEntry((e) => ({ ...e, solo: q.kind === 'solo' }));
  };
  const forward = layout === 'forward';
  const ftd = layout === 'ftd';

  /** The line as the boxes stand, and the boxes that don't hold a number. */
  const build = (): { line: Entry; bad: EntryErrors } => {
    const line: Entry = { ...entry };
    const bad: EntryErrors = {};
    for (const c of TIME_COLUMNS) {
      const m = parseDuration(text[c]);
      if (m === null) bad[c] = notHours();
      line[c] = m ?? 0;
    }
    for (const c of COUNT_COLUMNS) {
      const n = readCount(text[c]);
      if (n === null) bad[c] = t('A whole number.');
      line[c] = n ?? 0;
    }
    const landings = readCount(soloLandings);
    if (landings === null) bad.soloNightLandings = t('A whole number.');
    line.soloNightLandings = landings ?? 0;
    if (!forward) {
      line.breakdown = null;
      return { line, bad };
    }
    const b = blankBreakdown();
    b.solo = soloAnswer;
    if (soloAnswer === 'some') {
      for (const k of ['soloDay', 'soloNight', 'soloXc'] as const) {
        const m = parseDuration(soloText[k]);
        if (m === null) bad[k] = notHours();
        b[k] = m ?? 0;
      }
    }
    b.afterPpl = afterAnswer;
    if (afterAnswer === 'some') {
      for (const f of AFTER_PPL_FIELDS) {
        const n = f === 'soloNightLandings' ? readCount(afterText[f]) : parseDuration(afterText[f]);
        if (n === null) bad[`after.${f}`] = f === 'soloNightLandings' ? t('A whole number.') : notHours();
        b.after[f] = n ?? 0;
      }
    }
    line.solo = false;
    line.breakdown = b;
    return { line, bad };
  };

  /** The totals at the PPL as the boxes stand, and the two lines they make with the totals now (D73). */
  const split = (now: Entry) => {
    const atPpl = blankEntry(true, pplLineDate || pplIssued);
    atPpl.id = pplLineId;
    const bad: EntryErrors = {};
    for (const c of TIME_COLUMNS) {
      const m = parseDuration(pplText[c]);
      if (m === null) bad[`ppl.${c}`] = notHours();
      atPpl[c] = m ?? 0;
    }
    for (const c of COUNT_COLUMNS) {
      const n = readCount(pplText[c]);
      if (n === null) bad[`ppl.${c}`] = t('A whole number.');
      atPpl[c] = n ?? 0;
    }
    return { ...splitAtPpl(now, atPpl, issued ?? ''), atPpl, bad };
  };

  const { line: whole, bad: wholeBad } = build();
  // The columns of a flight that fits the quick form again, or has no time in it yet, can go back to it.
  const unflown = TIME_COLUMNS.every((c) => whole[c] === 0) && whole.approaches === 0 && !(whole.dayLandings && whole.nightLandings);
  const landedOnly = unflown ? { ...blankQuick(), night: whole.nightLandings > 0, landings: whole.dayLandings || whole.nightLandings } : null;
  const backToQuick = layout === 'flight' && !quick && Object.keys(wholeBad).length === 0 ? (quickFrom(whole) ?? landedOnly) : null;
  const wholeTotal = derive(whole).total + whole.ftd;
  const askAfterPpl = forward && pplDate !== undefined && (pplDate === '' || entry.date >= pplDate) && wholeTotal > 0;
  const splitting = askAfterPpl && afterAnswer === 'some' && !nineBoxes;
  const parts = splitting ? split(whole) : null;
  // Split, the questions about solo time are about the time since the PPL: before it, PIC time was all solo.
  const preview = parts ? parts.since : whole;
  const d = derive(preview);
  const askSolo = forward && d.pic > 0;
  const askLandings = asksSoloNightLandings(preview);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const { line: now, bad } = build();
    if (forward && now.breakdown) {
      // A question that doesn't apply to these totals has no answer to keep.
      if (!askSolo) now.breakdown.solo = null;
      if (!askAfterPpl) now.breakdown.afterPpl = null;
    }
    if (!askLandings) now.soloNightLandings = 0;
    const errs: EntryErrors = { ...bad };
    const parted = splitting ? split(now) : null;
    const line = parted ? parted.since : now;
    if (parted) Object.assign(errs, splitErrors(now, parted.atPpl, parted.since, parted.bad, issued ?? ''));
    if (parted && pplDate === '' && pplIssued) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(pplIssued) || pplIssued > today() || pplIssued < '1950-01-01') errs.pplIssued = t('Enter a date.');
      else if (pplIssued > now.date) errs.pplIssued = t('That’s after the date of these totals, so none of them came after your PPL: pick None of it.');
    }
    if (askSolo && !soloAnswer) errs.soloAnswer = t('Pick one, so the solo requirements count the right time.');
    if (askLandings && soloLandings.trim() === '') errs.soloNightLandings = t('Enter how many were solo (0 if none).');
    if (askAfterPpl && !afterAnswer) errs.afterAnswer = t('Pick one, so the CPL counts only what came after your PPL.');
    if (quick && !quick.kind) errs.time = t('Choose Dual, Solo or PIC, and enter the time.');
    // Split, what's wrong with the time since shows at the totals at the PPL, where it comes from.
    const all = { ...(parted ? validateEntry(now) : validateEntry(line)), ...errs };
    setErrors(all);
    if (Object.keys(all).length > 0) {
      if (MULTI.some((g) => g.columns.some((c) => all[c]))) setShowMulti(true);
      // Anything else wrong is in a box the quick form doesn't show.
      if (Object.keys(all).some((k) => !['time', 'hood', 'date'].includes(k))) setQuick(null);
      if (all.date) setShowWhere(true);
      setTried((n) => n + 1);
      return;
    }
    const found = doubtsOf(line);
    if (found.join() !== doubts.join()) {
      setDoubts(found);
      if (found.length > 0) return;
    }
    setSaving(true);
    if (parted && pplDate === '' && pplIssued) onPplDate?.(pplIssued);
    const ok = await onSave(line, parted?.before);
    setSaving(false);
    if (ok) leave();
  };

  const groupInputs = (g: ColumnGroup) => <ColumnInputs key={g.title} group={g} text={text} errorOf={(c) => errors[c]} onChange={setColumn} />;
  const pplInputs = (g: ColumnGroup) => (
    <ColumnInputs key={g.title} prefix="p" srPrefix={t('At your PPL: ')} group={g} text={pplText} errorOf={(c) => errors[`ppl.${c}`]} onChange={setPplColumn} />
  );

  const landingsQuestion = askLandings && (
    <Field id="f-solo-ldg" label={t('How many of the {n} night takeoffs & landings were solo?', { n: preview.nightLandings })} error={errors.soloNightLandings}>
      <input
        id="f-solo-ldg"
        className="narrow"
        inputMode="numeric"
        autoComplete="off"
        value={soloLandings}
        onChange={(e) => setSoloLandings(e.target.value)}
        aria-invalid={errors.soloNightLandings ? true : undefined}
        aria-describedby={errors.soloNightLandings ? 'f-solo-ldg-err' : undefined}
      />
      <p className="hint">{t('The paper log doesn’t say which were yours alone. The night rating and the CPL each need 10 solo.')}</p>
    </Field>
  );

  const problems = Object.keys(errors).length;
  const stillDoubtful = doubts.length > 0 && doubts.join() === doubtsOf(preview).join();
  const timeError = errors.time && <p className="field-error">{errors.time}</p>;

  const whereFields = (
    <>
      <div className="grid-2">
        <Field id="f-date" label={forward ? t('Date of the last flight in these totals') : t('Date')} error={errors.date}>
          <input
            id="f-date"
            type="date"
            value={entry.date}
            onChange={(e) => set('date', e.target.value)}
            required
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={errors.date ? 'f-date-err' : undefined}
          />
        </Field>
        <Field id="f-aircraft" label={ftd ? t('Device') : forward ? t('Aircraft type (blank for all types)') : t('Aircraft type')}>
          <input
            id="f-aircraft"
            list="dl-aircraft"
            placeholder={ftd ? t('e.g. Redbird FMX') : t('e.g. C172, PA-28')}
            autoComplete="off"
            value={entry.aircraft}
            onChange={(e) => set('aircraft', e.target.value)}
          />
        </Field>
      </div>
      {layout === 'flight' && (
        <div className="grid-3">
          <Field id="f-reg" label={t('Registration')}>
            <input
              id="f-reg"
              list="dl-reg"
              autoComplete="off"
              autoCapitalize="characters"
              value={entry.registration}
              onChange={(e) => set('registration', e.target.value.toUpperCase())}
            />
          </Field>
          <Field id="f-from" label={t('From')}>
            <input id="f-from" list="dl-place" autoComplete="off" autoCapitalize="characters" value={entry.from} onChange={(e) => set('from', e.target.value.toUpperCase())} />
          </Field>
          <Field id="f-to" label={t('To')}>
            <input id="f-to" list="dl-place" autoComplete="off" autoCapitalize="characters" value={entry.to} onChange={(e) => set('to', e.target.value.toUpperCase())} />
          </Field>
        </div>
      )}
    </>
  );

  const route = entry.from || entry.to ? `${entry.from || '—'} → ${entry.to || '—'}` : '';
  const where = [entry.date === today() ? t('Today') : dateText(entry.date), [entry.aircraft, entry.registration].filter(Boolean).join(' '), route].filter(Boolean).join(' · ');

  const remarks = (
    <Field id="f-remarks" label={t('Remarks')}>
      <textarea id="f-remarks" rows={2} value={entry.remarks} onChange={(e) => set('remarks', e.target.value)} />
    </Field>
  );

  const quickView = quick && (
    <div className="quick">
      {showWhere ? (
        whereFields
      ) : (
        <button type="button" className="quick-where" onClick={() => setShowWhere(true)}>
          <span>{where}</span>
          <span className="quick-change">{t('Change')}</span>
        </button>
      )}
      <fieldset className="quick-group">
        <legend>{t('Who was flying')}</legend>
        <div className="choices one-row">
          {KINDS.map(({ kind, label, short }) => (
            <label key={kind} className={`choice${quick.kind === kind ? ' is-on' : ''}`}>
              <input type="radio" name="q-kind" value={kind} checked={quick.kind === kind} aria-label={label} onChange={() => changeQuick({ kind })} />
              {short}
            </label>
          ))}
        </div>
        {quick.kind && <p className="hint">{KINDS.find((k) => k.kind === quick.kind)!.means}</p>}
      </fieldset>
      <div className="quick-numbers">
        <div className={`field${errors.time ? ' has-error' : ''}`}>
          <label htmlFor="q-time">{t('Flight time, in hours')}</label>
          <input
            id="q-time"
            className="quick-time"
            inputMode="decimal"
            placeholder={t('e.g. {n}', { n: decimal('1.3') })}
            autoComplete="off"
            value={quick.time}
            onChange={(e) => changeQuick({ time: e.target.value })}
            aria-invalid={errors.time ? true : undefined}
          />
          {clockTime && <p className="hint">{t('From the clock')}</p>}
          <MinutesHint text={quick.time} />
          {timeError}
        </div>
        <div className="quick-landings">
          <span id="q-landings">{t('Landings')}</span>
          <div className="stepper" role="group" aria-labelledby="q-landings">
            <button type="button" aria-label={t('One fewer landing')} disabled={quick.landings === 0} onClick={() => changeQuick({ landings: quick.landings - 1 })}>
              −
            </button>
            <output aria-live="polite">{quick.landings}</output>
            <button type="button" aria-label={t('One more landing')} onClick={() => changeQuick({ landings: quick.landings + 1 })}>
              +
            </button>
          </div>
        </div>
      </div>
      <fieldset className="quick-group">
        <legend>{t('Also')}</legend>
        <div className="choices">
          <label className={`choice${quick.night ? ' is-on' : ''}`}>
            <input type="checkbox" checked={quick.night} onChange={(e) => changeQuick({ night: e.target.checked })} />
            {t('Night')}
          </label>
          <label className={`choice${quick.xc ? ' is-on' : ''}`}>
            <input
              type="checkbox"
              checked={quick.xc}
              onChange={(e) => {
                changeQuick({ xc: e.target.checked });
                if (e.target.checked) {
                  // A cross-country goes somewhere else, so the pre-filled destination can't be right.
                  setShowWhere(true);
                  if (entry.to === entry.from) set('to', '');
                  requestAnimationFrame(() => document.getElementById('f-to')?.focus());
                }
              }}
            />
            {t('Cross-country')}
          </label>
          <label className={`choice${quick.hood ? ' is-on' : ''}`}>
            <input type="checkbox" checked={quick.hood} onChange={(e) => changeQuick({ hood: e.target.checked })} />
            {t('Hood')}
          </label>
        </div>
      </fieldset>
      {quick.hood && (
        <div className={`field${errors.hood ? ' has-error' : ''}`}>
          <label htmlFor="q-hood">{t('Time under the hood, in hours')}</label>
          <input
            id="q-hood"
            className="narrow"
            inputMode="decimal"
            placeholder={quick.time || t('All of it')}
            autoComplete="off"
            value={quick.hoodTime}
            onChange={(e) => changeQuick({ hoodTime: e.target.value })}
            aria-invalid={errors.hood ? true : undefined}
          />
          <MinutesHint text={quick.hoodTime} />
          {errors.hood && <p className="field-error">{errors.hood}</p>}
        </div>
      )}
      {remarks}
      {onStartClock && (
        <button
          type="button"
          className="link quick-columns"
          onClick={() => {
            // What's chosen so far comes back on landing, with the time from the clock.
            const { time: _, ...choices } = quick;
            const draft: ClockDraft = { entry: { aircraft: entry.aircraft, registration: entry.registration, from: entry.from, to: entry.to, remarks: entry.remarks }, quick: choices };
            leaveThen(() => onStartClock(draft));
          }}
        >
          {t('Flying now? Start the clock')}
        </button>
      )}
      <button type="button" className="link quick-columns" onClick={() => setQuick(null)}>
        {t('Paper columns')}
      </button>
    </div>
  );

  return (
    <dialog
      ref={dialog}
      className="sheet-backdrop"
      aria-labelledby="entry-title"
      onClick={(e) => e.target === e.currentTarget && tryClose()}
      onCancel={(e) => {
        // Esc: the same as Cancel, and a second Esc while asking keeps typing.
        e.preventDefault();
        if (asking) setAsking(false);
        else tryClose();
      }}
      onClose={() => {
        // Only the browser closes it, on a repeated Esc. It stays open until the pilot has answered.
        dialog.current?.showModal?.();
        tryClose();
      }}
    >
      <form ref={sheet} className="sheet" tabIndex={-1} onSubmit={submit} noValidate>
        <div className="sheet-head">
          <h2 id="entry-title">{isNew ? TITLE[layout].add : TITLE[layout].edit}</h2>
          <button type="button" className="link" onClick={tryClose}>
            {t('Cancel')}
          </button>
        </div>

        <div className="sheet-body" ref={body}>
          {forward && (
            <p className="hint-box">
              {t('Copy the “total to date” line from the last page of your paper logbook, box for box. A few questions underneath cover what the paper columns don’t show. To keep totals by aircraft type, add one of these per type.')}
            </p>
          )}
          {ftd && <p className="hint-box">{t('FTD time counts as instrument ground time with an instructor. It is not flight time.')}</p>}

          {quickView}
          {!quick && whereFields}
          {backToQuick && (
            <button
              type="button"
              className="link quick-back"
              onClick={() => {
                setQuick(backToQuick);
                setText((now) => ({ ...now, ...quickText(backToQuick) }));
                setEntry((e) => ({ ...e, solo: backToQuick.kind === 'solo' }));
                setErrors({});
              }}
            >
              {t('Back to the quick form')}
            </button>
          )}
          {!quick && !forward && !ftd && (
            <details className="glossary">
              <summary>{t('What the columns mean')}</summary>
              <dl>
                <dt>{t('Dual')}</dt>
                <dd>{t('Flying with an instructor teaching you.')}</dd>
                <dt>{t('PIC')}</dt>
                <dd>{t('Pilot-in-command: you’re in charge, alone or with others aboard. Solo time goes here, with the tick below.')}</dd>
                <dt>{t('Actual IMC')}</dt>
                <dd>{t('Flown on instruments in real cloud.')}</dd>
                <dt>{t('Hood')}</dt>
                <dd>{t('Flown on instruments with your view outside blocked.')}</dd>
                <dt>{t('FTD')}</dt>
                <dd>{t('A flight training device: a simulator on the ground. It isn’t flight time.')}</dd>
                <dt>{t('IFR approaches')}</dt>
                <dd>{t('Instrument approaches you flew.')}</dd>
              </dl>
            </details>
          )}

          {quick ? null : ftd ? (
            <section className="form-section">
              <div className="col-groups">{groupInputs(FTD_ONLY)}</div>
              {timeError}
            </section>
          ) : (
            <>
              <section className="form-section" aria-labelledby="sec-time">
                <h3 id="sec-time">{t('Flight time')}</h3>
                {timeError}
                <div className="col-groups">{SINGLE.map(groupInputs)}</div>
                {showMulti ? (
                  <div className="col-groups">{MULTI.map(groupInputs)}</div>
                ) : (
                  <button type="button" className="link" onClick={() => setShowMulti(true)}>
                    {t('+ Multi-engine time')}
                  </button>
                )}
                {!forward && (
                  <>
                    <label className="toggle">
                      <input type="checkbox" checked={entry.solo} onChange={(e) => set('solo', e.target.checked)} />
                      <span>{t('Solo flight: you were the only person on board')}</span>
                    </label>
                    {errors.solo && <p className="field-error">{errors.solo}</p>}
                  </>
                )}
              </section>

              <section className="form-section" aria-labelledby="sec-xc">
                <h3 id="sec-xc">{t('Cross-country')}</h3>
                <p className="hint">{t('Part of the flight time above, logged again here. It isn’t added to the total.')}</p>
                <div className="col-groups">{XC.map(groupInputs)}</div>
              </section>

              <div className="col-groups">
                {groupInputs(INSTRUMENT)}
                {groupInputs(LANDINGS)}
              </div>
              {!forward && landingsQuestion}
            </>
          )}

          {forward && (askSolo || askAfterPpl) && (
            <section className="form-section questions" aria-labelledby="sec-questions">
              <h3 id="sec-questions">{t('What your paper log doesn’t separate')}</h3>

              {askSolo && (
                <Question
                  name="solo"
                  legend={
                    splitting
                      ? t('How much of your {hours} h of PIC time since your PPL was solo, with nobody else on board?', { hours: formatHours(d.pic) })
                      : t('How much of your {hours} h of PIC time was solo, with nobody else on board?', { hours: formatHours(d.pic) })
                  }
                  value={soloAnswer}
                  onChange={setSoloAnswer}
                  labels={{ all: t('All of it'), none: t('None of it'), some: t('Some of it') }}
                  error={errors.soloAnswer}
                >
                  {soloAnswer === 'some' && (
                    <div className="col-inputs three">
                      {(
                        [
                          ['soloDay', t('Solo by day')],
                          ['soloNight', t('Solo at night')],
                          ['soloXc', t('Solo cross-country')],
                        ] as const
                      ).map(([k, label]) => (
                        <SmallInput
                          key={k}
                          id={`f-${k}`}
                          label={label}
                          value={soloText[k]}
                          error={errors[k]}
                          onChange={(v) => setSoloText((t) => ({ ...t, [k]: v }))}
                        />
                      ))}
                    </div>
                  )}
                </Question>
              )}
              {landingsQuestion}

              {askAfterPpl && (
                <Question
                  id="sec-after-ppl"
                  name="after-ppl"
                  legend={pplDate ? t('How much of these totals did you fly after your PPL was issued ({date})?', { date: dateText(pplDate) }) : t('How much of these totals did you fly after your PPL was issued?')}
                  value={afterAnswer}
                  onChange={setAfterAnswer}
                  labels={{ none: t('None of it'), all: t('All of it'), some: nineBoxes ? t('Some of it') : t('Some: it goes past my PPL') }}
                  order={['none', 'all', 'some']}
                  error={errors.afterAnswer}
                  hint={t("Only the CPL needs this: its 65 h of training must come after the PPL. The night rating and IFR count everything.")}
                >
                  {afterAnswer === 'some' && nineBoxes && (
                    <>
                      <p className="hint">
                        {t('Tip: take the “total to date” on the page where you passed your PPL flight test away from today’s. Leave a box blank for none.')}
                      </p>
                      <div className="col-inputs three">
                        {AFTER_PPL_FIELDS.map((f) => (
                          <SmallInput
                            key={f}
                            id={`f-after-${f}`}
                            label={t(AFTER_PPL_LABEL[f])}
                            srPrefix={t('After your PPL: ')}
                            count={f === 'soloNightLandings'}
                            value={afterText[f]}
                            error={errors[`after.${f}`]}
                            onChange={(v) => setAfterText((t) => ({ ...t, [f]: v }))}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  {splitting && (
                    <div className="ppl-split">
                      <p className="hint">
                        {t('Copy the “total to date” from the page where you passed your PPL flight test, box for box. It’s kept as a line of its own, and the rest as a second line from your PPL on, which is what the CPL counts.')}
                      </p>
                      {pplDate === '' && onPplDate && (
                        <Field id="f-ppl-issued" label={t('When did you get your PPL?')} error={errors.pplIssued}>
                          <input
                            id="f-ppl-issued"
                            type="date"
                            max={today()}
                            value={pplIssued}
                            onChange={(e) => setPplIssued(e.target.value)}
                            aria-invalid={errors.pplIssued ? true : undefined}
                            aria-describedby={errors.pplIssued ? 'f-ppl-issued-err' : undefined}
                          />
                        </Field>
                      )}
                      <Field id="f-ppl-line" label={t('Date of the last flight in those totals')} error={errors.pplDate}>
                        <input
                          id="f-ppl-line"
                          type="date"
                          max={entry.date}
                          value={pplLineDate || pplIssued}
                          onChange={(e) => setPplLineDate(e.target.value)}
                          aria-invalid={errors.pplDate ? true : undefined}
                          aria-describedby={errors.pplDate ? 'f-ppl-line-err' : undefined}
                        />
                      </Field>
                      {errors['ppl.time'] && <p className="field-error">{errors['ppl.time']}</p>}
                      <div className="col-groups">{SINGLE.map(pplInputs)}</div>
                      {showMulti && <div className="col-groups">{MULTI.map(pplInputs)}</div>}
                      <div className="col-groups">{XC.map(pplInputs)}</div>
                      <div className="col-groups">
                        {pplInputs(INSTRUMENT)}
                        {pplInputs(LANDINGS)}
                      </div>
                      {parts && derive(parts.atPpl).total > 0 && (
                        <p className="split-sum" role="status">
                          {t('Up to your PPL: {before} h. Since: {since} h, which the CPL counts.', { before: formatHours(derive(parts.atPpl).total), since: formatHours(Math.max(0, derive(parts.since).total)) })}
                        </p>
                      )}
                    </div>
                  )}
                </Question>
              )}
            </section>
          )}

          {!quick && remarks}
          {onLogAgain && (
            <button type="button" className="link sheet-delete" onClick={() => leaveThen(onLogAgain)}>
              {t('Log this flight again')}
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className="link danger sheet-delete"
              onClick={() => {
                leave();
                onDelete();
              }}
            >
              {t('Delete this entry')}
            </button>
          )}
        </div>

        <div className="sheet-foot">
          {asking ? (
            <>
              <p className="form-message" role="alert">
                {isNew ? TITLE[layout].discard : t('Discard your changes?')}
              </p>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                {t('Keep editing')}
              </button>
              <button type="button" className="btn danger" onClick={leave}>
                {t('Discard')}
              </button>
            </>
          ) : (
            <>
              {problems > 0 && (
                <p className="form-message is-problem" role="alert">
                  {problems === 1 ? t('1 thing to fix') : t('{n} things to fix', { n: problems })}
                </p>
              )}
              {problems === 0 && stillDoubtful && (
                <p className="form-message is-doubt" role="alert">
                  {doubts.join('\n')}
                </p>
              )}
              {!ftd && !quick && (
                <span className="line-total">
                  {t('Flight time on this line:')}{' '}<strong>{formatHours(FLIGHT_COLUMNS.reduce((t, c) => t + whole[c], 0))}{' '}{t('h')}</strong>
                </span>
              )}
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? t('Saving…') : stillDoubtful ? t('Save anyway') : t('Save')}
              </button>
            </>
          )}
        </div>

        <datalist id="dl-aircraft">
          {suggestions.aircraft.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <datalist id="dl-reg">
          {suggestions.registrations.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <datalist id="dl-place">
          {suggestions.places.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      </form>
    </dialog>
  );
}

function Question({
  id,
  name,
  legend,
  value,
  onChange,
  labels,
  order = ['all', 'none', 'some'],
  error,
  hint,
  children,
}: {
  id?: string;
  name: string;
  legend: string;
  value: Answer | null;
  onChange: (a: Answer) => void;
  labels: Record<Answer, string>;
  order?: Answer[];
  error?: string | undefined;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <fieldset id={id} className={`question${error ? ' has-error' : ''}`}>
      <legend>{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <div className="choices">
        {order.map((a) => (
          <label key={a} className={`choice${value === a ? ' is-on' : ''}`}>
            <input type="radio" name={name} value={a} checked={value === a} onChange={() => onChange(a)} />
            {labels[a]}
          </label>
        ))}
      </div>
      {error && <p className="field-error">{error}</p>}
      {children}
    </fieldset>
  );
}

function SmallInput({
  id,
  label,
  value,
  onChange,
  error,
  srPrefix,
  count = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
  srPrefix?: string;
  count?: boolean;
}) {
  return (
    <div className={`field compact${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>
        {srPrefix && <span className="sr-only">{srPrefix}</span>}
        {label}
      </label>
      <input
        id={id}
        inputMode={count ? 'numeric' : 'decimal'}
        placeholder={count ? '0' : decimal('0.0')}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
      />
      {error && (
        <p className="field-error" id={`${id}-err`}>
          {error}
        </p>
      )}
    </div>
  );
}

function ColumnInputs({
  group,
  text,
  errorOf,
  onChange,
  prefix = 'f',
  srPrefix = '',
}: {
  group: ColumnGroup;
  text: ColumnText;
  errorOf: (c: Column) => string | undefined;
  onChange: (c: Column, v: string) => void;
  /** Ids are `{prefix}-{column}`: the totals at the PPL have boxes of their own (D73). */
  prefix?: string;
  srPrefix?: string;
}) {
  return (
    <fieldset className="col-group">
      <legend>{t(group.title)}</legend>
      <div className="col-inputs" style={{ gridTemplateColumns: `repeat(${group.columns.length}, minmax(0, 1fr))` }}>
        {group.columns.map((c) => (
          <div key={c} className={`field compact${errorOf(c) ? ' has-error' : ''}`}>
            <label htmlFor={`${prefix}-${c}`}>
              <span className="sr-only">
                {srPrefix}
                {t(group.title)}{' '}
              </span>
              {t(COLUMN_LABEL[c])}
            </label>
            <input
              id={`${prefix}-${c}`}
              inputMode={isTimeColumn(c) ? 'decimal' : 'numeric'}
              placeholder={isTimeColumn(c) ? decimal('0.0') : '0'}
              autoComplete="off"
              value={text[c]}
              onChange={(e) => onChange(c, e.target.value)}
              aria-invalid={errorOf(c) ? true : undefined}
              aria-describedby={errorOf(c) ? `${prefix}-${c}-err` : undefined}
            />
          </div>
        ))}
      </div>
      {group.columns.map((c) => {
        const error = errorOf(c);
        return (
          error && (
            <p key={c} className="field-error" id={`${prefix}-${c}-err`}>
              {error}
            </p>
          )
        );
      })}
    </fieldset>
  );
}

/**
 * What's wrong with paper totals split at the PPL (D73): the totals at the PPL more than the totals now, or the time
 * between them that can't be. All of it shows at the boxes of the totals at the PPL, since that's what was just typed.
 */
/** The boxes the totals at the PPL have: only these can show an error of their own. */
const PPL_BOXES: ReadonlySet<string> = new Set([...TIME_COLUMNS, ...COUNT_COLUMNS]);

function splitErrors(now: Entry, atPpl: Entry, since: Entry, bad: EntryErrors, pplDate: string): EntryErrors {
  const err: EntryErrors = { ...bad };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(atPpl.date)) err.pplDate = t('Enter a date.');
  else if (atPpl.date > now.date) err.pplDate = t('That’s after the date of your totals now.');
  else if (pplDate && atPpl.date > pplDate) err.pplDate = t('That’s after your PPL was issued, {date}.', { date: dateText(pplDate) });
  const before = derive(atPpl);
  if (before.total + atPpl.ftd === 0) {
    err['ppl.time'] = t('Copy the totals from the page of your PPL flight test here, or pick None or All.');
    return err;
  }
  let over = false;
  for (const c of [...TIME_COLUMNS, ...COUNT_COLUMNS]) {
    if (atPpl[c] > now[c] && !err[`ppl.${c}`]) {
      err[`ppl.${c}`] = t('More than in your totals now.');
      over = true;
    }
  }
  if (over) return err;
  for (const [k, v] of Object.entries(validateEntry(atPpl))) {
    if (PPL_BOXES.has(k) && !err[`ppl.${k as Column}`]) err[`ppl.${k as Column}`] = v;
  }
  const after = derive(since);
  if (after.total + since.ftd === 0) {
    err['ppl.time'] = t('These are the same as your totals now. If you flew nothing after your PPL, pick None of it.');
    return err;
  }
  for (const [k, v] of Object.entries(validateEntry(since))) {
    // The time check is the one just above; the date is the totals' own.
    if (k === 'time' || k === 'date') continue;
    // A box of the totals shows it at the same box at the PPL, which is what was just typed; anything else, such as
    // the solo night landings, at its own question about the time since.
    const key = (PPL_BOXES.has(k) ? `ppl.${k}` : k) as keyof EntryErrors;
    if (!err[key]) err[key] = t('Since your PPL: {problem}', { problem: v });
  }
  return err;
}

/**
 * What an h:mm time means, under a box labelled in hours. Editing keeps a time that isn't a whole tenth as h:mm rather
 * than round it, and "0:20" read as hours is a puzzle.
 */
function MinutesHint({ text }: { text: string }) {
  const hm = /^(\d+):([0-5]\d)$/.exec(text.trim());
  if (!hm) return null;
  const h = Number(hm[1]);
  const m = Number(hm[2]);
  return <p className="hint">{h ? t('That’s {h} h {m} min.', { h, m }) : t('That’s {m} minutes.', { m })}</p>;
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string | undefined; children: ReactNode }) {
  return (
    <div className={`field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p className="field-error" id={`${id}-err`}>
          {error}
        </p>
      )}
    </div>
  );
}
