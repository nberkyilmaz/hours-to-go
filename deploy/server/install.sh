#!/usr/bin/env bash
# Puts the files in deploy/server where the server uses them. Run as root from the checkout at
# /opt/hours-to-go/src; hours-to-go-update runs it after every pull, and it is safe to run again.
# It makes the database password the first time, and never changes it after that.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
etc=/etc/hours-to-go

install -m 755 "$here"/bin/* /usr/local/sbin/
install -m 644 "$here/cron.d/hours-to-go" /etc/cron.d/hours-to-go
install -m 644 "$here/logrotate.d/hours-to-go" /etc/logrotate.d/hours-to-go
install -d -m 700 "$etc" /var/lib/hours-to-go /var/backups/hours-to-go

if [ ! -s "$etc/db.env" ]; then
  pw=$(openssl rand -hex 24)
  (umask 077
   printf 'POSTGRES_PASSWORD=%s\n' "$pw" >"$etc/db.env"
   printf 'DATABASE_URL=postgres://hourstogo:%s@db:5432/hourstogo\n' "$pw" >"$etc/api.env")
fi
[ -e "$etc/mail.env" ] || (umask 077 && : >"$etc/mail.env")

# Caddy only answers for the name once the site is live here. Before that it would ask Let's Encrypt
# for a certificate it can't have yet, and use up the few failures allowed an hour.
if [ -e /var/lib/hours-to-go/live ]; then
  install -m 644 "$here/caddy/hours-to-go.caddy" /opt/caddy/conf/sites/hours-to-go.caddy
  docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
fi
