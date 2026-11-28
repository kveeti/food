# Food

A food diary with a Rust backend and React frontend. Track meals, water,
nutrient goals, and weight.

## Running locally

```sh
nix develop
pnpm --dir frontend install --frozen-lockfile
make dev
```

`make dev` starts the frontend, backend, dev idp and PostgreSQL. Postgres is set
up on first use at ./.dev/postgres. It keeps running until `make dbstop`

The frontend uses port 11000, the backend 11001, and dev idp 11002 by default.
To go custom, set them manually:

```sh
make dev PORT=11100 BACKEND_PORT=11101 IDP_PORT=11102
```

To use an existing database instead, set DATABASE_URL:

```sh
make dev DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5555/postgres
```

`make db` opens `psql` using `DATABASE_URL`.

- `make check` runs formatting checks, tests, and lints
- `make fmt` formats the code
- `make build` builds the backend and frontend
- `make preview` runs the built app with the dev idp
- `make e2e` runs browser tests
- `make e2e ARGS=food.test.ts` runs one file
- `make e2e-preview` runs browser tests against the built frontend. Tests in
  `prerender.test.ts` only run here

## Food catalogs

The app uses Fineli and Open Food Facts. Dev starts without a food catalog.
Import one below if needed. Fineli is very fast to import, OFF is bigger and
takes longer.

Start `make dbstart`, then run imports from the repo root with
`export DATABASE_URL="postgres://postgres@localhost/postgres?host=$(pwd)/.dev/postgres"`.

### Fineli

Download and unpack a Fineli open-data release. The importer expects the CSV
files in the unpacked directory, including `food.csv` and `component.csv`.

```sh
cargo run --manifest-path backend/Cargo.toml \
  --features import-tools --bin import-foods -- \
  fineli "path/to/fineli"
```

### Open Food Facts

Download the full Open Food Facts JSONL gzip export, then filter it to Finland:

```sh
scripts/extract-off-finland.sh \
  "path/to/openfoodfacts-products.jsonl.gz" \
  "path/to/openfoodfacts-finland.jsonl.gz"
```

Use the export's `Last-Modified` HTTP date as the snapshot end time.

```sh
cargo run --manifest-path backend/Cargo.toml \
  --features import-tools --bin import-foods -- \
  off-full --snapshot-end 'LAST-MODIFIED DATE' \
  "path/to/openfoodfacts-finland.jsonl.gz"
```

Download OFF deltas manually, filter each to Finland with the script above,
then import them in order:

```sh
cargo run --manifest-path backend/Cargo.toml \
  --features import-tools --bin import-foods -- \
  off-delta --start START --end END \
  "path/to/openfoodfacts-finland-delta.jsonl.gz"
```

Use the delta's Unix start and end times. The importer checks for gaps and
overlap.

## Configuration

Required:

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public app origin |
| `DATABASE_URL` | PostgreSQL connection URL |
| `OIDC_ISSUER` | OIDC provider URL |
| `OIDC_CLIENT_ID` | OIDC client ID |
| `OIDC_CLIENT_SECRET` | OIDC client secret |
| `SESSION_ENCRYPTION_KEY` | Base64 of 32 random bytes, from `openssl rand -base64 32` |

Optional:

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Listen address |
| `PORT` | `3000` | Listen port |
| `OIDC_AUDIENCE` | unset | Expected token audience |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | OpenTelemetry collector |
| `OTEL_EXPORTER_OTLP_HEADERS` | unset | Collector headers, e.g. `authorization=Basic ...` |
| `OTEL_SERVICE_NAME` | `food` | Telemetry service name |
