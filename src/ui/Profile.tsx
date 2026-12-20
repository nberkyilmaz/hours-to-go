import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../api';
import { readCsv, type CsvRead } from '../model/csv';
import type { Entry } from '../model/entry';
import { hasContent, parseLogbook, type Logbook } from '../model/store';
import type { LogbookState } from '../useLogbook';
import { SignedIn } from './Account';
import { Feedback } from './Feedback';
import { HeldList } from './Held';
import { exportLogbook, exportSpreadsheet } from './export';
import { ImportCsv } from './ImportCsv';
import { MedicalFields } from './Medical';
import { PRIVACY_URL, STANDARD_CURRENT, STANDARD_URL } from './links';
import { RatesSheet } from './Cost';
import { LanguageSwitch } from './Language';
import { ShareSection } from './Share';
import { useSlow, useWake } from './useSlow';
import { lang, t } from '../i18n';

/** A part of Profile a link elsewhere opens it at (D77). */
export type ProfilePart = 'held';

export function ProfileView({ lb, onSetup, at = null }: { lb: LogbookState; onSetup: () => void; at?: ProfilePart | null }) {
  const { book, mode } = lb;
  const held = useRef<HTMLHeadingElement>(null);
  // "Change this in Profile" is about the licences, which a guest has below the sign-up form. After the app's own
  // scroll to the top of a tab, so a frame later.
  useEffect(() => {
    if (at !== 'held') return;
    const frame = requestAnimationFrame(() => {
      held.current?.scrollIntoView?.({ block: 'start' });
      held.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [at]);
  const account = (
        <section className="card pad" aria-labelledby="account-title">
          <h2 id="account-title">{t('Your profile')}</h2>
          {mode.kind === 'account' ? (
            <SignedIn lb={lb} account={mode} />
          ) : (
            <>
              <p className="muted">
                {t('Right now your logbook is saved in this browser only. Create a free profile to keep it safe and to use it on your phone and your computer.')}
              </p>
              <AuthForm lb={lb} />
            </>
          )}
        </section>
  );
  const pilot = (
        <section className="card pad" aria-labelledby="held-title">
          <h2 id="held-title" ref={held} tabIndex={-1}>
            {t('Licences and ratings you hold')}
          </h2>
          <p className="muted">
            {t('Tick what you already have. Your PPL date matters: CPL training only counts from that day.')}{' '}
            <button type="button" className="link" onClick={onSetup}>
              {t('Or go through it all step by step.')}
            </button>
          </p>
          <HeldList profile={book.profile} updateProfile={lb.updateProfile} />
          <h3 className="profile-sub">{t('Medical certificate')}</h3>
          <MedicalFields label={t('Category')} profile={book.profile} updateProfile={lb.updateProfile} />
        </section>
  );
  return (
    <div className="profile-cols">
      <h1 className="sr-only">{t('Profile')}</h1>
      {/* Two columns on a wide screen (D67), each keeping its place while a form in the other grows. Signed in, what's
          kept changing here is the pilot's own details, so they come first; a guest comes here to make a profile. */}
      <div className="stack">
        {mode.kind === 'account' ? (
          <>
            {pilot}
            {account}
          </>
        ) : (
          <>
            {account}
            {pilot}
          </>
        )}
      </div>
      <div className="stack">
        <Settings lb={lb} />

        {mode.kind === 'account' && <ShareSection />}

        <DataSection lb={lb} />

        <Feedback signedInAs={mode.kind === 'account' ? mode.email : null} />

        <section className="card pad muted small">
          <p>
            {t('Requirements come from Transport Canada')}{' '}
            <a href={STANDARD_URL} target="_blank" rel="noreferrer">
              {t('CAR Standard 421')}
            </a>{' '}
            {t('(text current to')}{' '}{STANDARD_CURRENT}{t(', checked against Transport Canada’s page every night). This app is a study and planning aid, not an official record: your certified personal log and Transport Canada decide what counts. Check anything that matters with your flight training unit.')}
          </p>
          <p>
            <a href={PRIVACY_URL}>{t('Privacy and terms')}</a>
          </p>
        </section>
      </div>
    </div>
  );
}

/** What the app does for this pilot rather than what they've flown: one home for it (D77). */
function Settings({ lb }: { lb: LogbookState }) {
  const [rates, setRates] = useState(false);
  const own = lb.book.profile.rates !== null;
  return (
    <section className="card pad" aria-labelledby="settings-title">
      <h2 id="settings-title">{t('Settings')}</h2>
      <dl className="settings">
        <div>
          <dt>{t('Language')}</dt>
          <dd>
            <span>{lang() === 'fr' ? 'Français' : 'English'}</span>
            <LanguageSwitch reopen="profile" />
          </dd>
        </div>
        <div>
          <dt>{t('Prices on Progress')}</dt>
          <dd>
            <span>{own ? t('Your school’s rates') : t('Sample rates')}</span>
            <button type="button" className="link" onClick={() => setRates(true)}>
              {own ? t('Change the rates') : t('Enter your school’s rates')}
            </button>
          </dd>
        </div>
      </dl>
      {rates && <RatesSheet profile={lb.book.profile} updateProfile={lb.updateProfile} onClose={() => setRates(false)} />}
    </section>
  );
}

export type AuthTab = 'signup' | 'signin' | 'forgot';

interface AuthFormProps {
  lb: LogbookState;
  /** Given by a screen whose heading changes with the choice; otherwise the form keeps it. */
  tab?: AuthTab;
  onTabChange?: (tab: AuthTab) => void;
}

const SUBMIT: Record<AuthTab, string> = { signup: t('Create profile'), signin: t('Sign in'), forgot: t('Send reset link') };

/**
 * Create a profile, sign in, or ask for a password-reset link. On the Profile tab, and on the
 * welcome screen a new browser opens to.
 */
export function AuthForm({ lb, tab: givenTab, onTabChange }: AuthFormProps) {
  const [ownTab, setOwnTab] = useState<AuthTab>('signup');
  const tab = givenTab ?? ownTab;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  /** Where a reset link was asked for, once it has been. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const slow = useSlow(busy);
  const local = hasContent(lb.guest);
  const offline = lb.mode.kind === 'guest' && lb.mode.offline;

  const setTab = (next: AuthTab) => {
    setError(null);
    setSentTo(null);
    (onTabChange ?? setOwnTab)(next);
  };

  // A sleeping server takes up to a minute to wake.
  const wake = useWake();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('Enter your email address, like you@example.com.'));
    if (tab !== 'forgot' && password === '') return setError(t('Enter a password.'));
    if (tab === 'signup' && password.length < 8) return setError(t('Use at least 8 characters for your password.'));
    setBusy(true);
    try {
      if (tab === 'forgot') {
        await api.forgotPassword(email);
        setSentTo(email.trim());
      } else {
        await (tab === 'signup' ? lb.signUp(email, password) : lb.signIn(email, password));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {offline && <p className="warn-text">{t('Can’t reach the server right now, so signing in won’t work until the connection is back.')}</p>}
      {tab !== 'forgot' && (
        <div
          className="segmented"
          role="tablist"
          aria-label={t('Profile')}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            e.currentTarget.querySelector<HTMLElement>('[aria-selected="false"]')?.focus();
            setTab(tab === 'signup' ? 'signin' : 'signup');
          }}
        >
          <button type="button" role="tab" aria-selected={tab === 'signup'} tabIndex={tab === 'signup' ? 0 : -1} className={tab === 'signup' ? 'is-on' : ''} onClick={() => setTab('signup')}>
            {t('New profile')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'signin'} tabIndex={tab === 'signin' ? 0 : -1} className={tab === 'signin' ? 'is-on' : ''} onClick={() => setTab('signin')}>
            {t('Sign in')}
          </button>
        </div>
      )}
      {sentTo ? (
        <div className="auth">
          <p className="banner ok" role="status">
            {t('If there’s a profile for')}{' '}{sentTo}{t(', a link to choose a new password is on its way. It works for an hour. If it hasn’t arrived in a few minutes, check your spam folder.')}
          </p>
          <button type="button" className="link" onClick={() => setTab('signin')}>
            {t('Back to sign in')}
          </button>
        </div>
      ) : (
        <form className="auth" onSubmit={submit} onFocus={wake} noValidate>
          {tab === 'forgot' && <p className="hint">{t('Enter the email for your profile, and we’ll send you a link to choose a new password.')}</p>}
          <div className="field">
            <label htmlFor="auth-email">{t('Email')}</label>
            <input id="auth-email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {tab !== 'forgot' && (
            <div className="field">
              <span className="label-row">
                <label htmlFor="auth-password">{t('Password')}</label>
                <button type="button" className="link" onClick={() => setShowPassword(!showPassword)} aria-pressed={showPassword}>
                  {showPassword ? t('Hide') : t('Show')}
                </button>
              </span>
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                minLength={tab === 'signup' ? 8 : undefined}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={tab === 'signup' ? 'auth-length' : undefined}
                // The hint under the box is left off a phone's first screen; this says it in no extra room.
                placeholder={tab === 'signup' ? t('At least 8 characters') : undefined}
              />
              {tab === 'signup' && (
                <p id="auth-length" className="hint auth-length">
                  {t('At least 8 characters.')}
                </p>
              )}
            </div>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          {tab === 'signup' && local && <p className="hint">{t('Everything you’ve logged on this device moves into your new profile.')}</p>}
          {tab === 'signin' && local && <p className="hint">{t('After you sign in you can add what’s on this device to your profile.')}</p>}
          {slow && (
            <p className="hint" role="status">
              {t('The server is waking up. If nobody has used Hours to Go for a while, this takes up to a minute.')}
            </p>
          )}
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? t('One moment…') : SUBMIT[tab]}
          </button>
          {tab === 'signup' && (
            <p className="hint">
              {t('Creating a profile means you agree to the')}{' '}<a href={PRIVACY_URL}>{t('privacy and terms')}</a>.
            </p>
          )}
          {tab === 'signin' && (
            <button type="button" className="link" onClick={() => setTab('forgot')}>
              {t('Forgot your password?')}
            </button>
          )}
          {tab === 'forgot' && (
            <button type="button" className="link" onClick={() => setTab('signin')}>
              {t('Back to sign in')}
            </button>
          )}
        </form>
      )}
    </>
  );
}

function DataSection({ lb }: { lb: LogbookState }) {
  const file = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [csv, setCsv] = useState<CsvRead | null>(null);

  const importBook = async (f: File) => {
    setMessage(null);
    setCsv(null);
    const text = await f.text().catch(() => '');
    if (!text.trimStart().startsWith('{')) {
      const read = readCsv(text);
      if (typeof read === 'string') setMessage(read);
      else setCsv(read);
      return;
    }
    let parsed: Logbook | null = null;
    try {
      parsed = parseLogbook(JSON.parse(text));
    } catch {
      parsed = null;
    }
    if (!parsed) {
      setMessage(t('That file isn’t a Hours to Go export.'));
      return;
    }
    const ok = await lb.importLogbook(parsed);
    if (ok) setMessage(t('Added the entries from the file that weren’t already here. Nothing was deleted.'));
  };

  const addCsv = async (fresh: Entry[]) => {
    const ok = await lb.importLogbook({ version: 2, entries: fresh, profile: lb.book.profile });
    if (!ok) return;
    setCsv(null);
    setMessage(fresh.length === 1 ? t('Added 1 line. Nothing was deleted.') : t('Added {n} lines. Nothing was deleted.', { n: fresh.length }));
  };

  return (
    <section className="card pad" aria-labelledby="data-title">
      <h2 id="data-title">{t('Your data')}</h2>
      <p className="muted">
        {t('Download a copy any time. The logbook file is the full backup. The spreadsheet opens in Excel, and has the headings to use for bringing in your own. Importing adds entries from either and never deletes anything.')}
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={() => exportLogbook(lb.book)}>
          {t('Export logbook')}
        </button>
        <button type="button" className="btn" onClick={() => exportSpreadsheet(lb.book)}>
          {t('Export for a spreadsheet')}
        </button>
        <button type="button" className="btn" onClick={() => file.current?.click()}>
          {t('Import a file')}
        </button>
        <a className="btn" href="#print">
          {t('Print or save as PDF')}
        </a>
        <input
          ref={file}
          type="file"
          accept="application/json,.json,text/csv,.csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importBook(f);
          }}
        />
        {lb.mode.kind !== 'account' && lb.book.entries.length > 0 && (
          <button
            type="button"
            className="link danger"
            onClick={() => window.confirm(t('Erase the whole logbook saved in this browser? This can’t be undone.')) && lb.eraseGuest()}
          >
            {t('Erase this device’s logbook')}
          </button>
        )}
      </div>
      {csv && <ImportCsv read={csv} existing={lb.book.entries} onAdd={(fresh) => void addCsv(fresh)} onCancel={() => setCsv(null)} />}
      {message && <p className="hint">{message}</p>}
    </section>
  );
}
