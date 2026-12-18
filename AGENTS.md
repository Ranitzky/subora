# Working on Subora

## Run locally

Run commands from the repository root. You need Go 1.26 or later and a C compiler for the SQLite driver. CI uses Node.js 24 for Playwright.

```sh
go run ./cmd/subora
```

Open http://127.0.0.1:7676. The app stores local data in `./data` and shows the setup wizard when the database is new. `GET /healthz` checks database availability. Use `go build ./cmd/subora` to build a standalone binary.

Use a temporary data directory for a fresh setup. Choose an available loopback port if the default port is busy.

```sh
SUBORA_DATA="$(mktemp -d)" SUBORA_ADDR=127.0.0.1:7677 go run ./cmd/subora
```

## Test and verify

| Task | Command |
| --- | --- |
| Run Go tests | `go test ./...` |
| Run one Go test | `go test ./internal/billing -run '^TestCalendar$'` |
| Run Go checks as in CI | `go vet ./...` and `go test -race ./...` |
| Install Playwright dependencies and browsers | `npm ci` followed by `npx playwright install chromium webkit` |
| Run all browser tests | `npm run test:e2e` |
| Run one spec in Chromium | `npm run test:e2e -- tests/e2e/auth.spec.js --project=chromium` |
| Benchmark page rendering | `go test ./internal/app -run '^$' -bench BenchmarkPages -benchtime=100x` |
| Check Compose configuration | `docker compose config --quiet` |
| Smoke-test the container | `docker build -t subora:test .` followed by `sh tests/container.sh subora:test` |

Playwright builds the Go binary and starts its own loopback server with a fresh SQLite database for each test. The full suite runs in Chromium and WebKit and includes viewport checks from 320 to 1920 pixels. See the [CI workflow](.github/workflows/ci.yml) for Linux browser dependencies and release checks.

## Find the code

| Area | Path |
| --- | --- |
| Server entry point and local defaults | `cmd/subora/main.go` |
| HTTP handlers, persistence and background jobs | `internal/app/` |
| Billing calculations and dates | `internal/billing/` |
| Templates, CSS, JavaScript and translations | `web/` |
| SQLite migrations | `migrations/` |
| Browser specs and shared fixtures | `tests/e2e/` |

## Project conventions

- Before pushing, run the Go and Playwright suites above.
- Use umlauts in German UI text and replies. Reply in German for `/review`.
- Write code comments and documentation in English unless requested otherwise. Update [README.md](README.md) for relevant feature changes.
