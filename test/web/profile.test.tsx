import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { emptyLogbook, rememberWelcomed, saveGuestLogbook } from '../../src/model/store';
import { REOPEN_KEY } from '../../src/ui/Language';
import { line, profile } from './fixtures';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Sign in to continue.' }) })));
  rememberWelcomed();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pilot = () =>
  saveGuestLogbook({
    ...emptyLogbook(),
    profile: profile({ held: { ppl: { date: '2025-06-10' } }, focus: 'cpl' }),
    entries: [line('2026-11-30', { seDayDual: 50, seDayPic: 55 }, { forward: true })],
  });

describe('Profile', () => {
  it('opens at the licences from Progress, not at the sign-up form above them', async () => {
    pilot();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change this in Profile.' }));
    const heading = screen.getByRole('heading', { name: 'Licences and ratings you hold' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('opens at the licences only for that one link', async () => {
    pilot();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change this in Profile.' }));
    const heading = screen.getByRole('heading', { name: 'Licences and ratings you hold' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    // Out through the setup, which goes back to Progress without a tab.
    fireEvent.click(screen.getByRole('button', { name: 'Or go through it all step by step.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    await screen.findByLabelText('Working on');
    fireEvent.click(screen.getAllByRole('button', { name: 'Create profile' })[0]!);
    await new Promise((r) => setTimeout(r, 50));
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { name: 'Licences and ratings you hold' }));
  });

  it('opens at the top from the tab', async () => {
    pilot();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    await new Promise((r) => setTimeout(r, 50));
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { name: 'Licences and ratings you hold' }));
  });

  it('gives the medical a heading of its own', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    const section = screen.getByRole('heading', { name: 'Licences and ratings you hold' }).closest('section') as HTMLElement;
    expect(within(section).getByRole('heading', { name: 'Medical certificate' })).toBeTruthy();
    expect(within(section).getByLabelText('Category')).toBeTruthy();
  });

  it('keeps the settings in one place: the language and the school’s rates', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    const settings = screen.getByRole('heading', { name: 'Settings' }).closest('section') as HTMLElement;
    expect(within(settings).getByText('English')).toBeTruthy();
    expect(within(settings).getByRole('button', { name: 'Français' })).toBeTruthy();
    expect(within(settings).getByText('Sample rates')).toBeTruthy();
    fireEvent.click(within(settings).getByRole('button', { name: 'Enter your school’s rates' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('comes back to Profile after the reload a new language takes', async () => {
    sessionStorage.setItem(REOPEN_KEY, 'profile');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(sessionStorage.getItem(REOPEN_KEY)).toBeNull();
    cleanup();
    render(<App />);
    expect(await screen.findByLabelText('Working on')).toBeTruthy();
  });

  it('prints from Your data too', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Profile/ }));
    const data = screen.getByRole('heading', { name: 'Your data' }).closest('section') as HTMLElement;
    expect(within(data).getByRole('link', { name: 'Print or save as PDF' }).getAttribute('href')).toBe('#print');
  });
});
