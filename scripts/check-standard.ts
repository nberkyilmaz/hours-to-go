/**
 * npm run standard:check: compares Transport Canada's Standard 421 with the copy kept here, and
 * says what changed. `--report <file>` writes the alert there when something did. A page it can't
 * read is a failure, so a broken watcher doesn't look like a quiet standard.
 *
 * The exception is Transport Canada's own bot check (D72): with `--blocked <file>`, the nightly
 * run writes how to check by hand there and passes. `--file <saved page>` reads a copy saved
 * from a browser instead of asking the site.
 *
 * npm run standard:update: takes the page as the new copy, once a change has been dealt with.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STANDARD_421_URL } from '../src/rules/goals';
import { blockedNote, citations, citedOnly, compare, isBotCheck, missing, readStandard, report, type Standard } from './standard';

const SNAPSHOT = fileURLToPath(new URL('standard-421.json', import.meta.url));
const SOURCE = `Transport Canada, Standard 421 of the Canadian Aviation Regulations, ${STANDARD_421_URL}. The sections this app cites, kept only to notice when they change.`;
const TRIES = 3;

/** The page, or null when the site answers with its bot check instead. */
async function page(): Promise<string | null> {
  let last: unknown;
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 20_000));
    try {
      const res = await fetch(STANDARD_421_URL, { headers: { 'user-agent': 'hours-to-go-standard-watch (+https://github.com/nberkyilmaz/hours-to-go)' } });
      if (res.ok) return await res.text();
      // Asking again doesn't get past it.
      if (isBotCheck(res.status, res.headers)) return null;
      last = new Error(`The page answered ${res.status}.`);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const saved = option('--file');
const html = saved !== undefined ? readFileSync(saved, 'utf8') : await page();
if (html === null) {
  const blocked = option('--blocked');
  if (blocked === undefined) {
    throw new Error(`Transport Canada's site answered with its "Security Check" instead of the page. Open ${STANDARD_421_URL} in a browser, save it (Ctrl+S, "Webpage, HTML only"), and run: npm run standard:check -- --file <the saved file>`);
  }
  const kept = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Standard;
  writeFileSync(blocked, blockedNote(STANDARD_421_URL, kept.dateModified));
  console.log(`Transport Canada's site answered with its "Security Check", so nothing was compared. How to check by hand is in ${blocked}.`);
  process.exit(0);
}

const cited = citations();
const now = citedOnly(readStandard(html), cited);
if (Object.keys(now.sections).length === 0) throw new Error('No sections found on the page: its layout has changed, and scripts/standard.ts needs updating.');

const gone = missing(now, cited);
if (args.includes('--update')) {
  writeFileSync(SNAPSHOT, `${JSON.stringify({ source: SOURCE, ...now }, null, 1)}\n`);
  console.log(`Kept ${Object.keys(now.sections).length} sections, page dated ${now.dateModified ?? 'unknown'}.`);
  if (gone.length > 0) console.log(`These citations aren't on the page:\n${gone.join('\n')}`);
} else {
  const before = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Standard;
  const changes = compare(before, now);
  if (changes.length === 0) {
    console.log(`No change in the ${Object.keys(now.sections).length} sections the app cites (page dated ${now.dateModified ?? 'unknown'}).`);
  } else {
    const text = report(changes, before, now, cited, STANDARD_421_URL);
    console.log(text);
    const to = option('--report');
    if (to !== undefined) writeFileSync(to, text);
  }
}
