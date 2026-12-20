import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asksAfterPpl, dateText, derive, formatHours, formatHoursUp, today, type Entry } from '../model/entry';
import type { GoalId, Profile } from '../model/profile';
import type { Logbook } from '../model/store';
import { currencyOf } from '../rules/currency';
import { evaluateGoal } from '../rules/evaluate';
import { GOALS, goalById } from '../rules/goals';
import { progressOf } from '../rules/progress';
import { RecentFlying } from './Currency';
import { HeldList } from './Held';
import { MedicalFields } from './Medical';
import { AfterPplQuestion, PastMilestones } from './Progress';
import { Ring } from './Ring';
import { PlusIcon } from './icons';
import { shortName, t } from '../i18n';

type UpdateProfile = (fn: (p: Profile) => Profile) => unknown;
type StepId = 'held' | 'goal' | 'medical' | 'hours' | 'passed' | 'recent' | 'finish';

interface Props {
  book: Logbook;
  updateProfile: UpdateProfile;
  /** Opens the paper totals form for a new line. */
  onAddTotals: () => void;
  onEdit: (e: Entry) => void;
  /** An answer to the after-PPL question, saved as it is. */
  onAnswer: (e: Entry) => unknown;
  /** The same question, answered in the totals form. */
  onAnswerInForm: (e: Entry) => void;
  /** Leaves the setup; what was entered is already saved. */
  onClose: (then?: 'progress' | 'flight') => void;
}

/**
 * Setting up from a paper logbook, one thing at a time (D74). Before this, a licensed pilot found what to enter in four
 * places: the first card on Progress, "A few things your hours can't show", Current to fly and Profile, and the owner
 * missed half of it. Every step saves as it goes and can be skipped; nothing here is asked anywhere else first.
 */
export function Setup({ book, updateProfile, onAddTotals, onEdit, onAnswer, onAnswerInForm, onClose }: Props) {
  const { profile, entries } = book;
  const licensed = currencyOf(entries, profile, today()) !== null;
  const goal = goalById(profile.focus);
  const steps: { id: StepId; label: string }[] = [
    { id: 'held', label: t('Licences') },
    { id: 'goal', label: t('Working on') },
    { id: 'medical', label: t('Medical') },
    { id: 'hours', label: t('Hours') },
    { id: 'passed', label: t('Done before') },
    ...(licensed ? [{ id: 'recent' as const, label: t('Recent flying') }] : []),
    { id: 'finish', label: t('All set') },
  ];
  const [at, setAt] = useState<StepId>('held');
  const index = Math.max(0, steps.findIndex((s) => s.id === at));
  const step = steps[index]!;
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // Each step starts at its top, and a screen reader starts at its question.
  useEffect(() => {
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    if (first.current) first.current = false;
    else heading.current?.focus({ preventScroll: true });
  }, [step.id]);

  const go = (to: StepId) => {
    // Ticking the licence being worked on moves the goal on to the first one not held, as the first card did.
    if (step.id === 'held' && profile.held[profile.focus] !== undefined) {
      const next = GOALS.find((g) => profile.held[g.id] === undefined);
      if (next) updateProfile((p) => ({ ...p, focus: next.id }));
    }
    setAt(to);
  };

  const result = useMemo(() => evaluateGoal(goal, entries, profile), [goal, entries, profile]);
  const pplDate = profile.held.ppl?.date;
  const fromPpl = goal.scope?.from === 'ppl' && pplDate !== undefined;

  let question: string;
  let about: string;
  let body: ReactNode;
  switch (step.id) {
    case 'held':
      question = t('Which licences and ratings do you hold?');
      about = t('Tick each one, with the day it was issued. None yet? Go on to the next step.');
      body = (
        <>
          <HeldList profile={profile} updateProfile={updateProfile} />
          {profile.held.ppl && !profile.held.ppl.date && <p className="hint">{t('Your PPL’s date matters: CPL training only counts from that day.')}</p>}
        </>
      );
      break;
    case 'goal': {
      const open = GOALS.filter((g) => profile.held[g.id] === undefined);
      question = t('What are you working on now?');
      about = t('Progress shows what’s left for it. You can change it any time at the top of Progress.');
      body = (
        <fieldset className="setup-choices">
          <legend className="sr-only">{question}</legend>
          {open.map((g) => (
            <label key={g.id} className={`setup-choice${profile.focus === g.id ? ' is-on' : ''}`}>
              <input type="radio" name="setup-focus" checked={profile.focus === g.id} onChange={() => updateProfile((p) => ({ ...p, focus: g.id as GoalId }))} />
              <span>{t(g.name)}</span>
            </label>
          ))}
        </fieldset>
      );
      break;
    }
    case 'medical':
      question = t('Your medical certificate');
      about = t('Its category, and the date of the exam: both are on the certificate. The app works out when it ends.');
      body = <MedicalFields label={t('Category')} profile={profile} updateProfile={updateProfile} />;
      break;
    case 'hours': {
      const totals = entries.filter((e) => e.forward).sort((a, b) => (a.date < b.date ? -1 : 1));
      const flights = entries.filter((e) => !e.forward);
      const unanswered = fromPpl ? totals.filter((e) => asksAfterPpl(e, pplDate)) : [];
      question = t('Your hours so far');
      about = t('Copy the “total to date” from the last page of your paper logbook, box for box. Then log each new flight here as you fly it.');
      body = (
        <>
          {totals.length > 0 && (
            <ul className="setup-lines" aria-label={t('Your paper totals')}>
              {totals.map((e) => (
                <li key={e.id}>
                  <span>
                    {t('Totals up to {date}', { date: dateText(e.date) })}
                    {e.aircraft && ` · ${e.aircraft}`}
                    {e.breakdown?.afterPpl === 'none' && ` · ${t('Before PPL')}`}
                    {e.breakdown?.afterPpl === 'all' && ` · ${t('After PPL')}`}
                    {': '}
                    <strong>{formatHours(derive(e).total || e.ftd)}{' '}{t('h')}</strong>
                  </span>
                  <button type="button" className="link" onClick={() => onEdit(e)}>
                    {t('Edit')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {flights.length > 0 && <p className="hint">{flights.length === 1 ? t('And 1 flight logged here.') : t('And {n} flights logged here.', { n: flights.length })}</p>}
          {fromPpl && pplDate === '' && totals.length > 0 && (
            <p className="hint">
              {t('The CPL counts from your PPL’s date.')}{' '}
              <button type="button" className="link" onClick={() => setAt('held')}>
                {t('Add it in the first step.')}
              </button>
            </p>
          )}
          {unanswered.map((e) => (
            <AfterPplQuestion key={e.id} entry={e} pplDate={pplDate ?? ''} onAnswer={onAnswer} onAnswerInForm={onAnswerInForm} />
          ))}
          <button type="button" className={`btn${totals.length > 0 ? '' : ' primary'}`} onClick={onAddTotals}>
            <PlusIcon />{' '}{totals.length > 0 ? t('Add a line for another aircraft type') : t('Copy my paper totals')}
          </button>
          {totals.length === 0 && <p className="hint">{t('No paper logbook? Go on: you’ll log each flight here as you fly it.')}</p>}
        </>
      );
      break;
    }
    case 'passed':
      question = t('What have you already done for the {goal}?', { goal: shortName(goal.short) });
      about = t('Ground school, exams, letters, the long cross-country: your hours can’t show them. Tick what’s done, with its date.');
      body = (
        <PastMilestones
          result={result}
          profile={profile}
          updateProfile={updateProfile}
          empty={<p className="muted">{t('Nothing to tick for the {goal}: the rest comes from your hours.', { goal: shortName(goal.short) })}</p>}
        />
      );
      break;
    case 'recent':
      question = t('Your recent flying');
      about = t('What has to be recent to fly, and to carry passengers (CAR 401.05). Your paper totals can’t show when you flew, so a few dates go here.');
      body = <RecentFlying entries={entries} profile={profile} updateProfile={updateProfile} />;
      break;
    case 'finish':
      question = t('You’re set up');
      about = t('You can change any of it later: licences and medical in Profile, totals in Logbook, the rest on Progress.');
      body = <Summary book={book} />;
      break;
  }

  return (
    <section className="card setup" aria-labelledby="setup-title">
      <div className="setup-head">
        <p className="eyebrow">{t('Setting up · step {n} of {total}', { n: index + 1, total: steps.length })}</p>
        <button type="button" className="link" onClick={() => onClose()}>
          {t('Finish later')}
        </button>
      </div>
      <ol className="setup-steps">
        {steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={i < index ? 'is-past' : ''} aria-current={s.id === step.id ? 'step' : undefined} onClick={() => go(s.id)}>
              <span className="setup-step-n" aria-hidden="true">
                {i + 1}
              </span>
              <span className="setup-step-label">{s.label}</span>
            </button>
          </li>
        ))}
      </ol>
      <h1 id="setup-title" ref={heading} tabIndex={-1}>
        {question}
      </h1>
      <p className="muted setup-about">{about}</p>
      <div className="setup-body">{body}</div>
      <div className="setup-nav">
        {index > 0 && (
          <button type="button" className="btn" onClick={() => go(steps[index - 1]!.id)}>
            {t('Back')}
          </button>
        )}
        {step.id === 'finish' ? (
          <>
            <button type="button" className="btn" onClick={() => onClose('flight')}>
              {t('Log a flight')}
            </button>
            <button type="button" className="btn primary" onClick={() => onClose('progress')}>
              {t('See your progress')}
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" onClick={() => go(steps[index + 1]!.id)}>
            {t('Next')}
          </button>
        )}
      </div>
      <p className="hint setup-saved">{t('Everything is saved as you go.')}</p>
    </section>
  );
}

/** Where the setup leaves the pilot: the goal's ring, and whether they're current to fly. */
function Summary({ book }: { book: Logbook }) {
  const { profile, entries } = book;
  const goal = goalById(profile.focus);
  const now = evaluateGoal(goal, entries, profile);
  const progress = progressOf(now, evaluateGoal(goal, [], profile));
  const currency = currencyOf(entries, profile, today());
  const notCurrent = currency?.filter((i) => !i.current).length ?? 0;
  return (
    <div className="setup-summary">
      <div className="hero">
        <Ring percent={progress.percent} />
        <div className="hero-hours">
          <strong>{t(goal.name)}</strong>
          {progress.need > 0 && <span>{t('{have} of {need} h', { have: formatHours(progress.flown), need: formatHours(progress.need) })}</span>}
          <span className="stat-label">{progress.left > 0 ? t('at least {hours} h to go', { hours: formatHoursUp(progress.left) }) : progress.need > 0 ? t('All hours flown') : t('No minimum hours')}</span>
          <span className="stat-label">{t('{done} of {total} requirements met', { done: now.done, total: now.total })}</span>
        </div>
      </div>
      {currency && (
        <p className={notCurrent > 0 ? 'warn-text' : 'muted'}>
          {notCurrent > 0 ? t('Current to fly: {n} to sort out, on Progress.', { n: notCurrent }) : t('Current to fly: all good.')}
        </p>
      )}
    </div>
  );
}
