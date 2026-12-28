# Subora

Subora is a self-hosted subscription tracker for one person or a shared household. Track streaming, apps, software and similar services in one workspace. The Go server renders HTML and embeds CSS, JavaScript, icons, translations and database migrations. SQLite and the background scheduler run in the same process.

## Quick start

Build locally from this checkout.

```sh
docker build -t subora:local .
docker run -d --name subora -p 127.0.0.1:7676:7676 \
  -v subora-data:/data -e PUID=99 -e PGID=100 subora:local
```

Open [Subora](http://127.0.0.1:7676). Complete setup on a trusted network before making the service reachable by anyone else. **The first visitor can finish setup.** Choose a theme and select English or German. Subora preselects the highest-priority supported language from the browser's preferences and falls back to English. On the next screen, set a password or select **Continue without password** below the form. Subora starts with EUR as its reporting currency and detects the browser's time zone. You can change both in Settings → General. There is no setup code. With login disabled, anyone with access has full read and write privileges, including exports, settings and restores.

The [Compose file](compose.yaml) uses the published image `ghcr.io/ranitzky/subora:latest`. Run `docker compose up -d` to publish port 7676 on the host. For upgrades use `docker compose pull && docker compose up -d`. GitHub Actions tests pushes and pull requests and builds Linux AMD64 and ARM64 images with version and `latest` tags for `v*` release tags.

The Go version starts with a new database. There is no migration from the old PostgreSQL schema. Keep a separate copy of any old installation. CSV import accepts mapped subscription records.

## Unraid and Docker

In Unraid Compose Manager, add a stack under **Docker → Compose**, paste the [Compose file](compose.yaml), and use `/mnt/user/appdata/subora:/data` for the volume on a fresh install. This keeps the database in appdata when the stack configuration lives on the Unraid boot drive. For an existing installation, keep its existing data mount when applying a Compose update. Select **Compose Up**, then open **WebUI** from the container menu or visit `http://<unraid-ip>:7676`. The Compose labels supply the WebUI link and icon. A stack installed manually appears under **Docker**. The **Apps** tab lists packages from the Community Applications catalog.

The [Unraid template](templates/subora.xml) is also included for manual installation. Map container port 7676 and keep the data path persistent across updates. Avoid sharing the database between instances.

| Setting | Default in Docker | Purpose |
| --- | --- | --- |
| `PUID` / `PGID` | `99` / `100` | File owner and group for the application |
| `TZ` | `Europe/Berlin` in Compose | Container time zone. App dates follow the time zone in Settings → General |
| `SUBORA_ADDR` | `:7676` | Listener. Update the health check if changing the internal port |
| `SUBORA_DATA` | `/data` | Keep the image default and mount a dedicated volume here |
| `SUBORA_BACKUPS` | `/data/backups` | Optional separately mounted backup directory writable by the app user |
| `TRUSTED_PROXIES` | empty | Comma-separated CIDRs of reverse proxies |
| `SUBORA_LOCAL_TARGETS` | empty | Explicit private notification endpoints as comma-separated host:port pairs |

The entrypoint prepares the dedicated data directory, database, icons and default backup paths, then drops privileges. A container started with an explicit non-root user skips ownership changes. Preconfigure writable mounts in this case. `GET /healthz` reports database availability.

Direct HTTP access is supported on a trusted LAN. Use HTTPS for remote access. If using a reverse proxy, preserve the original Host header, including any non-default port. Have the reverse proxy overwrite X-Forwarded-Proto and X-Forwarded-For and trust only the actual proxy addresses. Keep an unprotected instance behind a trusted access boundary. Passwords are hashed with Argon2id. Sessions expire after 12 hours or 30 days when remembered. Use Security to enable or disable login, change the password or revoke sessions. Disabling login requires the current password.

To reset the password locally, pipe one line from a secure prompt into the container. This revokes all sessions. The following example uses Bash.

```bash
read -rs -p 'New password (12+ characters) ' password
printf '%s\n' "$password" | docker exec -i subora /app/entrypoint.sh reset-password
unset password
```

## Tracking subscriptions

- Add a name, amount, currency, interval and start date up to five years in the past. Subora calculates the next payment date and shows the past 12 months of payments and prices in the subscription dialog. Scheduled price changes are also visible. Optionally set a next payment override under More details if a billing date shifted. Add a plan, category, payment method label, management link, note or PNG/JPEG icon up to 1 MB and 1024 × 1024 pixels. Never enter payment credentials.
- Configure daily, weekly, monthly or yearly multiples. A monthly charge anchored on January 31 falls on the last day of February and March 31. Four weeks and one month are distinct.
- Monthly and yearly averages normalize the interval using 12 months, 52 weeks or 365 days per year. Calendar and monthly totals use scheduled dates. The remaining amount includes today. History, calendar lookback and statistics focus on the last 12 months without bank reconciliation.
- Enable Trial period for free or discounted introductory offers. Start date marks the beginning of the trial; enter a duration to prefill the first regular payment date, or set that date directly. When adding a subscription, the first regular payment can be in the past as long as it falls after the start date. Leave the trial price blank or 0 for a free trial or enter a reduced trial price (per interval or one-time). The regular billing interval begins on the selected date unless you record a cancellation. A price change can take effect in the past or future by entering the amount and its effective date. Delete incorrect changes under Price history. The initial price must remain in place.
- Pause, reactivate or archive an entry. Record temporary free or discounted periods during a subscription's lifetime (such as skipping a month without cancelling or accepting a retention offer at the end of a regular billing period), optionally shifting the next regular billing date to the end of the period. Cancel with the provider yourself and record the last day of access (prefilled from the end of the current prepaid or trial period). Further payments stop and the subscription moves into the ended filter after that day.
- Search, filter and sort subscriptions, browse the calendar as a list or grid (up to 12 months back), and inspect 12 months of costs. Install the web app from a compatible browser over HTTPS or localhost. A connection to Subora is required.
- Appearance preferences take effect immediately. The dashboard starts empty. No analytics, tracking scripts or external fonts are loaded.

## Optional integrations

All integrations are opt-in. Scheduled jobs run in-process once a minute. Keep the instance running for timely notifications. Configure separate lead times for payments and trials as comma-separated days (e.g. `7,3,1`), `0` for the due date or `off`. Per-subscription overrides take priority. Notifications that became due while offline are caught up while the payment is still upcoming. Successful deliveries are tracked by channel, subscription, due date and lead time.

- Configure an ntfy topic URL and optional bearer token, a JSON webhook (fields `title` and `message`), or Pushover user and application keys. Save before testing. Outbound requests use HTTPS and reject redirects. To reach a private ntfy instance, allow its exact hostname and port, for example `SUBORA_LOCAL_TARGETS=ntfy.home:8080`, and use that explicit port in the URL.
- Enable the read-only iCal feed under Notifications. Treat the URL as a secret. Rotate or disable it to revoke access. Amounts are optional.
- Optional daily ECB rates use units per euro and are fetched only if subscriptions have foreign currencies. Manual overrides take priority. Missing conversions are excluded from totals and flagged. Previously fetched rates remain available offline.
- About Subora can check GitHub for a new release. Install updates through Docker or Unraid.

## Portability and recovery

Data & backups provides a CSV template, export, mapping preview, duplicate detection and import. Use UTF-8 comma- or semicolon-separated files up to 1 MB and 5,000 rows. Use ISO dates (YYYY-MM-DD) and amounts with at most two decimal places. Import adds valid rows and skips duplicate service/plan pairs. CSV represents current subscription details. Use backups for price history and icons.

Daily archives are retained for seven days by default. Change retention or configure automatic encryption under Data & backups. Backups also run before schema upgrades. Download a manual archive with an optional separate password. Encryption uses Argon2id and AES-GCM. Unencrypted archives omit integration credentials, webhook URLs and calendar keys. **Protect the data volume**. It contains `subora.db`, `icons/` and, if automatic encryption is configured, the owner-only `.backup-key` file. This contains the salt and derived key for unattended backups. Anyone with that file can decrypt the corresponding archives. The password itself is never persisted. Store a copy of the password securely elsewhere. Keep a recovery copy off the host.

Restoring replaces subscription data, settings and icons, preserves this installation's login policy and password, and invalidates browser sessions. Without an encrypted backup, reconfigure external secrets and calendar subscriptions. Test restores on a separate local instance.

## Development

See [Working on Subora](AGENTS.md) for local setup, development and test commands, and a map of the codebase.

Translations live in `web/locales/<language-tag>.json` with a native `name` and a `messages` map. Subora loads embedded locale files automatically at startup, and `go test ./...` verifies key parity across all languages.

The benchmark renders all four screens through the HTTP handler using 1,000 subscriptions with a local SQLite database. It reports p95 processing time without network latency. Target budgets are under 50 ms for typical pages, 40 MB idle memory, 50 MB per image, one second to start and 30 KB JavaScript / 25 KB CSS compressed.

Selected embedded brand symbols come from [Simple Icons](web/static/icons/LICENSE.md). Interface symbols are from [Lucide](web/static/LICENSE-lucide.txt). Trademarks belong to their respective owners.
