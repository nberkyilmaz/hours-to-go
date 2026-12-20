import { useMemo, useRef, useState, type ReactNode } from 'react';
import { asksAfterPpl, dateText, derive, formatHours, formatHoursUp, today, withAfterPpl, type Answer, type Entry } from '../model/entry';
import type { GoalId, MilestoneRecord, Profile } from '../model/profile';
import { isSnoozed, snooze, type Logbook } from '../model/store';
import { evaluateGoal, flatten, type ExamResult, type GateResult, type GoalResult, type ReqResult, type SectionResult } from '../rules/evaluate';
import { GOALS, goalById } from '../rules/goals';
import { paceOf, type Pace } from '../rules/pace';
import { progressOf, type GoalProgress } from '../rules/progress';
import { CostDetail, CostStat, RatesSheet, costOf } from './Cost';
import { CurrencyCard } from './Currency';
import { Finish, WhatIf } from './Finish';
import { Ring } from './Ring';
import { Route, gateStatus } from './Route';
import { shareCard, type CardFacts } from './card';
import { MedicalFields } from './Medical';
import { NextFlightCard } from './NextFlight';
import { CheckIcon, InfoIcon, LockIcon } from './icons';
import { STANDARD_CURRENT, STANDARD_URL } from './links';
import { keepUnits } from './text';
import { shortName, t } from '../i18n';

type UpdateProfile = (fn: (p: Profile) => Profile) => unknown;

interface Props {
  book: Logbook;
  updateProfile: UpdateProfile;
  onFly: (line: Partial<Entry>) => void;
  onProfile: () => void;
  onStartClock?: (() => void) | undefined;
  /** Saves a line changed here: an answer to a question about paper totals. */
  onAnswer: (entry: Entry) => unknown;
  /** Opens paper totals at their after-PPL question, for an answer that needs the boxes. */
  onAnswerInForm: (entry: Entry) => void;
  /** Opens the setup from a paper logbook (D74). */
  onSetup: () => void;
}

export function ProgressView({ book, updateProfile, onFly, onProfile, onStartClock, onAnswer, onAnswerInForm, onSetup }: Props) {
  const results = useMemo(
    () => GOALS.map((g) => {
      const now = evaluateGoal(g, book.entries, book.profile);
      return { now, progress: progressOf(now, evaluateGoal(g, [], book.profile)) };
    }),
    [book],
  );
  const pace = useMemo(() => paceOf(book.entries, today()), [book.entries]);
  const focus = results.find((r) => r.now.goal.id === book.profile.focus) ?? results[0]!;
  const [settled, setSettled] = useState(() => isSnoozed('first-step'));
  const justStarting = settled && book.entries.length === 0 && Object.keys(book.profile.held).length === 0;
  const setFocus = (id: GoalId) => updateProfile((p) => ({ ...p, focus: id }));

  return (
    <div className="stack">
      {book.entries.length === 0 && !settled && (
        <FirstStep
          profile={book.profile}
          onSetup={onSetup}
          onDone={() => {
            snooze('first-step');
            // Said only by "I'm just starting": leaving the setup puts the card away too, but says nothing about the pilot.
            if (Object.keys(book.profile.held).length === 0) snooze('just-starting');
            setSettled(true);
          }}
        />
      )}

      {justStarting && (
        <div className="callout first-lesson">
          <p>{t('After your first lesson, tap + to log it.')}</p>
          <MedicalFields label={t('Your medical')} profile={book.profile} updateProfile={updateProfile} />
        </div>
      )}

      <CurrencyCard entries={book.entries} profile={book.profile} updateProfile={updateProfile} />

      <GoalDetail
        result={focus.now}
        progress={focus.progress}
        profile={book.profile}
        updateProfile={updateProfile}
        pace={pace}
        entries={book.entries}
        onFly={onFly}
        onProfile={onProfile}
        onStartClock={onStartClock}
        onAnswer={onAnswer}
        onAnswerInForm={onAnswerInForm}
        onSetup={onSetup}
        picker={
          <div className="goal-pick">
            <label htmlFor="focus">{t('Working on')}</label>
            {/* The goal reads as a title; the phone's own picker opens over it. */}
            <div className="goal-select">
              <span className="goal-name" aria-hidden="true">
                {t(focus.now.goal.name).replace(/ — (Aeroplane|Avion)$/, '')}
              </span>
              <select id="focus" value={focus.now.goal.id} onChange={(e) => setFocus(e.target.value as GoalId)}>
                {results.map(({ now, progress }) => (
                  <option key={now.goal.id} value={now.goal.id}>
                    {t(now.goal.name)}
                    {now.held ? t(' (held)') : now === focus.now ? '' : ` · ${t('{n}%', { n: progress.percent })}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        }
      />
    </div>
  );
}

interface DetailProps {
  result: GoalResult;
  progress: GoalProgress;
  profile: Profile;
  updateProfile: UpdateProfile;
  pace: Pace | null;
  entries: readonly Entry[];
  picker: ReactNode;
  onFly: (line: Partial<Entry>) => void;
  onProfile: () => void;
  onStartClock?: (() => void) | undefined;
  onAnswer: (entry: Entry) => unknown;
  onAnswerInForm: (entry: Entry) => void;
  onSetup: () => void;
}

/**
 * The first thing an empty logbook asks: where the pilot is. Everyone otherwise opens as a student starting a PPL. A
 * pilot with hours goes through the setup (D74), which used to be this card's licences and an "Add my hours" button.
 */
function FirstStep({ profile, onSetup, onDone }: { profile: Profile; onSetup: () => void; onDone: () => void }) {
  return (
    <div className="callout first-step">
      <div>
        <strong>{t('Already flying? Set up from your paper logbook.')}</strong>
        <p>{t('Your licences, your medical, your totals and what you’ve already passed, one step at a time.')}</p>
      </div>
      <button type="button" className="btn primary" onClick={onSetup}>
        {t('Set up step by step')}
      </button>
      <div className="first-step-more">
        <button type="button" className="link" onClick={onDone}>
          {Object.keys(profile.held).length > 0 ? t('Not now') : t('I’m just starting')}
        </button>
      </div>
    </div>
  );
}

/** Commercial training counts from this day, so it's asked where it's needed rather than left for Profile. */
function PplDate({ profile, updateProfile, onAnswer }: { profile: Profile; updateProfile: UpdateProfile; onAnswer: () => void }) {
  return (
    <label className="inline-field">
      <span>{t('When did you get your PPL?')}</span>
      <input
        type="date"
        max={today()}
        value={profile.held.ppl?.date ?? ''}
        onChange={(e) => {
          onAnswer();
          updateProfile((p) => ({ ...p, held: { ...p.held, ppl: { date: e.target.value } } }));
        }}
      />
    </label>
  );
}

/**
 * How much of a paper totals line came after the PPL, asked where the CPL needs it (D70). It used to be asked only in
 * the totals form, and only if the PPL was ticked before the totals went in. None and All are answered here; Some opens
 * the form at the boxes it needs.
 */
export function AfterPplQuestion({ entry, pplDate, onAnswer, onAnswerInForm }: { entry: Entry; pplDate: string; onAnswer: (e: Entry) => unknown; onAnswerInForm: (e: Entry) => void }) {
  const answer = (a: Answer) => onAnswer(withAfterPpl(entry, a));
  const hours = formatHours(derive(entry).total || entry.ftd);
  return (
    <fieldset className="question after-ppl-ask">
      <legend>
        {pplDate
          ? t('Your paper totals up to {date} ({hours} h): how much of it did you fly after your PPL was issued, {ppl}?', { date: dateText(entry.date), hours, ppl: dateText(pplDate) })
          : t('Your paper totals up to {date} ({hours} h): how much of it did you fly after your PPL was issued?', { date: dateText(entry.date), hours })}
      </legend>
      <p className="hint">{t('The CPL’s 65 h of commercial training count only after the PPL. Until you answer, all of it counts.')}</p>
      <div className="choices">
        <button type="button" className="choice" onClick={() => answer('none')}>
          {t('None of it')}
        </button>
        <button type="button" className="choice" onClick={() => answer('all')}>
          {t('All of it')}
        </button>
        <button type="button" className="choice" onClick={() => onAnswerInForm(entry)}>
          {t('Some of it…')}
        </button>
      </div>
    </fieldset>
  );
}

/**
 * For the setup (D74): what the hours can't show for a goal, ticked as done before today. Ground school, exams,
 * letters and the long cross-countries; not the goal's own flight test, which comes last.
 */
export function PastMilestones({ result, profile, updateProfile, empty = null }: { result: GoalResult; profile: Profile; updateProfile: UpdateProfile; empty?: ReactNode }) {
  // What was ticked just now stays in place, with its date still to fill in.
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());
  const pin = (id: string) => setPinned((p) => new Set(p).add(id));
  const rows = flatten(result.sections.filter((s) => s.section.kind !== 'skill').flatMap((s) => s.results)).filter(
    (x) => x.req.kind === 'milestone' && x.credited === null && (!isDone(x) || pinned.has(x.req.id)),
  );
  if (rows.length === 0) return <>{empty}</>;
  return (
    <ul className="reqs">
      {rows.map((x) => (
        <ReqRow key={x.req.id} r={{ ...x, children: [] }} goalId={result.goal.id} profile={profile} updateProfile={updateProfile} stays={() => false} pin={pin} past />
      ))}
    </ul>
  );
}

/** The hours are what a student comes to see; the standard's own order is prerequisites first. */
const hoursFirst = (sections: readonly SectionResult[]) => [...sections.filter((s) => s.section.kind === 'experience'), ...sections.filter((s) => s.section.kind !== 'experience')];

/** Nothing left to do in it. An info row is a figure to read, not something to finish. */
const isDone = (r: ReqResult): boolean => r.req.kind !== 'info' && r.met && r.children.every(isDone);

/** What the card says about a goal: held, finished, or how far along. Null with nothing to show yet. */
function factsOf(r: GoalResult, progress: GoalProgress): CardFacts | null {
  const goal = shortName(r.goal.short);
  if (r.held) return { headline: t('I earned my {goal}', { goal }), detail: r.held.date ? dateText(r.held.date) : t(r.goal.name), percent: null };
  if (r.complete) return { headline: t('Every {goal} requirement met', { goal }), detail: dateText(today()), percent: 100 };
  if (r.credited || progress.percent === 0) return null;
  return {
    headline: t('On the way to my {goal}', { goal }),
    detail: t('{have} of {need} h', { have: formatHours(progress.flown), need: formatHours(progress.need) }),
    percent: progress.percent,
  };
}

/** The day of the first solo in the log. Paper totals have no day of their own. */
function firstSoloDate(entries: readonly Entry[]): string | null {
  let first: string | null = null;
  for (const e of entries) if (!e.forward && derive(e).solo > 0 && (first === null || e.date < first)) first = e.date;
  return first;
}

function ShareProgress({ result, progress, entries }: { result: GoalResult; progress: GoalProgress; entries: readonly Entry[] }) {
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const facts = factsOf(result, progress);
  // The first solo's card stays to hand after its sheet has closed (D68).
  const solo = result.goal.id === 'ppl' ? firstSoloDate(entries) : null;
  const cards: { label: string; card: CardFacts }[] = [
    ...(facts ? [{ label: t('Share my progress'), card: facts }] : []),
    ...(solo ? [{ label: t('Share my first solo'), card: { headline: t('My first solo'), detail: dateText(solo), percent: null } }] : []),
  ];
  if (cards.length === 0) return null;
  return (
    <p className="share-progress">
      {cards.map(({ label, card }) => (
        <button
          key={label}
          type="button"
          className="link"
          onClick={() => {
            setFailed(false);
            setSaved(null);
            shareCard(card).then(setSaved, () => setFailed(true));
          }}
        >
          {label}
        </button>
      ))}
      {saved && (
        <span className="hint" role="status">
          {' '}
          {t('Saved as {name}, with your downloads.', { name: saved })}
        </span>
      )}
      {failed && (
        <span className="field-error" role="alert">
          {' '}
          {t('Couldn’t make the picture.')}
        </span>
      )}
    </p>
  );
}

function GoalDetail({ result: r, progress, profile, updateProfile, pace, entries, picker, onFly, onProfile, onStartClock, onAnswer, onAnswerInForm, onSetup }: DetailProps) {
  const { goal } = r;
  const holding = GOALS.filter((g) => g.id !== goal.id && profile.held[g.id] !== undefined);
  const cost = costOf(r, profile);
  const [ratesOpen, setRatesOpen] = useState(false);
  // What was ticked just now stays in place, with its date and mark still to fill in.
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());
  const pin = (id: string) => setPinned((p) => new Set(p).add(id));
  const list = useRef<HTMLDivElement>(null);
  const toList = () => {
    // Focus goes too, so a keyboard or a screen reader carries on from there.
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  // Held, the requirements are for reference, so they all stay.
  const showAll = r.held !== null || r.credited !== null;
  // After paper totals: what the hours can't show, asked here rather than 2,000 px down the page.
  const [caughtUp, setCaughtUp] = useState(() => isSnoozed('catch-up'));
  const toCatch =
    !showAll && !caughtUp && entries.some((e) => e.forward)
      ? r.sections
          .filter((s) => s.section.kind === 'prerequisites' || s.section.kind === 'knowledge')
          .flatMap((s) => s.results)
          .filter((x) => (x.req.kind === 'medical' || x.req.kind === 'milestone') && (!isDone(x) || pinned.has(x.req.id)))
      : [];
  // CPL training counts from the PPL, so a PPL with no date, or totals that don't say what came after it, are asked first.
  const pplDate = profile.held.ppl?.date;
  const fromPpl = goal.scope?.from === 'ppl' && pplDate !== undefined && !showAll;
  const afterPpl = fromPpl ? entries.filter((e) => asksAfterPpl(e, pplDate)) : [];
  // Asked while it has no date, and kept while it's being answered: a date box holds a whole date from the first figure
  // of the year, and the box going then would leave the year 0002, or the 1st before the day is typed.
  const [answeringPpl, setAnsweringPpl] = useState(false);
  const pplUndated = fromPpl && (pplDate === '' || answeringPpl);
  const answerPpl = () => setAnsweringPpl(true);
  const askAbove = !showAll && !caughtUp && entries.some((e) => e.forward) && (toCatch.length > 0 || afterPpl.length > 0 || pplUndated);
  const catching = new Set(toCatch.map((x) => x.req.id));
  const stays = (x: ReqResult) => !catching.has(x.req.id) && (showAll || !isDone(x) || pinned.has(x.req.id));
  const finished = showAll ? [] : flatten(r.sections.flatMap((s) => s.results)).filter((x) => x.req.kind !== 'info' && x.met && !pinned.has(x.req.id));
  const setHeld = (date: string | null) =>
    updateProfile((p) => {
      const held = { ...p.held };
      if (date === null) delete held[goal.id];
      else held[goal.id] = { date };
      return { ...p, held };
    });

  return (
    <section className="card goal" aria-labelledby="goal-title">
      <header className="goal-head">
        <div className="goal-title">
          {picker}
          <h1 id="goal-title" className="sr-only">
            {t(goal.name)}
          </h1>
        </div>
        {r.held && (
          <div className="held-box">
            <label>
              <span>{t('Held since')}</span>
              <input type="date" value={r.held.date} onChange={(e) => setHeld(e.target.value)} />
            </label>
            <button type="button" className="link" onClick={() => setHeld(null)}>
              {t('Mark as not held')}
            </button>
          </div>
        )}
      </header>

      {holding.length > 0 && (
        <p className="holding">
          {t('You hold:')}{' '}{holding.map((g) => shortName(g.short)).join(' · ')}.{' '}
          <button type="button" className="link" onClick={onProfile}>
            {t('Change this in Profile.')}
          </button>
        </p>
      )}

      {/* On a wide screen the plan and the requirements sit side by side (D67); held, the list is all there is. */}
      <div className={`goal-body${r.held || r.credited ? '' : ' is-split'}`}>
        <div className="goal-plan">
          {r.held || r.credited ? (
            <p className="banner ok">{r.held ? t('You hold this. The requirements are below for reference.') : t(r.credited ?? '')}</p>
          ) : (
            <div className="hero">
              <Ring percent={progress.percent} />
              <div className="hero-hours">
                {progress.need > 0 && (
                  <span className="hero-figure">
                    {/* The space is outside the small, so on the narrowest phones "of 200.0 h" can go to the next line. */}
                    {formatHours(progress.flown)}{' '}
                    <small>{t('of')}{' '}{formatHours(progress.need)}{' '}{t('h')}</small>
                  </span>
                )}
                <span className="stat-label">{progress.left > 0 ? t('at least {hours} h to go', { hours: formatHoursUp(progress.left) }) : progress.need > 0 ? t('All hours flown') : t('No minimum hours')}</span>
              </div>
              {cost && <CostStat result={r} cost={cost} profile={profile} onRates={() => setRatesOpen(true)} />}
            </div>
          )}
          {/* Where the plan is above the list rather than beside it, the list can be three screens down (D71). */}
          {!r.held && !r.credited && !r.complete && (
            <p className="to-reqs">
              {t('{done} of {total} requirements met', { done: r.done, total: r.total })}
              {' · '}
              <button type="button" className="link" onClick={toList}>
                {t('See what’s left')}
              </button>
            </p>
          )}
          <Finish result={r} pace={pace} logged={entries.length > 0} cost={cost} />
          {askAbove && (
            <section className="catch-up" aria-labelledby="catch-up-title">
              <h2 id="catch-up-title">{t('A few things your hours can’t show')}</h2>
              {pplUndated && <PplDate profile={profile} updateProfile={updateProfile} onAnswer={answerPpl} />}
              {afterPpl.map((e) => (
                <AfterPplQuestion key={e.id} entry={e} pplDate={pplDate ?? ''} onAnswer={onAnswer} onAnswerInForm={onAnswerInForm} />
              ))}
              {toCatch.length > 0 && (
                <ul className="reqs">
                  {toCatch.map((x) => (
                    <ReqRow key={x.req.id} r={{ ...x, children: [] }} goalId={goal.id} profile={profile} updateProfile={updateProfile} stays={() => false} pin={pin} past />
                  ))}
                </ul>
              )}
              <p className="row">
                <button type="button" className="link" onClick={onSetup}>
                  {t('Go through it step by step')}
                </button>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    snooze('catch-up');
                    setCaughtUp(true);
                  }}
                >
                  {t('Later')}
                </button>
              </p>
            </section>
          )}
          {r.complete && !r.held && !r.credited && (
            <div className="banner ok goal-complete">
              <span>
                <strong>{t('Every')}{' '}{shortName(goal.short)}{' '}{t('requirement is met.')}</strong>{' '}{t('Time to send in your application.')}
              </span>
              <button type="button" className="btn primary small" onClick={() => setHeld('')}>
                {t('Mark')}{' '}{shortName(goal.short)}{' '}{t('as held')}
              </button>
            </div>
          )}
          <NextFlightCard result={r} entries={entries} profile={profile} onFly={onFly} onStartClock={onStartClock} />
          <Route result={r} progress={progress} />
          <WhatIf result={r} pace={pace} cost={cost} />
          {cost && <CostDetail result={r} cost={cost} profile={profile} onRates={() => setRatesOpen(true)} />}
          {ratesOpen && <RatesSheet profile={profile} updateProfile={updateProfile} onClose={() => setRatesOpen(false)} />}
          {'unpriced' in goal.cost && !r.held && !r.credited && <p className="note cost-none">{t(goal.cost.unpriced)}</p>}
        </div>

        <div className="goal-reqs" ref={list} tabIndex={-1} aria-label={t('What’s left')} role="region">
          {r.gates.length > 0 && !r.held && (
            <ul className="gates" aria-label={t('What is unlocked')}>
              {r.gates.map((g) => (
                <Gate key={g.gate.label} gate={g} />
              ))}
            </ul>
          )}

          {r.scope && (
            <ScopeControl result={r} profile={profile} updateProfile={updateProfile} askedAbove={askAbove} askPpl={pplUndated} onAnswerPpl={answerPpl}>
              {!askAbove && afterPpl.map((e) => <AfterPplQuestion key={e.id} entry={e} pplDate={pplDate ?? ''} onAnswer={onAnswer} onAnswerInForm={onAnswerInForm} />)}
            </ScopeControl>
          )}

          {!r.held && !r.credited && <p className="left-count">{t('{done} of {total} requirements met', { done: r.done, total: r.total })}</p>}
          {(showAll ? r.sections : hoursFirst(r.sections)).map((s) => {
            const open = s.results.filter(stays);
            if (open.length === 0) return null;
            return (
              <div key={s.section.title} className="req-section">
                <h2>{t(s.section.title)}</h2>
                <ul className="reqs">
                  {open.map((x) => (
                    <ReqRow key={x.req.id} r={x} goalId={goal.id} profile={profile} updateProfile={updateProfile} stays={stays} pin={pin} />
                  ))}
                </ul>
              </div>
            );
          })}
          {finished.length > 0 && (
            <details className="req-done">
              <summary>{t('Done (')}{finished.length})</summary>
              <ul className="reqs">
                {finished.map((x) => (
                  <ReqRow key={x.req.id} r={{ ...x, children: [] }} goalId={goal.id} profile={profile} updateProfile={updateProfile} stays={() => false} pin={pin} />
                ))}
              </ul>
            </details>
          )}
          {!r.held && !r.complete && (
            <button type="button" className="link goal-held" onClick={() => setHeld('')}>
              {t('Mark')}{' '}{shortName(goal.short)}{' '}{t('as held')}
            </button>
          )}
        </div>

        <div className="goal-foot">
          <ShareProgress result={r} progress={progress} entries={entries} />
          <p className="eyebrow goal-source">
            {t('Transport Canada ·')}{' '}
            <a href={STANDARD_URL} target="_blank" rel="noreferrer">
              {t('Standard')}{' '}{goal.cite}
            </a>{' '}
            {t('· current to')}{' '}{STANDARD_CURRENT}{t(', checked nightly')}
          </p>
        </div>
      </div>
    </section>
  );
}

function shortfall(r: ReqResult): string {
  if (r.req.kind === 'time') return keepUnits(t('{label}: {value}', { label: t(r.req.label), value: t('{hours} h to go', { hours: formatHoursUp(r.need - r.have) }) }));
  if (r.req.kind === 'count') return t('{label}: {value}', { label: t(r.req.label), value: t('{amount} to go', { amount: r.need - r.have }) });
  return keepUnits(t(r.req.label));
}

function Gate({ gate: g }: { gate: GateResult }) {
  const status = gateStatus(g);
  const title = (
    <>
      <strong>{t(g.gate.label)}</strong>
      <span className="gate-status">{status}</span>
    </>
  );
  return (
    <li className={`gate${g.met ? ' is-open' : ''}`}>
      <span className="gate-icon">
        <LockIcon open={g.met} />
      </span>
      {g.met || g.passed ? (
        <div className="gate-line">{title}</div>
      ) : (
        <details className="gate-more">
          <summary className="gate-line">{title}</summary>
          <p className="cite">{g.gate.cite}</p>
          <ul className="gate-open">
            {g.open.map((o) => (
              <li key={o.req.id}>{shortfall(o)}</li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

interface ScopeProps {
  result: GoalResult;
  profile: Profile;
  updateProfile: UpdateProfile;
  askedAbove: boolean;
  /** Whether to ask the PPL's date, and what to say when it's being answered. */
  askPpl: boolean;
  onAnswerPpl: () => void;
  children?: ReactNode;
}

function ScopeControl({ result: r, profile, updateProfile, askedAbove, askPpl, onAnswerPpl, children }: ScopeProps) {
  const id = r.goal.id;
  const override = profile.trainingStart[id] ?? '';
  // The CPL counts from the PPL's date, which is in Profile already: a second box with the same date in it read as a
  // second question (D78). It's a sentence, and a box only for counting from another day.
  const [editing, setEditing] = useState(false);
  const fromPpl = r.goal.scope?.from === 'ppl';
  const start = r.scope?.start ?? '';
  const setStart = (date: string) =>
    updateProfile((p) => {
      const trainingStart = { ...p.trainingStart };
      if (date) trainingStart[id] = date;
      else delete trainingStart[id];
      return { ...p, trainingStart };
    });
  return (
    <div className="scope">
      <p>{r.goal.scope && t(r.goal.scope.label)}</p>
      {r.scope?.message && <p className="warn-text">{r.scope.message}</p>}
      {askedAbove && r.scope?.message && <p className="hint">{t('It’s asked above, under “A few things your hours can’t show”.')}</p>}
      {askPpl && !askedAbove && <PplDate profile={profile} updateProfile={updateProfile} onAnswer={onAnswerPpl} />}
      {children}
      {/* With no PPL ticked there's no day to say, and the box is the only way to give one. */}
      {!fromPpl || override || editing || (!start && !profile.held.ppl) ? (
        <>
          <label className="inline-field">
            <span>{t('Count training from')}</span>
            <input type="date" value={override || start} autoFocus={editing && !override} onChange={(e) => setStart(e.target.value)} />
          </label>
          {override && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setStart('');
                setEditing(false);
              }}
            >
              {fromPpl ? t('Count from my PPL') : t('Use the default')}
            </button>
          )}
        </>
      ) : (
        start && (
          <p className="muted">
            {t('That’s {date}.', { date: dateText(start) })}{' '}
            <button type="button" className="link" onClick={() => setEditing(true)}>
              {t('Count from another day')}
            </button>
          </p>
        )
      )}
    </div>
  );
}

interface RowProps {
  r: ReqResult;
  goalId: GoalId;
  profile: Profile;
  updateProfile: UpdateProfile;
  /** Whether a sub-requirement stays in this list. */
  stays: (r: ReqResult) => boolean;
  pin: (id: string) => void;
  /** Already one level in: its own children are listed beside it, not under it. */
  nested?: boolean;
  /** Asked about after paper totals: what's ticked was done before today, so it starts with no date (D70). */
  past?: boolean;
}

/** Everything under a requirement, one level in however deep the standard goes. A child that's done takes its own children with it. */
const below = (rs: readonly ReqResult[], stays: (r: ReqResult) => boolean): ReqResult[] => rs.filter(stays).flatMap((c) => [c, ...below(c.children, stays)]);

function ReqRow({ r, goalId, profile, updateProfile, stays, pin, nested = false, past = false }: RowProps) {
  const { req } = r;
  const fieldId = `${goalId}-${req.id}`;
  // Our readings stay in view (D3); the other notes are a tap away (D67).
  const aside = req.note && !req.reading ? req.note : null;
  const [noteOpen, setNoteOpen] = useState(false);
  const under = nested ? [] : below(r.children, stays);
  return (
    <li className={`req${r.met ? ' is-met' : ''}`}>
      <div className="req-line">
        {req.kind === 'milestone' ? (
          <MilestoneCheck r={r} fieldId={fieldId} updateProfile={updateProfile} pin={pin} past={past} />
        ) : (
          <span className={`dot${r.met ? ' is-met' : ''}`} aria-hidden="true">
            {r.met && <CheckIcon />}
          </span>
        )}
        <div className="req-body">
          <div className="req-label">
            {req.kind === 'milestone' ? (
              <label htmlFor={fieldId}>{keepUnits(t(req.label))}</label>
            ) : (
              <span>{keepUnits(t(req.label))}</span>
            )}
            <span className="sr-only">{r.met ? t(' (met)') : t(' (not met)')}</span>
          </div>
          <div className="req-meta">
            {(req.kind === 'time' || req.kind === 'count') && <Meter r={r} />}
            <span className="cite">{req.cite}</span>
            {aside && (
              <button type="button" className="link note-toggle" aria-label={t('Note')} aria-expanded={noteOpen} aria-controls={`${fieldId}-note`} onClick={() => setNoteOpen((o) => !o)}>
                <InfoIcon />
              </button>
            )}
          </div>
          {aside && (
            <p id={`${fieldId}-note`} className="note" hidden={!noteOpen}>
              {keepUnits(t(aside))}
            </p>
          )}
          {req.kind === 'milestone' && <MilestoneControls r={r} updateProfile={updateProfile} />}
          <Validity r={r} />
          {r.exam && !r.exam.passed && <ExamPanel exam={r.exam} />}
          {req.kind === 'held' && r.met && <p className="credit">{r.value}</p>}
          {req.kind === 'held' && !r.met && (
            <button
              type="button"
              className="link"
              onClick={() => updateProfile((p) => ({ ...p, held: { ...p.held, [req.anyOf[0]!]: { date: '' } } }))}
            >
              {t('Mark')}{' '}{shortName(goalById(req.anyOf[0]!).short)}{' '}{t('as held')}
            </button>
          )}
          {req.kind === 'medical' && <MedicalFields label={t('Your medical')} profile={profile} updateProfile={updateProfile} />}
          {req.kind === 'info' && <p className="info-value">{r.value}</p>}
          {r.credited && <p className="credit">{t(r.credited)}</p>}
          {r.hint && <p className="hint-text">{r.hint}</p>}
          {req.note && req.reading && (
            <p className="note">
              <span className="reading">{t('Our reading. Ask your school.')}</span> {keepUnits(t(req.note))}
            </p>
          )}
        </div>
      </div>
      {under.length > 0 && (
        <ul className="reqs nested">
          {under.map((c) => (
            <ReqRow key={c.req.id} r={c} goalId={goalId} profile={profile} updateProfile={updateProfile} stays={stays} pin={pin} nested />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Whether Transport Canada would let you sit a written exam yet (421.13). */
function ExamPanel({ exam }: { exam: ExamResult }) {
  const left = exam.checks.filter((c) => !c.met).length;
  return (
    <details className={`exam-check${exam.ready ? ' is-ready' : ''}`}>
      <summary className="exam-check-title">
        {exam.ready ? t('You can write the {exam}.', { exam: exam.name }) : left === 1 ? t('Can you write the {exam} yet? Not yet: 1 thing left.', { exam: exam.name }) : t('Can you write the {exam} yet? Not yet: {n} things left.', { exam: exam.name, n: left })}
      </summary>
      <ul aria-label={t('To write the {exam}', { exam: exam.name })}>
        {exam.checks.map((c) => (
          <li key={c.req.id} className={c.met ? 'is-met' : ''}>
            <span className="mini-dot" aria-hidden="true">
              {c.met && <CheckIcon />}
            </span>
            <span>
              {t(c.req.label)} <span className="cite">{c.req.cite}</span>
              <span className="sr-only">{c.met ? t(' (done)') : t(' (not yet)')}</span>
              {checkDetail(c) && <span className="check-detail"> · {checkDetail(c)}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="hint">{t('On the day, bring government photo ID (421.13(2)).')}</p>
    </details>
  );
}

const SOON_DAYS = 60;

/** How long a dated item still counts, or that it has run out (D44). */
function Validity({ r }: { r: ReqResult }) {
  if (r.until === null || r.credited !== null) return null;
  const until = dateText(r.until);
  const dated = r.record?.date ? dateText(r.record.date) : '';
  if (r.stale) {
    if (r.req.kind === 'medical') return <p className="hint-text">{t('Your medical ran out on')}{' '}{until}{t('. Renew it for this to count.')}</p>;
    if (r.req.kind === 'milestone' && r.req.validMonths !== undefined) {
      return <p className="hint-text">{t('Dated')}{' '}{dated}{t(', more than')}{' '}{r.req.validMonths}{' '}{t('months ago, so it doesn’t count any more. It has to be done again.')}</p>;
    }
    return <p className="hint-text">{t('Dated')}{' '}{dated}{t(', more than')}{' '}{r.req.kind === 'milestone' ? r.req.maxAgeDays : 0}{' '}{t('days ago, so it can’t be used any more. Ask for a new one.')}</p>;
  }
  const days = (Date.parse(r.until) - Date.parse(today())) / 86_400_000;
  if (days <= SOON_DAYS) return <p className="note"><span className="warn-text">{t('Runs out on')}{' '}{until}.</span></p>;
  return <p className="note muted">{t('Counts until')}{' '}{until}.</p>;
}

function checkDetail(c: ReqResult): string {
  switch (c.req.kind) {
    case 'time':
      return c.met ? `${formatHours(c.have)} h` : t('{have} of {need} h, {left} h to go', { have: formatHours(c.have), need: formatHours(c.need), left: formatHoursUp(c.need - c.have) });
    case 'medical':
      if (c.stale && c.until) return t('ran out on {date}', { date: dateText(c.until) });
      return c.met ? '' : t('set your medical in Profile');
    case 'milestone':
      if (c.credited) return t(c.credited);
      if (c.stale && c.until) return t('ran out on {date}', { date: dateText(c.until) });
      if (c.met) return c.record?.date ? t('ticked {date}', { date: c.record.date }) : t('ticked');
      return t('tick it above when you have it');
    default:
      return '';
  }
}

function Meter({ r }: { r: ReqResult }) {
  const isTime = r.req.kind === 'time';
  const show = (n: number) => (isTime ? formatHours(n) : String(n));
  const pct = Math.min(100, Math.round((r.have / Math.max(1, r.need)) * 100));
  const left = r.need - r.have;
  return (
    <>
      <span className="bar" aria-hidden="true">
        <span style={{ width: `${r.met ? 100 : pct}%` }} />
      </span>
      <span className="meter-figures">
        {show(r.have)} / {show(r.need)}
        {isTime ? ' h' : ''}
        {!r.met && left > 0 && <strong> · {isTime ? `${formatHoursUp(left)} h` : left}{' '}{t('to go')}</strong>}
      </span>
    </>
  );
}

function setMilestone(updateProfile: UpdateProfile, key: string, next: MilestoneRecord | null) {
  return updateProfile((p) => {
    const milestones = { ...p.milestones };
    if (next) milestones[key] = next;
    else delete milestones[key];
    return { ...p, milestones };
  });
}

/** The status dot doubles as the checkbox for things the log can't show. */
function MilestoneCheck({ r, fieldId, updateProfile, pin, past }: { r: ReqResult; fieldId: string; updateProfile: UpdateProfile; pin: (id: string) => void; past: boolean }) {
  if (r.req.kind !== 'milestone') return null;
  const { key } = r.req;
  return (
    <span className={`dot check-dot${r.met ? ' is-met' : ''}`}>
      <input
        id={fieldId}
        type="checkbox"
        checked={r.record !== null || r.credited !== null}
        disabled={r.credited !== null}
        onChange={(e) => {
          pin(r.req.id);
          setMilestone(updateProfile, key, e.target.checked ? { date: past ? '' : today() } : null);
        }}
      />
      {r.met && <CheckIcon />}
    </span>
  );
}

function MilestoneControls({ r, updateProfile }: { r: ReqResult; updateProfile: UpdateProfile }) {
  if (r.req.kind !== 'milestone' || r.record === null) return null;
  const { key, minScore } = r.req;
  const rec = r.record;
  const set = (next: MilestoneRecord) => setMilestone(updateProfile, key, next);
  return (
    <div className="milestone">
      <label className="inline-field">
        <span>{t('Date')}</span>
        <input type="date" value={rec.date} onChange={(e) => set({ ...rec, date: e.target.value })} />
      </label>
      {minScore !== undefined && (
        <label className="inline-field">
          <span>{t('Mark %')}</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            className="score"
            value={rec.score ?? ''}
            onChange={(e) => {
              const { score: _old, ...rest } = rec;
              const n = e.target.value === '' ? null : Number(e.target.value);
              set(n === null || Number.isNaN(n) ? rest : { ...rest, score: Math.min(100, Math.max(0, n)) });
            }}
          />
        </label>
      )}
      {r.scoreLow && <span className="warn-text">{t('Pass mark is')}{' '}{t('{n}%', { n: minScore! })}.</span>}
      {minScore !== undefined && rec.score === undefined && <span className="hint">{t('Enter your overall mark so the app can check it.')}</span>}
      {!rec.date && <span className="hint">{t('When was it? The date decides how long it counts.')}</span>}
    </div>
  );
}
