import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { emptyLogbook, loadGuestLogbook, rememberWelcomed, saveGuestLogbook } from '../../src/model/store';
import { blankBreakdown } from '../../src/model/entry';
import { line } from './fixtures';

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const user = { email: 'student@example.com', confirmed: true, pendingEmail: null, reminders: false };

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async () => reply(401, { error: 'Sign in to continue.' })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('an empty logbook', () => {
  beforeEach(() => rememberWelcomed());

  it('asks once where the pilot is, and a beginner can say so', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'I’m just starting' }));
    expect(screen.queryByRole('button', { name: 'Set up step by step' })).toBeNull();
    cleanup();
    render(<App />);
    await screen.findByLabelText('Working on');
    expect(screen.queryByRole('button', { name: 'Set up step by step' })).toBeNull();
  });

  it('takes the licences held, and moves on to the first one not held', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up step by step' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private Pilot Licence — Aeroplane' }));
    expect(loadGuestLogbook().profile.held.ppl).toEqual({ date: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(loadGuestLogbook().profile.focus).toBe('night');
    expect((screen.getByRole('radio', { name: 'Night Rating — Aeroplane' }) as HTMLInputElement).checked).toBe(true);
    // What's held isn't offered as something to work on.
    expect(screen.queryByRole('radio', { name: 'Private Pilot Licence — Aeroplane' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    expect(((await screen.findByLabelText('Working on')) as HTMLSelectElement).value).toBe('night');
  });

  it('asks what the pilot is working on, since the next in line often isn’t it', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up step by step' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private Pilot Licence — Aeroplane' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Commercial Pilot Licence — Aeroplane' }));
    expect(loadGuestLogbook().profile.focus).toBe('cpl');
    fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    expect(((await screen.findByLabelText('Working on')) as HTMLSelectElement).value).toBe('cpl');
  });
});

describe('getting set up', () => {
  beforeEach(() => rememberWelcomed());

  it('tells a beginner how to log the first lesson', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'I’m just starting' }));
    expect(await screen.findByText('After your first lesson, tap + to log it.')).toBeTruthy();
  });

  it('asks a licensed pilot when they got the PPL, then for the totals', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up step by step' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private Pilot Licence — Aeroplane' }));
    expect(screen.getByText('Your PPL’s date matters: CPL training only counts from that day.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Issued'), { target: { value: '2024-05-01' } });
    expect(loadGuestLogbook().profile.held.ppl).toEqual({ date: '2024-05-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Hours' }));
    fireEvent.click(screen.getByRole('button', { name: /Copy my paper totals/ }));
    expect(within(screen.getByRole('dialog')).getByText(/total to date/)).toBeTruthy();
  });

  it('doesn’t raise alarms about currency before a flight is logged', async () => {
    saveGuestLogbook({ ...emptyLogbook(), profile: { ...emptyLogbook().profile, held: { ppl: { date: '2024-05-01' } }, focus: 'night' } });
    render(<App />);
    const card = (await screen.findByText('Current to fly')).closest('details') as HTMLDetailsElement;
    expect(card.open).toBe(false);
  });

  it('asks for the PPL date where a CPL needs it', async () => {
    saveGuestLogbook({ ...emptyLogbook(), profile: { ...emptyLogbook().profile, held: { ppl: { date: '' } }, focus: 'cpl' } });
    render(<App />);
    // A date box holds a whole date from the first figure of the year: the box stays while it's being typed in.
    const box = await screen.findByLabelText('When did you get your PPL?');
    fireEvent.change(box, { target: { value: '0002-05-01' } });
    expect(screen.getByLabelText('When did you get your PPL?')).toBe(box);
    fireEvent.change(box, { target: { value: '2024-05-01' } });
    await waitFor(() => expect(loadGuestLogbook().profile.held.ppl).toEqual({ date: '2024-05-01' }));
    cleanup();
    render(<App />);
    await screen.findByLabelText('Working on');
    expect(screen.queryByLabelText('When did you get your PPL?')).toBeNull();
  });

  describe('after paper totals', () => {
    const paper = () => saveGuestLogbook({ ...emptyLogbook(), entries: [line('2026-10-01', { seDayDual: 18 }, { forward: true })] });
    const card = () => screen.findByRole('heading', { name: 'A few things your hours can’t show' });

    it('asks what the hours can’t show, once, in one place', async () => {
      paper();
      render(<App />);
      const section = (await card()).closest('section') as HTMLElement;
      expect(within(section).getByLabelText('40 h private pilot ground school')).toBeTruthy();
      expect(screen.getAllByLabelText('40 h private pilot ground school')).toHaveLength(1);
    });

    it('keeps a row where it is while it’s being answered, then forgets it next time', async () => {
      paper();
      render(<App />);
      const section = (await card()).closest('section') as HTMLElement;
      fireEvent.click(within(section).getByLabelText('40 h private pilot ground school'));
      expect(within(section).getByLabelText('40 h private pilot ground school')).toBeTruthy();
      cleanup();
      render(<App />);
      const again = (await card()).closest('section') as HTMLElement;
      expect(within(again).queryByLabelText('40 h private pilot ground school')).toBeNull();
    });

    it('can be put off', async () => {
      paper();
      render(<App />);
      const section = (await card()).closest('section') as HTMLElement;
      fireEvent.click(within(section).getByRole('button', { name: 'Later' }));
      expect(screen.queryByRole('heading', { name: 'A few things your hours can’t show' })).toBeNull();
      cleanup();
      render(<App />);
      await screen.findByLabelText('Working on');
      expect(screen.queryByRole('heading', { name: 'A few things your hours can’t show' })).toBeNull();
    });

    it('starts what’s ticked with no date, since it was done before today', async () => {
      paper();
      render(<App />);
      const section = (await card()).closest('section') as HTMLElement;
      fireEvent.click(within(section).getByLabelText('40 h private pilot ground school'));
      await waitFor(() => expect(loadGuestLogbook().profile.milestones['ground-ppl']).toEqual({ date: '' }));
      expect(within(section).getByText('When was it? The date decides how long it counts.')).toBeTruthy();
    });

    describe('with a PPL ticked after the totals went in', () => {
      const cplStudent = (date = '2024-05-01') =>
        saveGuestLogbook({
          ...emptyLogbook(),
          entries: [line('2026-10-01', { seDayDual: 60, seDayPic: 90 }, { forward: true, breakdown: { ...blankBreakdown(), solo: 'all' } })],
          profile: { ...emptyLogbook().profile, held: { ppl: { date } }, focus: 'cpl' },
        });

      it('asks how much of them came after the PPL, and takes All or None there', async () => {
        cplStudent();
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        expect(within(section).getByText(/how much of it did you fly after your PPL was issued, May 1, 2024\?/)).toBeTruthy();
        fireEvent.click(within(section).getByRole('button', { name: 'All of it' }));
        await waitFor(() => expect(loadGuestLogbook().entries[0]!.breakdown).toMatchObject({ afterPpl: 'all', solo: 'all' }));
        expect(screen.queryByText(/how much of it did you fly after your PPL/)).toBeNull();
      });

      it('opens the totals at the question for Some', async () => {
        cplStudent();
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        fireEvent.click(within(section).getByRole('button', { name: 'Some of it…' }));
        const form = await screen.findByRole('dialog', { name: 'Totals from your paper logbook' });
        const question = within(form).getByRole('group', { name: /How much of these totals did you fly after your PPL/ });
        expect((within(question).getByRole('radio', { name: 'Some: it goes past my PPL' }) as HTMLInputElement).checked).toBe(true);
        expect(within(form).getByLabelText('At your PPL: Single-engine day Dual')).toBe(document.activeElement);
      });

      it('splits them in two at the PPL from the totals on that page (D73)', async () => {
        cplStudent();
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        fireEvent.click(within(section).getByRole('button', { name: 'Some of it…' }));
        const form = await screen.findByRole('dialog', { name: 'Totals from your paper logbook' });
        fireEvent.change(within(form).getByLabelText('Date of the last flight in those totals'), { target: { value: '2024-04-28' } });
        fireEvent.change(within(form).getByLabelText('At your PPL: Single-engine day Dual'), { target: { value: '0.8' } });
        fireEvent.change(within(form).getByLabelText('At your PPL: Single-engine day PIC'), { target: { value: '0.5' } });
        expect(within(form).getByText('Up to your PPL: 1.3 h. Since: 148.7 h, which the CPL counts.')).toBeTruthy();
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(loadGuestLogbook().entries).toHaveLength(2));
        const [first, second] = [...loadGuestLogbook().entries].sort((a, b) => (a.date < b.date ? -1 : 1));
        expect(first).toMatchObject({ date: '2024-04-28', seDayDual: 48, seDayPic: 30, forward: true });
        expect(first!.breakdown).toMatchObject({ solo: 'all', afterPpl: null });
        expect(second).toMatchObject({ date: '2026-10-01', seDayDual: 60 * 60 - 48, seDayPic: 90 * 60 - 30 });
        expect(second!.breakdown).toMatchObject({ solo: 'all', afterPpl: 'all' });
        expect(await screen.findByText('Split in two: 1.3 h up to your PPL, 148.7 h since.')).toBeTruthy();
        expect(screen.queryByText(/how much of it did you fly after your PPL/)).toBeNull();
      });

      it('won’t take totals at the PPL bigger than the totals now', async () => {
        cplStudent();
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        fireEvent.click(within(section).getByRole('button', { name: 'Some of it…' }));
        const form = await screen.findByRole('dialog', { name: 'Totals from your paper logbook' });
        fireEvent.change(within(form).getByLabelText('At your PPL: Single-engine day Dual'), { target: { value: '70' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
        expect(await within(form).findByText('More than in your totals now.')).toBeTruthy();
        expect(loadGuestLogbook().entries).toHaveLength(1);
      });

      it('says what’s wrong with the solo night landings since the PPL, at their question', async () => {
        saveGuestLogbook({
          ...emptyLogbook(),
          entries: [
            line('2026-10-01', { seDayDual: 60, seDayPic: 90, seNightDual: 5, seNightPic: 5 }, { forward: true, nightLandings: 20, soloNightLandings: 10, breakdown: { ...blankBreakdown(), solo: 'all' } }),
          ],
          profile: { ...emptyLogbook().profile, held: { ppl: { date: '2024-05-01' } }, focus: 'cpl' },
        });
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        fireEvent.click(within(section).getByRole('button', { name: 'Some of it…' }));
        const form = await screen.findByRole('dialog', { name: 'Totals from your paper logbook' });
        fireEvent.change(within(form).getByLabelText('At your PPL: Single-engine day Dual'), { target: { value: '40' } });
        fireEvent.change(within(form).getByLabelText('At your PPL: Takeoffs & landings Night'), { target: { value: '15' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
        expect(await within(form).findByText(/Since your PPL: Can’t be more than the night takeoffs & landings/)).toBeTruthy();
        expect(within(form).getByLabelText(/How many of the 5 night takeoffs & landings were solo/).getAttribute('aria-invalid')).toBe('true');
        expect(loadGuestLogbook().entries).toHaveLength(1);
      });

      it('keeps the PPL’s date typed in the totals form until the totals are saved', async () => {
        cplStudent('');
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        fireEvent.click(within(section).getByRole('button', { name: 'Some of it…' }));
        const form = await screen.findByRole('dialog', { name: 'Totals from your paper logbook' });
        const issued = within(form).getByLabelText('When did you get your PPL?');
        fireEvent.change(issued, { target: { value: '0002-05-01' } });
        expect(loadGuestLogbook().profile.held.ppl).toEqual({ date: '' });
        expect(within(form).getByLabelText('When did you get your PPL?')).toBe(issued);
        fireEvent.change(issued, { target: { value: '2026-12-01' } });
        fireEvent.change(within(form).getByLabelText('At your PPL: Single-engine day Dual'), { target: { value: '40' } });
        fireEvent.change(within(form).getByLabelText('Date of the last flight in those totals'), { target: { value: '2024-04-28' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
        expect(await within(form).findByText(/That’s after the date of these totals/)).toBeTruthy();
        fireEvent.change(issued, { target: { value: '2024-05-01' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(loadGuestLogbook().entries).toHaveLength(2));
        expect(loadGuestLogbook().profile.held.ppl).toEqual({ date: '2024-05-01' });
      });

      it('asks for the PPL’s date there too, when it has none', async () => {
        cplStudent('');
        render(<App />);
        const section = (await card()).closest('section') as HTMLElement;
        expect(within(section).getByLabelText('When did you get your PPL?')).toBeTruthy();
        expect(screen.getAllByLabelText('When did you get your PPL?')).toHaveLength(1);
      });
    });

    it('isn’t asked of a student logging flight by flight', async () => {
      saveGuestLogbook({ ...emptyLogbook(), entries: [line('2026-10-01', { seDayDual: 1 })] });
      render(<App />);
      await screen.findByLabelText('Working on');
      expect(screen.queryByRole('heading', { name: 'A few things your hours can’t show' })).toBeNull();
    });
  });
});

describe('trust', () => {
  beforeEach(() => rememberWelcomed());

  it('says how current the rules are, by the rules', async () => {
    render(<App />);
    expect(await screen.findByText(/current to NSA 2025-008, checked nightly/)).toBeTruthy();
  });

  it('marks this app’s own readings of the standard', async () => {
    saveGuestLogbook({ ...emptyLogbook(), profile: { ...emptyLogbook().profile, focus: 'cpl' } });
    render(<App />);
    expect((await screen.findAllByText('Our reading. Ask your school.')).length).toBeGreaterThan(0);
  });

  it('asks for the mark, so a tick alone isn’t taken for a pass', async () => {
    saveGuestLogbook({ ...emptyLogbook(), profile: { ...emptyLogbook().profile, milestones: { 'exam-ppaer': { date: '2026-10-01' } } } });
    render(<App />);
    expect(await screen.findByText('Enter your overall mark so the app can check it.')).toBeTruthy();
  });

  it('explains the paper columns', async () => {
    saveGuestLogbook({ ...emptyLogbook(), entries: [line('2026-10-01', { seDayDual: 1 })] });
    render(<App />);
    fireEvent.click((await screen.findAllByRole('button', { name: /Log a flight/ }))[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Paper columns' }));
    const glossary = screen.getByText('What the columns mean').closest('details') as HTMLElement;
    expect(within(glossary).getByText(/Pilot-in-command/)).toBeTruthy();
  });
});

describe('the sign-up form', () => {
  const email = (value: string) => fireEvent.change(screen.getByLabelText('Email'), { target: { value } });
  const password = (value: string) => fireEvent.change(screen.getByLabelText('Password'), { target: { value } });
  const submit = () => fireEvent.click(document.querySelector('form.auth button[type=submit]') as HTMLElement);

  it('says what’s wrong in its own words', async () => {
    render(<App />);
    await screen.findByLabelText('Email');
    email('not-an-email');
    submit();
    expect(await screen.findByText('Enter your email address, like you@example.com.')).toBeTruthy();
    email('student@example.com');
    password('short');
    submit();
    expect(await screen.findByText('Use at least 8 characters for your password.')).toBeTruthy();
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith('/api/auth/signup', expect.anything());
  });

  it('can show the password', async () => {
    render(<App />);
    const box = (await screen.findByLabelText('Password')) as HTMLInputElement;
    expect(box.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(box.type).toBe('text');
  });

  it('says how many entries moved into the new profile', async () => {
    rememberWelcomed();
    saveGuestLogbook({ ...emptyLogbook(), entries: [line('2026-10-01', { seDayDual: 1 }), line('2026-10-02', { seDayDual: 1 })] });
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/signup') return reply(200, { user });
      if (url === '/api/logbook/merge') return reply(200, JSON.parse(String(init?.body)));
      return reply(401, { error: 'Sign in to continue.' });
    }) as never);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: user.email } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse' } });
    submit();
    expect(await screen.findByText('All 2 entries from this device are in your new profile.')).toBeTruthy();
  });
});

describe('deleting a profile', () => {
  it('says it’s done', async () => {
    localStorage.setItem('hours-to-go/signed-in', '1');
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (url === '/api/me') return reply(200, { user });
      if (url === '/api/logbook') return reply(200, emptyLogbook());
      if (url === '/api/account' && init?.method === 'DELETE') return reply(204, null);
      return reply(200, {});
    }) as never);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }));
    expect(screen.getByRole('button', { name: 'Export a copy of your logbook first' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse' } });
    fireEvent.submit(document.querySelector('form.danger-zone') as HTMLElement);
    await waitFor(() => expect(screen.getByText('Your profile is deleted, along with every entry in it.')).toBeTruthy());
  });
});
