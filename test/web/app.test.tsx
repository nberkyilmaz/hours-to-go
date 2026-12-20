import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { emptyLogbook, loadGuestLogbook, rememberSignedIn, rememberWelcomed, saveGuestLogbook } from '../../src/model/store';
import { line } from './fixtures';

// No server in these tests: every call answers "not signed in", so the app runs as a guest.
beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Sign in to continue.' }) })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('the app as a guest', () => {
  // Past the welcome screen, as a guest who chose to go on without a profile.
  beforeEach(() => rememberWelcomed());

  it('takes paper logbook totals and shows what is left for IFR Group 3', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add paper logbook totals' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/total to date/)).toBeTruthy();
    type('Single-engine day PIC', '40');
    type('Single-engine night PIC', '5');
    type('Cross-country day PIC', '26');
    expect(within(dialog).getByText(/Flight time on this line/).textContent).toContain('45.0 h');
    fireEvent.click(within(dialog).getByLabelText('All of it'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Straight to what it did, with no first solo to celebrate: those hours were flown long ago.
    const toast = screen.getByRole('status');
    expect(toast.textContent).toContain('45.0 h added from your paper logbook.');
    expect(toast.textContent).not.toContain('first solo');
    expect(within(toast).queryByRole('button', { name: 'Share' })).toBeNull();
    expect(screen.getByLabelText('Working on')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Logbook/ }));
    expect(screen.getByRole('list', { name: 'Logbook entries' }).textContent).toContain('Brought forward');

    fireEvent.click(screen.getByRole('button', { name: /Progress/ }));
    fireEvent.change(screen.getByLabelText('Working on'), { target: { value: 'ifr3' } });
    await screen.findByRole('heading', { name: 'Instrument Rating — Group 3' });
    expect(screen.getByText(/26\.0 \/ 50\.0/)).toBeTruthy();
    expect(screen.getAllByText(/24\.0 h to go/).length).toBeGreaterThan(0);

    // It survives a reload: the guest logbook is in this browser.
    cleanup();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    expect(screen.getByRole('list', { name: 'Logbook entries' }).querySelectorAll('.log-entry')).toHaveLength(1);
  });

  it('will not save cross-country time longer than the flight it is part of', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    fireEvent.click(screen.getAllByRole('button', { name: /Log a flight/ })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Paper columns' }));
    type('Single-engine day Dual', '1.0');
    type('Cross-country day Dual', '1:30');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/More than the day dual time on this line/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('logs an FTD session as ground time, not flight time', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    fireEvent.click(screen.getByRole('button', { name: /Log FTD session/ }));
    type('FTD session FTD', '1.5');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('list', { name: 'Logbook entries' }).textContent).toContain('1.5 FTD');
    expect(screen.getAllByText('Grand total')[0]?.nextElementSibling?.textContent).toBe('0.0');
  });

  it('takes paper totals in one entry, with the questions the columns can’t answer', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark PPL as held' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add paper logbook totals' }));
    type('Single-engine day Dual', '40');
    type('Single-engine night Dual', '5');
    type('Single-engine night PIC', '3.5');
    type('Takeoffs & landings Night', '34');
    expect(screen.queryByLabelText(/How many of the 34 night takeoffs/)).toBeNull();

    // Saving before answering points at the questions.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/so the solo requirements count the right time/)).toBeTruthy();
    expect(screen.getByText(/so the CPL counts only what came after your PPL/)).toBeTruthy();

    fireEvent.click(within(screen.getByRole('group', { name: /How much of your 3\.5 h of PIC time was solo/ })).getByLabelText('All of it'));
    fireEvent.click(within(screen.getByRole('group', { name: /after your PPL was issued/ })).getByLabelText('None of it'));
    type(/How many of the 34 night takeoffs/, '12');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /Progress/ }));
    fireEvent.change(screen.getByLabelText('Working on'), { target: { value: 'night' } });
    await screen.findByRole('heading', { name: 'Night Rating — Aeroplane' });
    expect(screen.getByText(/^12 \/ 10/)).toBeTruthy();
    expect(screen.getByText(/^3\.5 \/ 5\.0 h/)).toBeTruthy();
  });

  it('says under each written exam whether you can write it yet', async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Working on'), { target: { value: 'ifr3' } });
    expect(await screen.findByText('Can you write the INRAT yet? Not yet: 2 things left.')).toBeTruthy();
    const checks = screen.getByRole('list', { name: 'To write the INRAT' });
    expect(checks.textContent).toContain('Category 3 or 1 medical');
    expect(checks.textContent).toContain('5 h instrument flight or ground time');
    expect(checks.textContent).not.toContain('Letter of recommendation');
  });

  it('ticks off an exam with its mark', async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Working on'), { target: { value: 'ifr3' } });
    fireEvent.click(await screen.findByLabelText(/INRAT written exam/));
    fireEvent.change(await screen.findByLabelText('Mark %'), { target: { value: '65' } });
    expect(await screen.findByText(/Pass mark is 70%/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Mark %'), { target: { value: '84' } });
    await waitFor(() => expect(screen.queryByText(/Pass mark is 70%/)).toBeNull());
  });

  it('offers to create a profile once there is something to lose', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark PPL as held' }));
    expect(await screen.findByText(/only on this device/)).toBeTruthy();
  });

  it('prices what is left at sample rates, then at the school’s own, and keeps them', async () => {
    render(<App />);
    const price = () => screen.getByText('left to pay, at least').previousElementSibling?.textContent;
    await screen.findByText('left to pay, at least');
    expect(price()).toBe('$14,500');
    expect(screen.getByText(/at the 65 h average/).textContent).toBe('About $21,500 at the 65 h average');

    // The card's link opens the rates, ready to type in.
    fireEvent.click(screen.getByRole('button', { name: 'Enter your school’s rates' }));
    const aeroplane = screen.getByLabelText('Aeroplane, $ an hour');
    expect(document.activeElement).toBe(aeroplane);
    const table = screen.getByRole('table', { name: 'The cost to go, line by line' });
    expect(table.textContent).toContain('33.0 h with an instructor× $310$10,230');
    expect(table.textContent).toContain('12.0 h solo× $220$2,640');
    expect(screen.getByText(/At 65 h,\s+it would be about/).textContent).toContain('$21,500');

    // The first key typed makes the rates the pilot's own; the box being typed in must stay put.
    fireEvent.change(aeroplane, { target: { value: '2' } });
    expect(screen.getByLabelText('Aeroplane, $ an hour')).toBe(aeroplane);
    // Nor does the panel go while the rates are cleared to retype them.
    type('Aeroplane, $ an hour', '');
    type('Instructor, $ an hour', '');
    expect(screen.getByLabelText('Aeroplane, $ an hour')).toBe(aeroplane);

    type('Aeroplane, $ an hour', '200');
    type('Instructor, $ an hour', '80');
    type('Tax, %', '5');
    // 33 h at $280 and 12 h at $200, with 5% on top.
    expect(price()).toBe('$12,200');
    expect(screen.queryByRole('button', { name: 'Enter your school’s rates' })).toBeNull();

    cleanup();
    render(<App />);
    await screen.findByText('left to pay, at least');
    expect(price()).toBe('$12,200');
    fireEvent.click(screen.getByRole('button', { name: 'Change the rates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use the sample rates' }));
    expect(price()).toBe('$14,500');
    expect(screen.getByRole('button', { name: 'Enter your school’s rates' })).toBeTruthy();
  });

  it('says when the minimum is flown at the pace of the last 8 weeks', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 5, 12));
    try {
      // Flying since before the 8 weeks, then 1.2 h a week in them: 11.6 h dual, 33.4 h of the PPL's 45 h left.
      const weekly = ['09-17', '09-24', '10-01', '10-08', '10-15', '10-22', '10-29', '11-05'].map((d) => line(`2026-${d}`, { seDayDual: 1.2 }));
      saveGuestLogbook({ ...emptyLogbook(), entries: [line('2026-09-05', { seDayDual: 2 }), ...weekly] });
      render(<App />);
      const finish = (await screen.findByText(/^Minimum around/)).closest('p')!.textContent;
      // The hours keep their unit on the same line.
      expect(finish).toBe('Minimum around May 2027 at your pace, 1.2\u00a0h a week');
      expect(screen.getByText(/65\sh average: around September 2027/)).toBeTruthy();
      expect(screen.getByText(/you logged in the last 8 weeks/)).toBeTruthy();

      // Months later with no flying, there is no pace to go on.
      cleanup();
      vi.setSystemTime(new Date(2027, 1, 1, 12));
      render(<App />);
      expect(await screen.findByText('A finish date needs two flights logged in the last 8 weeks.')).toBeTruthy();
      expect(screen.queryByText(/At your pace/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('suggests the flight that counts toward the most, once there is a solo in the log', async () => {
    const flights = (n: number, hours: Parameters<typeof line>[1], extra = {}) => Array.from({ length: n }, () => line('2026-10-01', hours, extra));
    saveGuestLogbook({ ...emptyLogbook(), entries: flights(14, { seDayDual: 1.5 }) });
    render(<App />);
    expect(await screen.findByText(/Before your first solo, your school’s lessons set the order/)).toBeTruthy();

    cleanup();
    saveGuestLogbook({ ...emptyLogbook(), entries: [...flights(14, { seDayDual: 1.5 }), ...flights(4, { seDayPic: 1.5 }, { solo: true })] });
    render(<App />);
    const card = (await screen.findByRole('region', { name: 'Your next flight' })) as HTMLElement;
    expect(card.textContent).toContain('Dual cross-country, a third under the hood, 1.5 h, about $530');
    expect(card.textContent).toContain('It counts toward 3 requirements you still need');
    expect(card.textContent).toContain('3 h dual cross-country3.0 h → 1.5 h to go');
    expect(card.textContent).toContain('Also useful: Solo, local area · Dual, all under the hood.');
    expect(card.textContent).toContain('Your instructor decides what you fly next');

    // A goal the app can't price has nothing to compare.
    fireEvent.change(screen.getByLabelText('Working on'), { target: { value: 'multi' } });
    await screen.findByText(/so there is nothing to price/);
    expect(screen.queryByRole('region', { name: 'Your next flight' })).toBeNull();
  });

  it('says when a medical or an exam has run out, and takes the medical’s date', async () => {
    const blank = emptyLogbook().profile;
    saveGuestLogbook({
      ...emptyLogbook(),
      profile: { ...blank, medical: 'cat3', medicalUntil: '2020-01-01', milestones: { 'exam-ppaer': { date: '2020-01-01', score: 80 } } },
    });
    render(<App />);
    expect(await screen.findByText('Your medical ran out on January 1, 2020. Renew it for this to count.')).toBeTruthy();
    expect(screen.getByText(/Dated January 1, 2020, more than 24 months ago, so it doesn’t count any more/)).toBeTruthy();

    // The old "valid to" date is shown for what it is, and the exam date replaces it: a Category 3 at 40 or older lasts
    // 24 months, counted from the first of the next month (CAR 404.04).
    expect(screen.getByText(/Valid to January 1, 2020, as you entered it before/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your age that day'), { target: { value: 'over40' } });
    fireEvent.change(screen.getByLabelText('Date of the exam'), { target: { value: '2026-11-03' } });
    expect(await screen.findByText('Counts until November 30, 2028.')).toBeTruthy();
    expect(screen.queryByText(/Your medical ran out/)).toBeNull();
    expect(loadGuestLogbook().profile).toMatchObject({ medicalExam: '2026-11-03', medicalAge: 'over40', medicalUntil: '' });

    // A different category is a different certificate, so its date goes.
    fireEvent.change(screen.getByLabelText('Your medical'), { target: { value: 'cat1' } });
    expect(((await screen.findByLabelText('Date of the exam')) as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(/Counts until November 30, 2028/)).toBeNull();
  });

  it('says why a rating has no price', async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Working on'), { target: { value: 'multi' } });
    expect(await screen.findByText(/sets no minimum hours for this rating, so there is nothing to price/)).toBeTruthy();
    expect(screen.queryByText('left to pay, at least')).toBeNull();
  });
});

describe('opening the app', () => {
  it('recommends a profile on a first visit, at once and without waking the server', () => {
    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Create your free profile' })).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it('says how long a password must be in its box, where a phone’s first screen has no room for the hint', () => {
    render(<App />);
    const box = screen.getByLabelText('Password');
    expect(box.getAttribute('placeholder')).toBe('At least 8 characters');
    expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe('At least 8 characters.');
    fireEvent.click(screen.getByRole('tab', { name: 'Sign in' }));
    expect(screen.getByLabelText('Password').getAttribute('placeholder')).toBeNull();
  });

  it('wakes the server once the pilot starts on the form', () => {
    render(<App />);
    fireEvent.focusIn(screen.getByLabelText('Email'));
    fireEvent.focusIn(screen.getByLabelText('Password'));
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/health']);
  });

  it('goes on without a profile, and does not ask again', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue without a profile' }));
    expect(await screen.findByLabelText('Working on')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create profile' })).toBeTruthy();

    cleanup();
    render(<App />);
    expect(screen.getByLabelText('Working on')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Create your free profile' })).toBeNull();
  });

  it('opens the logbook in the new profile after signing up from the welcome', async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (url === '/api/auth/signup') return { ok: true, status: 200, json: async () => ({ user: { email: 'student@example.com' } }) } as Response;
      if (url === '/api/logbook') return { ok: true, status: 200, json: async () => emptyLogbook() } as Response;
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });
    render(<App />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'student@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create profile' }));
    expect(await screen.findByRole('button', { name: 'Saved to your profile' })).toBeTruthy();
  });

  it('switches the welcome to signing in', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Sign in' }));
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('goes straight to the logbook a guest already has on this device', () => {
    saveGuestLogbook({ ...emptyLogbook(), profile: { ...emptyLogbook().profile, medical: 'cat3' } });
    render(<App />);
    expect(screen.getByLabelText('Working on')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Create your free profile' })).toBeNull();
  });

  it('says why when the server is slow to answer', async () => {
    rememberSignedIn(true);
    vi.useFakeTimers();
    try {
      // A server that is still waking up: the first call does not come back.
      vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
      render(<App />);
      expect(screen.getByRole('status').textContent).toContain('Loading your logbook');
      expect(screen.queryByText(/takes up to a minute/)).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(4000));
      expect(screen.getByText(/takes up to a minute to wake up/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a forgotten password', () => {
  const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

  it('asks for a reset link from the sign-in form, without saying whether the profile exists', async () => {
    vi.mocked(fetch).mockImplementation(async (url) => (url === '/api/auth/forgot' ? answer(204, null) : answer(401, {})));
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Sign in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }));
    expect(screen.getByRole('heading', { name: 'Forgot your password?' })).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();

    type('Email', 'student@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If there’s a profile for student@example\.com, a link/)).toBeTruthy();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/auth/forgot',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'student@example.com', lang: 'en' }) }),
    );
  });

  it('opens the emailed link on a new password, and signs in with it', async () => {
    window.history.replaceState(null, '', '/#reset=tok-123');
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (url === '/api/auth/reset') return answer(200, { user: { email: 'student@example.com' } });
      if (url === '/api/logbook') return answer(200, emptyLogbook());
      return answer(200, { ok: true });
    });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Choose a new password' })).toBeTruthy();
    // The token is out of the address bar as soon as it has been read.
    await waitFor(() => expect(window.location.hash).toBe(''));

    type('New password', 'a new long password');
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByRole('button', { name: 'Saved to your profile' })).toBeTruthy();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/auth/reset',
      expect.objectContaining({ body: JSON.stringify({ token: 'tok-123', password: 'a new long password' }) }),
    );
  });

  it('says when the link has expired, and goes back to the app', async () => {
    window.history.replaceState(null, '', '/#reset=old');
    vi.mocked(fetch).mockImplementation(async (url) =>
      url === '/api/auth/reset'
        ? answer(400, { error: 'This link has expired or has already been used. Ask for a new one.' })
        : answer(401, {}),
    );
    render(<App />);
    type('New password', 'a new long password');
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText(/This link has expired/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Hours to Go' }));
    expect(screen.getByRole('heading', { name: 'Create your free profile' })).toBeTruthy();
  });
});

describe('an emailed link that confirms an address', () => {
  const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

  it('confirms it at once, without being signed in', async () => {
    window.history.replaceState(null, '', '/#confirm=tok-1');
    vi.mocked(fetch).mockImplementation(async (url) =>
      url === '/api/auth/confirm' ? answer(200, { email: 'student@example.com', changed: false }) : answer(401, {}),
    );
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Your email is confirmed' })).toBeTruthy();
    expect(screen.getByText(/is confirmed. If you ever forget your password/)).toBeTruthy();
    expect(window.location.hash).toBe('');
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/auth/confirm', expect.objectContaining({ body: JSON.stringify({ token: 'tok-1', lang: 'en' }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Hours to Go' }));
    expect(screen.getByRole('heading', { name: 'Create your free profile' })).toBeTruthy();
  });

  it('says when the profile has moved to a new address', async () => {
    window.history.replaceState(null, '', '/#confirm=tok-2');
    vi.mocked(fetch).mockImplementation(async (url) =>
      url === '/api/auth/confirm' ? answer(200, { email: 'new@example.com', changed: true }) : answer(401, {}),
    );
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Your email is changed' })).toBeTruthy();
    expect(screen.getByText('new@example.com')).toBeTruthy();
  });

  it('says when the link has expired', async () => {
    window.history.replaceState(null, '', '/#confirm=old');
    vi.mocked(fetch).mockImplementation(async (url) =>
      url === '/api/auth/confirm'
        ? answer(400, { error: 'This link has expired or has already been used. Send a new one from your profile.' })
        : answer(401, {}),
    );
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'This link didn’t work' })).toBeTruthy();
    expect(screen.getByText(/Send a new one from your profile/)).toBeTruthy();
  });
});

describe('reaching the developer', () => {
  const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
  beforeEach(() => rememberWelcomed());

  it('sends a guest’s message, with an address to reply to if they give one', async () => {
    vi.mocked(fetch).mockImplementation(async (url) => (url === '/api/feedback' ? answer(204, null) : answer(401, {})));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    type('Message', 'The night rating needs a currency check');
    type('Your email, if you’d like a reply', 'pilot@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Thanks, your message was sent. Any reply will go to pilot@example.com.')).toBeTruthy();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/feedback',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ message: 'The night rating needs a currency check', email: 'pilot@example.com' }) }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Send another message' }));
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('');
  });

  it('says why a message wasn’t sent, and keeps it', async () => {
    vi.mocked(fetch).mockImplementation(async (url) =>
      url === '/api/feedback' ? answer(502, { error: 'Your message couldn’t be sent. Try again in a few minutes.' }) : answer(401, {}),
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    type('Message', 'Hello');
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/couldn’t be sent/)).toBeTruthy();
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Hello');
  });

  it('links the privacy and terms page from the welcome, the sign-up form and Profile', async () => {
    localStorage.clear();
    render(<App />);
    const links = screen.getAllByRole('link', { name: /privacy and terms/i });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link.getAttribute('href')).toBe('/privacy/');

    fireEvent.click(screen.getByRole('button', { name: 'Continue without a profile' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    expect(screen.getAllByRole('link', { name: /privacy and terms/i }).map((a) => a.getAttribute('href'))).toEqual(['/privacy/', '/privacy/']);
  });
});

