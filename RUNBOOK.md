# Runbook

Local start, stop, and test procedures for `factcheck-ai`.

All commands assume the repository root and Docker Compose v2 (`docker compose`, never `docker-compose`).

## Prerequisites

1. Docker Desktop is running.
2. `.env` exists in the repository root. If it does not:

   ```powershell
   Copy-Item .env.example .env
   ```

3. `.env` contains `OPENROUTER_API_KEY` and at least one search key (`TAVILY_API_KEY`, `SERPER_API_KEY`, or `EXA_API_KEY`). Without these, checks fail with `LLM_FAILED` or `SEARCH_UNAVAILABLE`.

`DATABASE_URL` in `.env` uses the Compose hostname `db`. Compose also sets it explicitly for the `app`, `app-dev`, and `tools` services.

## Start the built app

This is the reviewer path: it builds the `runner` stage of the `Dockerfile`, starts Postgres, applies migrations, and serves the app.

```powershell
docker compose up --build
```

- URL: http://localhost:3000
- First build takes a few minutes.
- The app runs migrations on start, then starts Next.js.
- Run detached instead:

  ```powershell
  docker compose up --build -d
  ```

Check that it is healthy:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

Expected response:

```json
{"status":"ok","db":"ok"}
```

Follow logs:

```powershell
docker compose logs -f app
```

## Stop the built app

Stop and remove the containers, keeping the database volume:

```powershell
docker compose down
```

Stop containers without removing them:

```powershell
docker compose stop
```

Stop and delete all local data, including the Postgres volume:

```powershell
docker compose down -v
```

`down -v` destroys stored checks. Use it only when you want a clean database.

## Start the dev server with hot reload

`docker compose --profile dev up` starts both `app` and `app-dev`, and both bind port 3000. Start the dev service explicitly instead:

```powershell
docker compose --profile dev up --build db app-dev
```

Edit files on the host; the container reloads them. Stop with `Ctrl+C`, then:

```powershell
docker compose down
```

## Start only the database for host development

```powershell
docker compose up -d db
pnpm dev
```

The host app connects to `postgres://postgres:postgres@localhost:5432/factcheck`. Stop the host server with `Ctrl+C`, then stop the database:

```powershell
docker compose down
```

## Run tests

All checks run inside the `tools` container and need no API keys:

```powershell
docker compose run --rm tools pnpm lint
docker compose run --rm tools pnpm typecheck
docker compose run --rm tools pnpm test
docker compose run --rm tools pnpm check:emoji
docker compose run --rm tools uv run pytest
```

Run the Playwright smoke test on the host, because browsers are not installed in the image:

```powershell
docker compose up -d db
pnpm exec playwright install chromium
pnpm test:e2e
```

## Replay mode

```powershell
$env:REPLAY_MODE = "replay"
docker compose up --build
```

Replay mode requires `fixtures/replay/index.json` and recorded responses. The repository does not contain them yet, so replay mode currently reports that no curated recordings are available and rejects claims. Do not use replay mode until fixtures are added.

Remove the environment variable afterwards:

```powershell
Remove-Item Env:REPLAY_MODE
```

## Troubleshooting

- Port 3000 already in use: stop the other process or the other Compose service (`docker compose ps`).
- Port 5432 already in use: stop the local Postgres instance or change the `db` port mapping in `docker-compose.yml`.
- Dependency changes: rebuild with `docker compose build --no-cache app` and restart.
- Database connection errors: confirm `docker compose ps` shows `db` as healthy, then run `docker compose logs db`.
- Stale application state: `docker compose down -v` then `docker compose up --build`.
