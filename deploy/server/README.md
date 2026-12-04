# The API on the owner's server

The API and its database, in Docker, on the small server (Hetzner CAX11 in Nuremberg, ARM64, 2 vCPU,
4 GB) that also runs Departure Brief's API. Why it moved, the steps and the way back are in
[`docs/server-move.md`](../../docs/server-move.md).

| | What | Where |
| --- | --- | --- |
| API | this repository's `Dockerfile`, built on the server; 512 MB and one core at most | `/opt/hours-to-go/src/deploy/server/compose.yml` |
| Postgres 18 | volume `hours-to-go_pgdata`, no port outside Docker; 512 MB at most | same compose file |
| Caddy | HTTPS for every site on the server; set up by departure-brief's `deploy/server` | `/opt/caddy`, with this site in `conf/sites/hours-to-go.caddy` |
| `hours-to-go-check` | every 5 minutes: does it answer over HTTPS, is the certificate good, is there a recent copy? Pushes to the phone | `/etc/cron.d/hours-to-go` |
| `hours-to-go-backup` | 03:41 nightly: copy, restore-test, push to the private `hours-to-go-backups` | `/etc/cron.d/hours-to-go` |

Secrets are made on the server, readable by root only, never in git: `/etc/hours-to-go/db.env` and
`api.env` (the database password, made by `install.sh`) and `mail.env` (from `hours-to-go-secrets`).

```sh
hours-to-go-update              # pull main and rebuild; merging to main doesn't deploy here by itself
hours-to-go-secrets             # the Resend and reminders keys; asks, and shows nothing typed
hours-to-go-restore FILE        # put a copy in place of the live database, keeping the old one beside it
hours-to-go-live                # once, after the DNS record points here: HTTPS, the check, the copies

cd /opt/hours-to-go/src/deploy/server
docker compose ps
docker compose logs -f --tail 50 api
tail /var/log/hours-to-go-check.log /var/log/hours-to-go-backup.log
```

## Setting it up on a server

Departure Brief's `deploy/server` comes first: it installs Docker, Caddy, the firewall, the `edge`
network and `server-notify`. Then, as root:

```sh
git clone https://github.com/nberkyilmaz/hours-to-go.git /opt/hours-to-go/src
bash /opt/hours-to-go/src/deploy/server/install.sh && hours-to-go-update
hours-to-go-secrets

# The backup key: add the .pub as a deploy key with write access to hours-to-go-backups.
ssh-keygen -t ed25519 -N '' -C 'hours-to-go server backups' -f /root/.ssh/hours-to-go-backups
printf 'Host github-hours-to-go-backups\n  HostName github.com\n  User git\n  IdentityFile /root/.ssh/hours-to-go-backups\n  IdentitiesOnly yes\n' >> /root/.ssh/config
```

The database starts empty. Bring the pilots' data across with `hours-to-go-restore`, change the DNS
record, then run `hours-to-go-live`.
