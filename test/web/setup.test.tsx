import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { emptyLogbook, loadGuestLogbook, rememberWelcomed, saveGuestLogbook } from '../../src/model/store';
import { line, profile } from './fixtures';

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async () => reply(401, { error: 'Sign in to continue.' })));
  rememberWelcomed();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const heading = () => screen.getByRole('heading', { level: 1 });
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Set up step by step' }));

describe('the setup from a paper logbook', () => {
  it('asks one thing at a time, and every step can be passed over', async () => {
    render(<App />);
    await open();
    expect(heading().textContent).toBe('Which licences and ratings do you hold?');
    expect(screen.getByText('Setting up · step 1 of 6')).toBeTruthy();
    expect(document.title).toBe('Set up · Hours to Go');
    // No + over it: the setup is a page of its own.
    expect(screen.queryByRole('button', { name: 'Log a flight' })).toBeNull();

    const asked: string[] = [];
    for (let i = 0; i < 5; i++) {
      next();
      asked.push(heading().textContent ?? '');
      // A screen reader starts each step at its question.
      expect(document.activeElement).toBe(heading());
    }
    expect(asked).toEqual([
      'What are you working on now?',
      'Your medical certificate',
      'Your hours so far',
      'What have you already done for the PPL?',
      'You’re set up',
    ]);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(heading().textContent).toBe('What have you already done for the PPL?');
    expect(screen.getByRole('button', { name: 'Done before' }).getAttribute('aria-current')).toBe('step');
  });

  it('asks about recent flying only of a pilot with a licence', async () => {
    render(<App />);
    await open();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private Pilot Licence — Aeroplane' }));
    expect(screen.getByText('Setting up · step 1 of 7')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recent flying' }));
    expect(heading().textContent).toBe('Your recent flying');
    expect(screen.getByText(/your last takeoffs and landings from the paper logbook go here too/)).toBeTruthy();
  });

  it('moves the goal off a licence as soon as it’s ticked, however the setup is left', async () => {
    render(<App />);
    await open();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private Pilot Licence — Aeroplane' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    expect(((await screen.findByLabelText('Working on')) as HTMLSelectElement).value).toBe('night');
  });

  it('keeps the pilot in the setup after the totals are saved, and lists them', async () => {
    render(<App />);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Hours' }));
    fireEvent.click(screen.getByRole('button', { name: /Copy my paper totals/ }));
    fireEvent.change(screen.getByLabelText('Single-engine day Dual'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(heading().textContent).toBe('Your hours so far');
    const lines = screen.getByRole('list', { name: 'Your paper totals' });
    expect(lines.textContent).toContain('40.0 h');
    expect(screen.getByRole('button', { name: /Add a line for another aircraft type/ })).toBeTruthy();
    expect(loadGuestLogbook().entries).toHaveLength(1);
  });

  it('can be left for later, and the first card doesn’t ask again', async () => {
    render(<App />);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    await screen.findByLabelText('Working on');
    expect(screen.queryByRole('button', { name: 'Set up step by step' })).toBeNull();
    cleanup();
    render(<App />);
    await screen.findByLabelText('Working on');
    expect(screen.queryByRole('button', { name: 'Set up step by step' })).toBeNull();
  });

  it('is left with the browser’s Back, like a page', async () => {
    render(<App />);
    await open();
    expect(heading().textContent).toBe('Which licences and ratings do you hold?');
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByText(/^Setting up/)).toBeNull());
    expect(screen.getByLabelText('Working on')).toBeTruthy();
  });

  it('is left with a tab', async () => {
    render(<App />);
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Logbook/ }));
    expect(screen.queryByText(/^Setting up/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Logbook/ }).getAttribute('aria-current')).toBe('page');
  });

  it('opens from an empty logbook and from Profile', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Set up from your paper logbook' }));
    expect(heading().textContent).toBe('Which licences and ratings do you hold?');
    fireEvent.click(screen.getByRole('button', { name: /^Profile/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Or go through it all step by step.' }));
    expect(heading().textContent).toBe('Which licences and ratings do you hold?');
  });

  it('ends on where the pilot is, and can go straight on to log a flight', async () => {
    saveGuestLogbook({
      ...emptyLogbook(),
      profile: profile({ held: { ppl: { date: '2025-06-10' } }, focus: 'cpl' }),
      entries: [line('2026-11-30', { seDayDual: 50, seDayPic: 55 }, { forward: true })],
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Or go through it all step by step.' }));
    fireEvent.click(screen.getByRole('button', { name: 'All set' }));
    const summary = heading().closest('section') as HTMLElement;
    expect(within(summary).getByText('Commercial Pilot Licence — Aeroplane')).toBeTruthy();
    expect(within(summary).getByText(/requirements met/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Log a flight' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByText(/^Setting up/)).toBeNull();
  });
});
