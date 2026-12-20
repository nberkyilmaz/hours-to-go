import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { blankEntry, dateText, derive, formatHours, formatHoursUp, isFtdOnly, newId, today, type Entry } from './model/entry';
import { hasContent, isSnoozed, snooze } from './model/store';
import { ConfirmBanner } from './ui/Account';
import { ConfirmEmail } from './ui/ConfirmEmail';
import { EntryForm, type FormLayout, type Suggestions } from './ui/EntryForm';
import { goalById } from './rules/goals';
import { momentOf } from './rules/moment';
import { BookIcon, CloudCheckIcon, CloudOffIcon, CloudUpIcon, Mark, PlusIcon, ProgressIcon, UserIcon } from './ui/icons';
import { LogbookView } from './ui/Logbook';
import { ProfileView, type ProfilePart } from './ui/Profile';
import { REOPEN_KEY } from './ui/Language';
import { ProgressView } from './ui/Progress';
import { PrintLog } from './ui/PrintLog';
import { ResetPassword } from './ui/ResetPassword';
import { Setup } from './ui/Setup';
import { Shared } from './ui/Shared';
import { StopReminders } from './ui/StopReminders';
import { Welcome } from './ui/Welcome';
import { useLogbook, type Sync } from './useLogbook';
import { dateFormat, shortName, t } from './i18n';
import { drawCard, shareCard, type CardFacts } from './ui/card';
import { clearClock, clockDraft, clockHours, clockMinutes, clockStart, keepClockDraft, startClock, type ClockDraft } from './model/clock';

type Tab = 'progress' | 'log' | 'profile';

/** The tab to open on: Progress, or the one a change of language was made from (D77). Forgotten once open. */
function firstTab(): Tab {
  try {
    const reopen = sessionStorage.getItem(REOPEN_KEY);
    return reopen === 'log' || reopen === 'profile' ? reopen : 'progress';
  } catch {
    return 'progress';
  }
}

const TABS: { id: Tab; label: string; Icon: () => JSX.Element }[] = [
  { id: 'progress', label: t('Progress'), Icon: ProgressIcon },
  { id: 'log', label: t('Logbook'), Icon: BookIcon },
  { id: 'profile', label: t('Profile'), Icon: UserIcon },
];

/** An emailed link: to reset a password, confirm an address, or stop reminders. It opens the page at `#reset=…`, `#confirm=…` or `#stop=…`. */
interface EmailedLink {
  kind: 'reset' | 'confirm' | 'stop' | 'share';
  token: string;
}

function linkInUrl(): EmailedLink | null {
  const found = /^#(reset|confirm|stop|share)=([\w-]+)$/.exec(window.location.hash);
  return found ? { kind: found[1] as EmailedLink['kind'], token: found[2]! } : null;
}

/** A new screen starts at its top, not wherever the last one was scrolled to. */
function toTop() {
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
}

/** The server on the free plan sleeps when nobody has used it for a while and takes up to a minute to wake. */
function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="loading" role="status">
      <Mark size={44} />
      <span className="loading-title">{t('Loading your logbook…')}</span>
      {slow && <span>{t('If nobody has opened Hours to Go for a while, its server takes up to a minute to wake up.')}</span>}
    </div>
  );
}

const changes = (n: number) => (n === 1 ? t('1 change') : t('{n} changes', { n }));

/**
 * Signed in: whether the profile has everything (D41). On a phone it says only "Saved", "Saving…"
 * or "Offline", so the name keeps to one line; the label still says all of it.
 */
function SaveState({ sync, onClick }: { sync: Sync; onClick: () => void }) {
  if (sync.offline) {
    const label = sync.pending > 0 ? t('Offline. {changes} kept on this device', { changes: changes(sync.pending) }) : t('Offline');
    return (
      <button type="button" className="save-state is-offline" aria-label={label} onClick={onClick}>
        {/* No wider than "Saved to your profile", so going offline doesn't move the top bar. */}
        <CloudOffIcon />{' '}{t('Offline')}<span className="save-more">{sync.pending > 0 ? ` · ${t('{n} to save', { n: sync.pending })}` : ''}</span>
      </button>
    );
  }
  if (sync.pending > 0) {
    return (
      <button type="button" className="save-state is-saving" aria-label={t('Saving to your profile')} onClick={onClick}>
        <CloudUpIcon />{' '}{t('Saving')}<span className="save-more">{' '}{t('to your profile')}</span>…
      </button>
    );
  }
  return (
    <button type="button" className="save-state" aria-label={t('Saved to your profile')} onClick={onClick}>
      <CloudCheckIcon />{' '}{t('Saved')}<span className="save-more">{' '}{t('to your profile')}</span>
    </button>
  );
}

interface Toast {
  text: JSX.Element;
  undo: () => void;
  progress: boolean;
}

/** A flight worth a picture: the first solo, half way, or the last requirement. */
interface Moment {
  card: CardFacts;
  text: ReactNode;
  undo: () => void;
}

const TOAST_MS = 8000;

/** After a flight is saved or deleted: what it did, and the way back. */
function Toast({ toast, onUndo, onProgress, onDone }: { toast: Toast; onUndo: () => void; onProgress: (() => void) | null; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, onDone]);
  return (
    <div className="toast" role="status">
      <p>{toast.text}</p>
      <span className="toast-actions">
        {toast.progress && onProgress && (
          <button type="button" className="link" onClick={onProgress}>
            {t('See progress')}
          </button>
        )}
        <button type="button" className="link" onClick={onUndo}>
          {t('Undo')}
        </button>
      </span>
    </div>
  );
}

/** A flight worth a picture of its own (D61). Most aren't, and a button on every one would mean nothing. */
function momentCard(moment: NonNullable<ReturnType<typeof momentOf>>, short: string): CardFacts | null {
  const goal = shortName(short);
  const detail = dateText(today());
  if (moment.complete) return { headline: t('Every {goal} requirement met', { goal }), detail, percent: 100 };
  if (moment.firstSolo) return { headline: t('My first solo'), detail, percent: null };
  if (moment.halfway) return { headline: t('Halfway to my {goal}', { goal }), detail, percent: null };
  return null;
}

/** Past this, it was more likely left running than flown. */
const CLOCK_FORGOTTEN = 12 * 60;

const clockTimeOfDay = (start: number) => dateFormat({ hour: 'numeric', minute: '2-digit' }).format(new Date(start));
const elapsedText = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * A flight in progress (D59). In the thumb's spot, because it's the first thing a pilot needs on landing. Past 12 hours
 * it gives the spot back to the + and the app asks at the top whether it was forgotten (D79).
 */
function FlightClock({ start, onLanded, onCancel, onForgotten }: { start: number; onLanded: () => void; onCancel: () => void; onForgotten: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  const minutes = clockMinutes(start);
  const forgotten = minutes > CLOCK_FORGOTTEN;
  useEffect(() => {
    if (forgotten) onForgotten();
  }, [forgotten]);
  const time = clockTimeOfDay(start);
  const elapsed = elapsedText(minutes);
  if (forgotten) return null;
  return (
    <aside className="fab-clock" aria-label={t('Flight clock')}>
      <div className="fab-clock-row" role="timer">
      <span className="sr-only">{t('Flight clock: {elapsed}, since {time}', { elapsed, time })}</span>
      <button type="button" className="fab-clock-cancel" aria-label={t('Cancel the clock')} onClick={onCancel}>
        ×
      </button>
      <button type="button" className="btn primary fab-clock-landed" aria-label={t('Landed')} onClick={onLanded}>
        {t('Landed')} · <span className="tnum">{elapsed}</span>
      </button>
      </div>
    </aside>
  );
}

/** A first solo, halfway or the last requirement (D61): worth more than a line that fades. */
function MomentSheet({ moment, onUndo, onClose }: { moment: Moment; onUndo: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && typeof d.showModal === 'function') d.showModal();
    else d?.setAttribute('open', '');
    let live = true;
    let url: string | null = null;
    drawCard(moment.card)
      .then((blob) => {
        if (!live || typeof URL.createObjectURL !== 'function') return;
        url = URL.createObjectURL(blob);
        setPicture(url);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [moment]);
  return (
    <dialog ref={dialog} className="sheet-backdrop" aria-labelledby="moment-title" onClose={onClose}>
      <div className="sheet moment-sheet">
        <div className="sheet-body">
          {picture && <img className="moment-card" src={picture} alt={moment.card.headline} />}
          <p id="moment-title" className="moment-text">
            {moment.text}
          </p>
          {failed && (
            <p className="field-error" role="alert">
              {t('Couldn’t make the picture.')}
            </p>
          )}
          {saved && (
            <p className="hint" role="status">
              {t('Saved as {name}, with your downloads.', { name: saved })}
            </p>
          )}
        </div>
        <div className="sheet-foot">
          <button type="button" className="link" onClick={onUndo}>
            {t('Undo')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('Close')}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setFailed(false);
              setSaved(null);
              shareCard(moment.card).then(setSaved, () => setFailed(true));
            }}
          >
            {t('Share')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function App() {
  const lb = useLogbook();
  const [tab, setTab] = useState<Tab>(firstTab);
  // Not in the line above: React may work out the first state twice, and the second time it would be gone.
  useEffect(() => {
    try {
      sessionStorage.removeItem(REOPEN_KEY);
    } catch {
      // Nothing was kept, then.
    }
  }, []);
  // Where on Profile to open, when a link elsewhere is about one part of it (D77). Only for that one opening.
  const [profileAt, setProfileAt] = useState<ProfilePart | null>(null);
  // `clockTime` is the time from the flight clock, when that's where this line came from.
  const [draft, setDraft] = useState<{ entry: Entry; isNew: boolean; layout: FormLayout; clockTime?: string; quick?: ClockDraft['quick']; askAfterPpl?: boolean } | null>(null);
  const [clock, setClock] = useState<number | null>(clockStart);
  // Worked out again when the running clock says it has passed 12 hours.
  const [, setClockChecked] = useState(0);
  const clockForgotten = clock !== null && clockMinutes(clock) > CLOCK_FORGOTTEN;
  const [hideGuestNudge, setHideGuestNudge] = useState(() => isSnoozed('guest-nudge'));
  const [hideStranded, setHideStranded] = useState(false);
  const [hideConfirm, setHideConfirm] = useState(() => isSnoozed('confirm-email'));
  const [link, setLink] = useState(linkInUrl);
  const [hash, setHash] = useState(window.location.hash);
  const [toast, setToast] = useState<Toast | null>(null);
  const [moment, setMoment] = useState<Moment | null>(null);
  const clearToast = useCallback(() => setToast(null), []);
  // Setting up from a paper logbook, one step at a time (D74), in place of the tab it was opened from.
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    if (tab !== 'profile' || setup) setProfileAt(null);
  }, [tab, setup]);
  const setupInHistory = useRef(false);
  const openSetup = () => {
    if (!setupInHistory.current) {
      window.history.pushState({ setup: true }, '');
      setupInHistory.current = true;
    }
    setSetup(true);
    toTop();
  };
  /** `next` waits for Back to finish: a form opened before it would have its own history entry undone. */
  const closeSetup = (to?: Tab, next?: () => void) => {
    if (setupInHistory.current) {
      setupInHistory.current = false;
      if (next) {
        const onPop = () => {
          window.removeEventListener('popstate', onPop);
          next();
        };
        window.addEventListener('popstate', onPop);
      }
      window.history.back();
    } else {
      next?.();
    }
    setSetup(false);
    snooze('first-step');
    if (to) setTab(to);
    toTop();
  };
  /** A tab, leaving the setup if it's open, and at its top. */
  const goTo = (to: Tab) => {
    setProfileAt(null);
    if (setup) closeSetup(to);
    else if (tab === to) toTop();
    else setTab(to);
  };
  // Back leaves it, as it would a page. A form opened over it takes Back for itself first.
  useEffect(() => {
    const onBack = () => {
      if (setupInHistory.current && (window.history.state as { setup?: boolean } | null)?.setup !== true) {
        setupInHistory.current = false;
        setSetup(false);
      }
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  // Going down the page, the + steps aside so it isn't over what's being read.
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let settle = 0;
    const onScroll = () => {
      const now = window.scrollY;
      setScrolling(now > last);
      last = now;
      window.clearTimeout(settle);
      settle = window.setTimeout(() => setScrolling(false), 400);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(settle);
    };
  }, []);
  const entries = lb.book.entries;

  useEffect(() => {
    document.title = `${setup ? t('Set up') : TABS.find((t) => t.id === tab)?.label} · Hours to Go`;
  }, [tab, setup]);

  // Out of the address bar and the history once read, so the link isn't bookmarked or shared. Except
  // a read-only link, which an instructor is meant to come back to.
  useEffect(() => {
    if (link && link.kind !== 'share') window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [link]);
  // A link pasted into a tab that already has the app open changes only the fragment, so the
  // page doesn't load again.
  useEffect(() => {
    const onHash = () => {
      setHash(window.location.hash);
      const found = linkInUrl();
      if (found) setLink(found);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const suggestions = useMemo((): Suggestions => {
    const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].sort();
    return {
      aircraft: uniq(entries.map((e) => e.aircraft)),
      registrations: uniq(entries.map((e) => e.registration)),
      places: uniq(entries.flatMap((e) => [e.from, e.to])),
    };
  }, [entries]);

  const closeDraft = useCallback(() => setDraft(null), []);
  const startEntry = (layout: FormLayout, filled?: Partial<Entry>, clockTime?: string, quick?: ClockDraft['quick']) => {
    const entry = blankEntry(layout === 'forward');
    const newest = [...entries].filter((e) => !e.forward).sort((a, b) => (a.date < b.date ? 1 : -1));
    // Most students fly the same aircraft from the same field, so start from the last one.
    const last = newest.find((e) => (layout === 'ftd' ? isFtdOnly(e) : derive(e).total > 0));
    // Most flights come back where they left from; a cross-country says otherwise.
    if (last && layout === 'flight') Object.assign(entry, { aircraft: last.aircraft, registration: last.registration, from: last.from, to: last.from });
    if (last && layout === 'ftd') entry.aircraft = last.aircraft;
    if (filled) Object.assign(entry, filled);
    // A cross-country goes somewhere else, so the pilot says where.
    if (filled?.xcDayDual || filled?.xcDayPic || filled?.xcNightDual || filled?.xcNightPic) entry.to = '';
    setDraft({ entry, isNew: true, layout, ...(clockTime ? { clockTime } : {}), ...(quick ? { quick } : {}) });
  };
  const stopClock = () => {
    clearClock();
    setClock(null);
  };
  /**
   * Started from the form, it keeps what was chosen there for the landing (D79). The clock in the +'s place says it has
   * started: a message there would hide it.
   */
  const beginClock = (draft?: ClockDraft) => {
    keepClockDraft(draft ?? null);
    setClock(startClock());
  };
  /** One tap beside Landed: it can be put back (D79). */
  const cancelClock = () => {
    if (clock === null) return;
    const start = clock;
    const draft = clockDraft();
    stopClock();
    setToast({
      text: <strong>{t('Clock cancelled at {elapsed}.', { elapsed: elapsedText(clockMinutes(start)) })}</strong>,
      undo: () => {
        // A clock started since then is the one that's flying.
        if (clockStart() !== null) return;
        startClock(start);
        keepClockDraft(draft);
        setClock(start);
      },
      progress: false,
    });
  };
  /** Nothing is stopped yet: if the form is cancelled, the time is still there. */
  const landed = () => {
    if (clock === null) return;
    const kept = clockDraft();
    startEntry('flight', { ...kept?.entry, date: today(new Date(clock)) }, clockHours(clockMinutes(clock)), kept?.quick ?? undefined);
  };
  /** The same flight again: students fly the same lesson many times. */
  const logAgain = (e: Entry) => setDraft({ entry: { ...e, id: newId(), date: today(), remarks: '' }, isNew: true, layout: isFtdOnly(e) ? 'ftd' : 'flight' });
  const editEntry = (entry: Entry) =>
    setDraft({ entry, isNew: false, layout: entry.forward ? 'forward' : isFtdOnly(entry) ? 'ftd' : 'flight' });

  /** `before` is the line up to the PPL, when paper totals were split there (D73): it goes in first, and out with the rest. */
  const saveEntry = async (entry: Entry, before?: Entry) => {
    const isNew = draft?.isNew === true;
    const original = draft?.entry;
    const flown = isNew ? momentOf(goalById(lb.book.profile.focus), before ? [...entries, before] : entries, entry, lb.book.profile, today()) : null;
    if (before && !(await lb.saveEntry(before))) return null;
    const ok = await lb.saveEntry(entry);
    if (ok && draft?.clockTime) stopClock();
    if (ok && before && !isNew && original) {
      setToast({
        text: (
          <strong>
            {t('Split in two: {before} h up to your PPL, {since} h since.', { before: formatHours(derive(before).total), since: formatHours(derive(entry).total) })}
          </strong>
        ),
        undo: () => {
          void lb.removeEntry(before.id);
          void lb.saveEntry(original);
        },
        progress: false,
      });
      return ok;
    }
    if (ok && isNew) {
      const d = derive(entry);
      if (entry.forward) {
        const hours = d.total + (before ? derive(before).total : 0) || entry.ftd;
        // Flown long ago, so there's nothing to celebrate today; what it did shows on Progress.
        setToast({
          text: (
            <>
              <strong>{formatHours(hours)}{' '}{t('h added from your paper logbook.')}</strong>
              {before && ` ${t('In two lines: up to your PPL, and since.')}`}
              {flown && !flown.complete && ` ${t('{goal}: {now} h to go.', { goal: flown.short, now: formatHoursUp(flown.now) })}`}
              {flown?.complete && ` ${t('Every {goal} requirement is met.', { goal: flown.short })}`}
            </>
          ),
          undo: () => {
            void lb.removeEntry(entry.id);
            if (before) void lb.removeEntry(before.id);
          },
          progress: false,
        });
        // In the setup, the next step is what comes next.
        if (!setup) setTab('progress');
        return ok;
      }
      const card = flown && momentCard(flown, goalById(lb.book.profile.focus).short);
      const text = (
          <>
            <strong>{formatHours(d.total || entry.ftd)}{' '}{t('h logged.')}</strong>
            {flown?.firstSolo && t(' Your first solo. Congratulations!')}
            {flown?.complete ? ` ${t('Every {goal} requirement is met.', { goal: flown.short })}` : flown && flown.now < flown.was ? ` ${t('{goal}: {now} h to go, was {was}.', { goal: flown.short, now: formatHoursUp(flown.now), was: formatHoursUp(flown.was) })}` : ''}
            {flown?.halfway && !flown.complete && t(' Halfway there.')}
            {flown && flown.finished.length > 0 && !flown.complete ? ` ${t('Done: {what}.', { what: t(flown.finished[0]!) })}` : ''}
          </>
      );
      const undo = () => void lb.removeEntry(entry.id);
      if (card) setMoment({ card, text, undo });
      else setToast({ text, undo, progress: true });
    }
    // A change closes the form with nothing else to show it was kept.
    if (ok && !isNew && original) setToast({ text: <strong>{t('Changes saved.')}</strong>, undo: () => void lb.saveEntry(original), progress: false });
    return ok;
  };

  const deleteEntry = (entry: Entry) => {
    void lb.removeEntry(entry.id);
    setToast({
      text: <>{t('Deleted: {what}.', { what: [dateText(entry.date), entry.aircraft, entry.registration].filter(Boolean).join(' · ') })}</>,
      undo: () => void lb.saveEntry(entry),
      progress: false,
    });
  };

  // A first visit, with nothing logged yet: recommend a profile before anything else.
  const welcoming = lb.mode.kind === 'guest' && !lb.mode.offline && !lb.welcomed && !hasContent(lb.guest);
  // The welcome's buttons are low on a phone, so the app it gives way to would open scrolled.
  useEffect(toTop, [welcoming, tab, link]);

  // The home-screen icon's "Log a flight" shortcut opens the app at #log.
  const ready = lb.mode.kind !== 'loading' && !welcoming;
  useEffect(() => {
    if (!ready || (hash !== '#log' && hash !== '#start')) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setHash('');
    if (hash === '#start') {
      setClock((running) => running ?? startClock());
      return;
    }
    startEntry('flight');
    // Only when the app has come up; startEntry reads the logbook of the moment.
  }, [ready, hash]);

  if (link?.kind === 'reset') return <ResetPassword token={link.token} lb={lb} onDone={() => setLink(null)} />;
  if (link?.kind === 'confirm') return <ConfirmEmail token={link.token} lb={lb} onDone={() => setLink(null)} />;
  if (link?.kind === 'stop') return <StopReminders token={link.token} lb={lb} onDone={() => setLink(null)} />;
  if (link?.kind === 'share') {
    const leave = () => {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setLink(null);
    };
    return <Shared token={link.token} onDone={leave} />;
  }
  if (lb.mode.kind === 'loading') return <Loading />;
  if (welcoming) return <Welcome lb={lb} />;
  if (hash === '#print') return <PrintLog entries={entries} onBack={() => window.history.back()} />;

  const { mode, book } = lb;
  const strandedCount = mode.kind === 'account' && hasContent(lb.guest) ? lb.guest.entries.length : 0;

  // One notice at a time, the most pressing first: a stack of them pushed the app off the first screen.
  const notices: JSX.Element[] = [];
  // At the top, where it's seen: at the foot of the page it was under the tab bar on a phone (D79).
  if (clockForgotten && clock !== null) {
    notices.push(
      <div className="banner warn flight-clock">
        <span>{t('The flight clock has been running since {time}, over 12 hours. Forgot to stop it?', { time: clockTimeOfDay(clock) })}</span>
        <span className="row">
          <button type="button" className="btn primary small" onClick={landed}>
            {t('Landed')}
          </button>
          <button type="button" className="link" onClick={cancelClock}>
            {t('Cancel the clock')}
          </button>
        </span>
      </div>,
    );
  }
  if (mode.kind === 'guest' && mode.offline) {
    notices.push(<div className="banner warn">{t('Can’t reach the server. You’re working on this device only; sign in again once you’re back online.')}</div>);
  }
  if (mode.kind === 'guest' && !lb.storageOk) {
    notices.push(<div className="banner warn">{t('This browser isn’t letting the app save. Create a profile, or export your logbook so you don’t lose it.')}</div>);
  }
  if (mode.kind === 'account' && lb.sync.offline && lb.sync.pending > 0) {
    notices.push(
      <div className="banner" role="status">
        {t('You’re offline.')}{' '}
        {lb.sync.pending === 1 ? t('Your change is kept on this device and goes') : t('Your {n} changes are kept on this device and go', { n: lb.sync.pending })}{' '}
        {t('to your profile when you’re back online.')}
      </div>,
    );
  }
  if (mode.kind === 'account' && !lb.storageOk) {
    notices.push(
      <div className="banner warn">
        {t('This browser isn’t letting the app keep changes on this device. They go straight to your profile, so keep the app open until it says Saved.')}
      </div>,
    );
  }
  if (strandedCount > 0 && !hideStranded) {
    notices.push(
      <div className="banner">
        <span>
          {strandedCount === 1 ? t('This device has 1 entry') : t('This device has {n} entries', { n: strandedCount })}{' '}{t('saved before you signed in. Add them to your profile? Entries already in your profile are not duplicated.')}
        </span>
        <span className="row">
          <button type="button" className="btn small primary" onClick={() => void lb.moveGuestIntoAccount()}>
            {t('Add to my profile')}
          </button>
          <button type="button" className="link" onClick={() => setHideStranded(true)}>
            {t('Not now')}
          </button>
        </span>
      </div>,
    );
  }
  if (mode.kind === 'guest' && !mode.offline && hasContent(book) && !hideGuestNudge && tab !== 'profile') {
    notices.push(
      // The top bar's Create profile is right above it, so it needs no button of its own; it says what that's for.
      <div className="banner">
        <span>{t('Your logbook is only on this device. Save it to a free profile so you can’t lose it.')}</span>
        <button
          type="button"
          className="link"
          onClick={() => {
            snooze('guest-nudge');
            setHideGuestNudge(true);
          }}
        >
          {t('Later')}
        </button>
      </div>,
    );
  }
  // Its link can't be sent offline, so it waits for the connection too.
  if (mode.kind === 'account' && !mode.confirmed && !mode.pendingEmail && !hideConfirm && !lb.sync.offline && tab !== 'profile') {
    notices.push(
      <ConfirmBanner
        lb={lb}
        email={mode.email}
        onLater={() => {
          snooze('confirm-email');
          setHideConfirm(true);
        }}
      />,
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Mark />
          <span>{t('Hours to Go')}</span>
        </div>
        <nav className="tabs" aria-label={t('Sections')}>
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="tab"
              aria-current={tab === id && !setup ? 'page' : undefined}
              onClick={() => goTo(id)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        {!setup && (
          <button type="button" className="btn primary small topbar-log" onClick={() => startEntry('flight')}>
            <PlusIcon />{' '}{t('Log a flight')}
          </button>
        )}
        {mode.kind === 'account' ? (
          <SaveState sync={lb.sync} onClick={() => goTo('profile')} />
        ) : (
          <div className="topbar-end">
            <span className="save-state is-local">{t('Saved on this device only')}</span>
            <button type="button" className="btn primary small" onClick={() => goTo('profile')}>
              {t('Create profile')}
            </button>
          </div>
        )}
      </header>

      <main className={`main${tab === 'log' && !setup ? ' main-wide' : ''}`}>
        {lb.error && (
          <div className="banner danger" role="alert">
            <span>{lb.error}</span>
            <button type="button" className="link" onClick={lb.dismissError}>
              {t('Dismiss')}
            </button>
          </div>
        )}
        {lb.notice && (
          <div className="banner ok slim" role="status">
            <span>{lb.notice}</span>
            <button type="button" className="link" onClick={lb.dismissNotice}>
              {t('Dismiss')}
            </button>
          </div>
        )}
        {notices[0]}

        {setup && (
          <Setup
            book={book}
            updateProfile={lb.updateProfile}
            onAddTotals={() => startEntry('forward')}
            onEdit={editEntry}
            onAnswer={(entry) => void lb.saveEntry(entry)}
            onAnswerInForm={(entry) => setDraft({ entry, isNew: false, layout: 'forward', askAfterPpl: true })}
            onClose={(then) => closeSetup('progress', then === 'flight' ? () => startEntry('flight') : undefined)}
          />
        )}
        {!setup && tab === 'progress' && (
          <ProgressView
            book={book}
            updateProfile={lb.updateProfile}
            onFly={(line) => startEntry(line.ftd ? 'ftd' : 'flight', line)}
            onProfile={() => {
              setProfileAt('held');
              setTab('profile');
            }}
            onStartClock={clock === null ? () => beginClock() : undefined}
            onAnswer={(entry) => void lb.saveEntry(entry)}
            onAnswerInForm={(entry) => setDraft({ entry, isNew: false, layout: 'forward', askAfterPpl: true })}
            onSetup={openSetup}
          />
        )}
        {!setup && tab === 'log' && (
          <LogbookView
            entries={book.entries}
            onNew={startEntry}
            onEdit={editEntry}
            onSetup={openSetup}
            student={!(book.profile.held.ppl || book.profile.held.cpl || book.profile.held.atpl)}
            starting={Object.keys(book.profile.held).length === 0 && isSnoozed('just-starting')}
          />
        )}
        {!setup && tab === 'profile' && <ProfileView lb={lb} onSetup={openSetup} at={profileAt} />}
      </main>

      {toast ? (
        <Toast
          toast={toast}
          onDone={clearToast}
          onProgress={
            tab === 'progress' || setup
              ? null
              : () => {
                  setTab('progress');
                  clearToast();
                }
          }
          onUndo={() => {
            toast.undo();
            clearToast();
          }}
        />
      ) : clock !== null && !clockForgotten ? (
        <FlightClock start={clock} onLanded={landed} onCancel={cancelClock} onForgotten={() => setClockChecked((n) => n + 1)} />
      ) : setup ? null : (
        <button type="button" className={`fab${scrolling ? ' is-away' : ''}`} aria-label={t('Log a flight')} onClick={() => startEntry('flight')}>
          <PlusIcon />
        </button>
      )}

      {moment && (
        <MomentSheet
          moment={moment}
          onClose={() => setMoment(null)}
          onUndo={() => {
            moment.undo();
            setMoment(null);
          }}
        />
      )}

      {draft && (
        <EntryForm
          key={draft.entry.id}
          initial={draft.entry}
          isNew={draft.isNew}
          layout={draft.layout}
          suggestions={suggestions}
          pplDate={book.profile.held.ppl?.date}
          licensed={Boolean(book.profile.held.ppl || book.profile.held.cpl || book.profile.held.atpl)}
          onSave={saveEntry}
          onPplDate={(date) => lb.updateProfile((p) => ({ ...p, held: { ...p.held, ppl: { date } } }))}
          onDelete={draft.isNew ? undefined : () => deleteEntry(draft.entry)}
          onLogAgain={draft.isNew || draft.entry.forward ? undefined : () => logAgain(draft.entry)}
          clockTime={draft.clockTime}
          askAfterPpl={draft.askAfterPpl}
          onStartClock={draft.isNew && draft.layout === 'flight' && clock === null ? beginClock : undefined}
          quickStart={draft.quick}
          onClose={closeDraft}
        />
      )}
    </div>
  );
}
