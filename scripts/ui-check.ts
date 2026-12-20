/**
 * Opens the built app in a real browser and checks each screen the way a pilot meets it (D84): nothing wider than the
 * phone, and nothing an automated accessibility check (axe, WCAG 2.1 AA) finds. Unit tests run in jsdom, which has no
 * layout and no CSS, so neither shows up there; both have reached pilots before (D83).
 *
 * Every screen is tried at 320, 390 and 1280 px, in English and French, and in the dark theme on a phone, for two
 * made-up pilots, a new one, the setup's steps and the printout.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   npm run ui:check -- http://127.0.0.1:4173/
 *
 * CHROME_PATH picks the browser; otherwise the usual place for Chrome or Edge is used.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, type Browser, type Page } from 'playwright-core';
import { emptyLogbook, type Logbook } from '../src/model/store';
import { line, profile, totals } from '../test/web/fixtures';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const BROWSERS = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];

/** A student partway to the PPL. */
const student: Logbook = {
  ...emptyLogbook(),
  profile: profile({ medical: 'cat3', medicalExam: '2026-02-10' }),
  entries: [
    line('2026-08-04', { seDayDual: 1.2 }, { aircraft: 'C172', registration: 'C-GABC', from: 'CYKZ', to: 'CYKZ', dayLandings: 1, remarks: 'Effects of controls' }),
    line('2026-08-18', { seDayDual: 1.4 }, { aircraft: 'C172', registration: 'C-GABC', from: 'CYKZ', to: 'CYKZ', dayLandings: 6, remarks: 'Circuits' }),
    line('2026-09-02', { seDayDual: 1.1, hood: 0.4 }, { aircraft: 'C172', registration: 'C-FWXY', from: 'CYKZ', to: 'CYKZ', dayLandings: 5, remarks: 'Pre-solo check' }),
    line('2026-09-09', { seDayPic: 0.6 }, { aircraft: 'C172', registration: 'C-GABC', from: 'CYKZ', to: 'CYKZ', solo: true, dayLandings: 3, remarks: 'First solo' }),
    line('2026-10-07', { seDayDual: 2.3, xcDayDual: 2.3 }, { aircraft: 'C172', registration: 'C-GABC', from: 'CYKZ', to: 'CYOO', dayLandings: 2 }),
    line('2026-10-21', { seNightDual: 1.5 }, { aircraft: 'PA-28-161', registration: 'C-FWXY', from: 'CYKZ', to: 'CYKZ', nightLandings: 5 }),
    line('2026-11-04', { ftd: 1.5 }, { aircraft: 'Redbird' }),
  ],
};

/** A licensed pilot working on the CPL, with paper totals up to the PPL and since (D73). */
const licensed: Logbook = {
  ...emptyLogbook(),
  profile: profile({ held: { ppl: { date: '2025-06-10' } }, focus: 'cpl', medical: 'cat1', medicalExam: '2026-05-01' }),
  entries: [
    totals('2025-06-10', { seDayDual: 40, seDayPic: 15, xcDayDual: 6, xcDayPic: 6, hood: 5 }, { solo: 'all', afterPpl: 'none' }, { dayLandings: 110 }),
    totals('2026-11-30', { seDayDual: 14, seDayPic: 26, seNightDual: 6, seNightPic: 4, xcDayDual: 2, xcDayPic: 9, hood: 3 }, { solo: 'none', afterPpl: 'all' }, { dayLandings: 40, nightLandings: 12 }),
    line('2026-12-05', { seDayPic: 1.4 }, { aircraft: 'C172', registration: 'C-GABC', dayLandings: 2 }),
    line('2026-12-12', { seDayPic: 2.1, xcDayPic: 2.1 }, { aircraft: 'C172', registration: 'C-GABC', from: 'CYKZ', to: 'CYOO', dayLandings: 2, remarks: 'Cross-country with a passenger' }),
  ],
};

interface Setting {
  width: number;
  lang: 'en' | 'fr';
  dark: boolean;
}

const problems: string[] = [];

async function open(browser: Browser, s: Setting, book: Logbook | null, hash = ''): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: s.width, height: 800 },
    colorScheme: s.dark ? 'dark' : 'light',
    ...(s.width < 500 ? { isMobile: true, hasTouch: true } : {}),
  });
  // No server here: as in the unit tests, it says nobody is signed in.
  await context.route('**/api/**', (r) => r.fulfill({ status: 401, json: { error: 'Sign in to continue.' } }));
  await context.addInitScript(
    ([kept, lang]) => {
      if (sessionStorage.getItem('ui-check')) return;
      localStorage.clear();
      localStorage.setItem('hours-to-go/lang', lang);
      if (kept) {
        localStorage.setItem('hours-to-go/welcomed', '1');
        localStorage.setItem('hours-to-go/v1', kept);
      }
      sessionStorage.setItem('ui-check', '1');
    },
    [book ? JSON.stringify(book) : '', s.lang] as const,
  );
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
  await page.goto(url + hash);
  await page.locator('main, .welcome').first().waitFor();
  await page.waitForTimeout(300);
  return page;
}

async function check(page: Page, where: string): Promise<void> {
  const wide = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= w) return null;
    // The innermost things past the edge, leaving out what scrolls sideways on purpose.
    const past = [...document.querySelectorAll('body *')].filter((el) => {
      const right = el.getBoundingClientRect().right;
      if (right <= w + 0.5 || el.closest('.print-sheets, .choices, .table-scroll')) return false;
      return ![...el.children].some((c) => c.getBoundingClientRect().right > w + 0.5);
    });
    return `${document.documentElement.scrollWidth} px on a ${w} px screen: ${past
      .slice(0, 3)
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} “${(el.textContent ?? '').trim().slice(0, 30)}”`)
      .join(', ')}`;
  });
  if (wide) problems.push(`${where}: wider than the screen, ${wide}`);

  await page.addScriptTag({ content: AXE });
  const found = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: { id: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return r.violations.map((v) => `${v.id} (${v.help}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
  });
  for (const f of found) problems.push(`${where}: ${f}`);
}

/** A tap or a wait that can't be done is a problem too: something is covering it, or it never came. */
const STEP_MS = 10_000;

const tab = async (page: Page, n: number) => {
  await page.locator('nav.tabs button.tab').nth(n).click({ timeout: STEP_MS });
  await page.waitForTimeout(250);
};

/** One visit: a fresh browser for `book`, the steps in `walk`, and whatever stopped it on the way. */
async function visit(browser: Browser, s: Setting, book: Logbook | null, what: string, walk: (page: Page) => Promise<void>, hash = '') {
  const page = await open(browser, s, book, hash);
  try {
    await walk(page);
  } catch (e) {
    problems.push(`${what}: couldn't go on, ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`);
  } finally {
    await page.context().close();
  }
}

async function run(browser: Browser, s: Setting): Promise<void> {
  const tag = `${s.width} px, ${s.lang}${s.dark ? ', dark' : ''}`;

  await visit(browser, s, null, `welcome (${tag})`, (page) => check(page, `welcome (${tag})`));

  for (const [who, book] of [
    ['student', student],
    ['licensed pilot', licensed],
  ] as const) {
    await visit(browser, s, book, `${who} (${tag})`, async (page) => {
      await check(page, `Progress, ${who} (${tag})`);
      await tab(page, 1);
      await check(page, `Logbook, ${who} (${tag})`);
      await page.locator('button.log-row').first().click({ timeout: STEP_MS });
      await page.locator('dialog[open] .sheet').waitFor({ timeout: STEP_MS });
      await check(page, `a flight opened, ${who} (${tag})`);
      await page.keyboard.press('Escape');
      await tab(page, 2);
      await check(page, `Profile, ${who} (${tag})`);
      await page.locator('.fab:visible, .topbar-log:visible').first().click({ timeout: STEP_MS });
      await page.locator('dialog[open] .sheet').waitFor({ timeout: STEP_MS });
      await check(page, `a new flight, ${who} (${tag})`);
    });
  }

  // A new pilot's setup, step by step.
  await visit(browser, s, emptyLogbook(), `the setup (${tag})`, async (page) => {
    await page.locator('.first-step .btn.primary').click({ timeout: STEP_MS });
    for (let step = 1; ; step++) {
      await page.locator('.setup h1').waitFor({ timeout: STEP_MS });
      await check(page, `the setup, step ${step} (${tag})`);
      // The last step's main button leaves the setup.
      if ((await page.locator('.setup-steps li:last-child [aria-current="step"]').count()) > 0) break;
      await page.locator('.setup-nav .btn.primary').click({ timeout: STEP_MS });
      await page.waitForTimeout(200);
    }
  });

  await visit(browser, s, student, `the printout (${tag})`, (page) => check(page, `the printout (${tag})`), '#print');
}

const executablePath = BROWSERS.find((p): p is string => p !== undefined && existsSync(p));
if (!executablePath) {
  console.error('No Chrome or Edge found: set CHROME_PATH.');
  process.exit(2);
}
const browser = await chromium.launch({ executablePath });
const settings: Setting[] = [];
for (const lang of ['en', 'fr'] as const) {
  for (const width of [320, 390, 1280]) settings.push({ width, lang, dark: false });
  settings.push({ width: 390, lang, dark: true });
}
try {
  for (const s of settings) await run(browser, s);
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(`${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${[...new Set(problems)].map((p) => `- ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`Every screen fits and passes the accessibility check, in ${settings.length} settings.`);
