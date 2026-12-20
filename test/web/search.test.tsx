import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { byMonth, matches, shortDate } from '../../src/model/search';
import { emptyLogbook, isSnoozed, rememberWelcomed, saveGuestLogbook } from '../../src/model/store';
import { line, profile } from './fixtures';

const flight = line('2026-11-08', { seDayDual: 1.3, xcDayDual: 1.3 }, { aircraft: 'C172', registration: 'C-GABC', from: 'CYKF', to: 'CYSN', remarks: 'Crosswind landings' });
const solo = line('2026-10-02', { seNightPic: 1 }, { aircraft: 'PA-28', solo: true });
const ftd = line('2026-10-01', { ftd: 1.5 }, { aircraft: 'Redbird' });

describe('finding a flight', () => {
  it('needs every word typed, in any case or order', () => {
    expect(matches(flight, 'c-gabc', 'all')).toBe(true);
    expect(matches(flight, 'cysn cykf', 'all')).toBe(true);
    expect(matches(flight, 'crosswind', 'all')).toBe(true);
    expect(matches(flight, '2026-11', 'all')).toBe(true);
    expect(matches(flight, 'cysn pa-28', 'all')).toBe(false);
    expect(matches(flight, '   ', 'all')).toBe(true);
  });

  it('narrows to a kind of time', () => {
    expect(matches(flight, '', 'dual')).toBe(true);
    expect(matches(flight, '', 'xc')).toBe(true);
    expect(matches(flight, '', 'solo')).toBe(false);
    expect(matches(solo, '', 'solo')).toBe(true);
    expect(matches(solo, '', 'night')).toBe(true);
    expect(matches(ftd, '', 'ftd')).toBe(true);
    expect(matches(ftd, '', 'dual')).toBe(false);
  });
});

describe('the logbook by month', () => {
  it('groups in the order given, with each month’s flight time', () => {
    const months = byMonth([flight, solo, ftd]);
    expect(months.map((m) => [m.label, m.entries.length, m.minutes])).toEqual([
      ['November 2026', 1, 78],
      ['October 2026', 2, 60],
    ]);
    expect(shortDate('2026-11-08')).toBe('Nov 8');
  });

  it('keeps paper totals out of the month they happen to be dated', () => {
    const paper = line('2026-11-08', { seDayDual: 20 }, { forward: true });
    const months = byMonth([paper, flight, solo]);
    expect(months.map((m) => m.label)).toEqual(['November 2026', 'October 2026', 'Brought forward']);
    expect(months[0]!.minutes).toBe(78);
    expect(months[2]!.minutes).toBe(1200);
  });
});

describe('the Logbook screen', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Sign in to continue.' }) })));
    rememberWelcomed();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = async (entries: ReturnType<typeof line>[]) => {
    saveGuestLogbook({ ...emptyLogbook(), entries });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    return screen.getByRole('list', { name: 'Logbook entries' });
  };
  const rows = (list: HTMLElement) => list.querySelectorAll('.log-entry').length;
  const many = () => [flight, solo, ftd, ...Array.from({ length: 5 }, () => line('2026-09-01', { seDayDual: 1 }, { aircraft: 'C172' }))];

  it('shows months and plain words, and a tap opens the flight', async () => {
    const list = await open([flight]);
    expect(within(list).getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    const row = within(list).getByRole('button', { name: /^Edit Nov 8 C172 C-GABC/ });
    expect(row.textContent).toContain('Nov 8');
    expect(row.textContent).toContain('CYKF → CYSN');
    fireEvent.click(row);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('gives remarks a column on a wide screen, only when a flight has some', async () => {
    let list = await open([flight, solo]);
    expect(list.querySelectorAll('.c-remarks')).toHaveLength(2);
    expect(within(list).getByRole('button', { name: /^Edit Nov 8/ }).querySelector('.c-remarks')?.textContent).toBe('Crosswind landings');
    expect(document.querySelector('.log-head')?.textContent).toContain('Remarks');
    cleanup();
    list = await open([solo]);
    expect(list.querySelector('.c-remarks')).toBeNull();
    expect(document.querySelector('.log-head')?.textContent).not.toContain('Remarks');
  });

  it('says landings in words', async () => {
    const list = await open([{ ...flight, dayLandings: 4 }]);
    expect(list.textContent).toContain('4 landings');
  });

  it('offers search once there is something to search', async () => {
    await open([flight]);
    expect(screen.queryByLabelText('Search your logbook')).toBeNull();
    cleanup();
    const list = await open(many());
    expect(rows(list)).toBe(8);
    fireEvent.change(screen.getByLabelText('Search your logbook'), { target: { value: 'cysn' } });
    expect(rows(list)).toBe(1);
    expect(screen.getByRole('status').textContent).toBe('1 of 8 entries');
    fireEvent.change(screen.getByLabelText('Search your logbook'), { target: { value: 'nowhere' } });
    expect(screen.getByText('Nothing matches that.')).toBeTruthy();
  });

  it('filters by kind of time', async () => {
    const list = await open(many());
    fireEvent.click(within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name: 'Solo' }));
    expect(rows(list)).toBe(1);
    expect(list.textContent).toContain('PA-28');
  });

  it('marks the remark that a search found, for a phone that otherwise hides it', async () => {
    const list = await open([...many(), line('2026-09-02', { seDayDual: 1 }, { remarks: 'Pre-solo check' })]);
    fireEvent.change(screen.getByLabelText('Search your logbook'), { target: { value: 'solo' } });
    expect(list.querySelector('.c-remarks.is-found')?.textContent).toBe('Pre-solo check');
    fireEvent.change(screen.getByLabelText('Search your logbook'), { target: { value: 'pa-28' } });
    expect(list.querySelector('.c-remarks.is-found')).toBeNull();
  });

  const tiles = (selector: string) => [...document.querySelectorAll(`${selector} dt`)].map((dt) => dt.textContent);

  it('puts solo time on top for a student, and PIC once there’s a licence', async () => {
    await open([flight, solo]);
    expect(tiles('.tiles-main')).toEqual(['Grand total', 'Dual', 'Solo']);
    expect(tiles('.tiles-more')).toContain('PIC');
    cleanup();
    saveGuestLogbook({ ...emptyLogbook(), entries: [flight, solo], profile: profile({ held: { ppl: { date: '2025-06-10' } } }) });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    expect(tiles('.tiles-main')).toEqual(['Grand total', 'PIC', 'Dual']);
    expect(tiles('.tiles-more')).toContain('Solo');
    expect(tiles('.tiles-more')).toContain('Instrument (actual + hood)');
  });

  it('starts someone just starting at their first flight, not at a paper logbook', async () => {
    saveGuestLogbook(emptyLogbook());
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'I’m just starting' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    const empty = screen.getByRole('heading', { name: 'No flights logged yet' }).closest('section')!;
    expect(within(empty).getByRole('button', { name: 'Log a flight' }).className).toContain('primary');
    expect(screen.queryByRole('button', { name: 'Add paper logbook totals' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hours on paper already? Set up from your paper logbook' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Which licences and ratings do you hold?' })).toBeTruthy();
  });

  it('doesn’t take leaving the setup for just starting', async () => {
    saveGuestLogbook(emptyLogbook());
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up step by step' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish later' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Logbook/ }));
    const empty = screen.getByRole('heading', { name: 'No flights logged yet' }).closest('section')!;
    expect(within(empty).getByRole('button', { name: 'Set up from your paper logbook' }).className).toContain('primary');
    expect(isSnoozed('first-step')).toBe(true);
  });
});
