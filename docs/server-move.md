# Moving the API off Render: the decision and the plan

**Done on 2026-12-03**, about as planned below. The last copy of Neon was taken after the Render service
was suspended, and the same 2 profiles and 1 logbook line came back on the server. `/api/health` went from
17 seconds when asleep to under one. The nightly copies now come from the server, and the first one was
restored on GitHub. The Render service stays suspended and Neon untouched as the way back; both are to be
deleted by 2027-01-03, the date the privacy page gives.

One thing changed for deploys: merging to `main` still publishes the page, but not the API. For that, run
`hours-to-go-update` on the server.

Written 2026-11-25. The API runs on Render's free plan and sleeps after 15 minutes without a
request; that night it took 27 seconds to answer `/api/health` from asleep. The owner now has a
small server (Hetzner CAX11, ARM64, 2 vCPU, 4 GB, in Nuremberg) that already runs Departure
Brief's API around the clock, set up in departure-brief's
[`deploy/server`](https://github.com/nberkyilmaz/departure-brief/tree/master/deploy/server).
Should this API move there too?

## Decision: yes, but not yet

Move the API **and** its database to the server, as one planned step, once the three things
under "First" are done. Not before, and not in a hurry: nothing is broken today except the wait.

**Why move.** The wait goes away for every pilot, at no cost: the server is already paid for,
and Departure Brief's API and database use about 200 MB of its 3.8 GB. The in-memory limits stop
being wiped every time the service sleeps. Render Starter would also end the wait, for $7 a month.

**Why not yet.**

1. **The nightly backups aren't running.** The workflow that should copy Neon every night is
   still an open pull request in `hours-to-go-backups`, and that repository has no
   `DATABASE_URL` secret, so its only run failed. The privacy page already promises those copies.
   This matters with or without a move, and comes first.
2. **The privacy page says every service is in the United States**, with the database and the
   server in Ohio. The server is in Germany. The page, in English and French, has to say so before
   any pilot's data goes there. The open pull request #43 also edits that page, so it's best done
   after #43 is merged.
3. **No copy can be made without the owner.** The Neon connection string lives only in Neon's
   and Render's dashboards, and the DNS change is made at Cloudflare. Without a fresh, tested copy
   there is no move.

**What the server changes for pilots.**

- *Speed*: no wake-up. Each request goes further (about 100 ms from Toronto to Nuremberg against
  30 ms to Ohio), but the database sits on the same machine, so a request's queries don't cross
  the ocean. That's far less than a 30-second wake.
- *Where the data is*: Germany instead of the United States. The privacy page says so.
- *Who looks after it*: one machine instead of two managed services. Security updates install
  themselves, only ports 22, 80 and 443 are open, and every container has memory and CPU limits.
  It also runs other jobs of the owner's, each in its own container or user. If the machine dies,
  the restore is from the nightly copy, so up to a day's changes could be lost. Today Neon's free
  plan can only roll back a short recent window (deploy.md), and the nightly copies aren't running.

**Turned down.**

- *The API on the server, the database left on Neon*: every query would cross the Atlantic, about
  100 ms each, and most requests make several.
- *Doing nothing*: possible, since guest mode and the early wake-up on Profile (deploy.md) hide
  most of the wait. But a signed-in pilot opening the app still waits, every time.
- *Render Starter at $7 a month*: the simplest fix if the owner would rather keep all the data in
  the United States. Nothing else would change.

## First

1. **Backups on.** In `hours-to-go-backups`: add the `DATABASE_URL` secret (deploy.md step 8),
   merge its pull request #1, run **Backup**, and see it go green with the profile and logbook
   counts in its summary.
2. **Privacy page**, after #43: name Hetzner (Germany) for the server and database, drop Render
   and Neon, and say the nightly copies are made on the server and kept in the private GitHub
   repository as before. English and French.
3. **This repository's side**, done on 2026-11-25:
   - `TRUST_PROXY`, so behind Caddy the limits count the address Caddy saw. Without it, a client
     could write its own `CF-Connecting-IP` and slip past every per-network limit.
   - The server closes cleanly on SIGTERM, so `docker stop` and deploys don't cut requests off.
   - The image builds and runs on the server's ARM processor, which was checked there.

## The move

Every step until the DNS change can be undone without anyone noticing. Times are a quiet
morning.

1. **Set up beside Departure Brief, with no pilot data.** A compose project `hours-to-go` on the
   server, copied from departure-brief's `deploy/server`: Postgres **18** (Neon's version; a dump
   from 18 won't restore into anything older), the API built from `main`, limits of 512 MB each,
   and a Caddy site file for `hours-to-go-api.nberkyilmaz.com`. The settings go in a root-only
   file, copied from Render's Environment page: `DATABASE_URL` (the local database, password made
   on the server), `NODE_ENV=production`, `TRUST_PROXY=172.30.0.2` (Caddy),
   `ALLOWED_ORIGINS=https://nberkyilmaz.com`, `APP_URL`, `MAIL_FROM`, `FEEDBACK_TO`,
   `RESEND_API_KEY` and `REMINDERS_KEY`.
2. **Rehearse with last night's copy.** Restore the newest backup into the server's database,
   start the API and, still with no DNS, ask it through Caddy with
   `curl --resolve hours-to-go-api.nberkyilmaz.com:443:5.75.174.24 -k`. Check `/api/health`,
   sign in with the owner's profile, and compare profile and logbook counts with the backup's
   summary. Then empty the database again.
3. **Switch** (about ten minutes):
   1. Render → hours-to-go-api → **Suspend**. From here requests fail, and the app keeps each
      pilot's changes on their device until the server answers again (D41).
   2. Copy Neon with `pg_dump` exactly as the backup workflow does, and restore it on the server.
      Count profiles and logbook lines on both sides; they must match.
   3. Cloudflare: replace the `hours-to-go-api` CNAME with `A hours-to-go-api 5.75.174.24`,
      **DNS only**. Caddy has the certificate within a minute or two.
   4. Check as a pilot: health, sign in on a phone, the logbook is there, log a test flight and
      delete it, send a password-reset email to yourself.
   The session cookie belongs to `hours-to-go-api.nberkyilmaz.com` and the sessions are in the
   database, so pilots stay signed in.
4. **Nightly copies from the server**, the way Departure Brief's work: dump, restore into a scratch
   database, count, push to `hours-to-go-backups`. Its workflow changes from "copy Neon" to
   "restore the newest copy and check it", and the server's alerts cover the new API.

## The way back

Neon is never written to during the move, so going back means changing the DNS record back to the
CNAME and resuming the Render service. Anything pilots saved on the server in the meantime would
then have to be copied back to Neon (`pg_dump` from the server, restore into a Neon branch, check,
point Render at it). Decide in the first day. Keep the Render service suspended and the Neon
project for 30 days of good copies from the server, then delete both.
