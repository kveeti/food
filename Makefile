include dev-idp.env

PORT ?= 8500
BACKEND_PORT ?= 8501
IDP_PORT ?= 8502
ADDRESS ?= 127.0.0.1
LISTEN_HOST = 127.0.0.1
PGDATA := $(CURDIR)/.dev/postgres
export DATABASE_URL ?= postgres://postgres@localhost/postgres?host=$(PGDATA)

export APP_URL = http://$(ADDRESS):$(PORT)
export OIDC_ISSUER = http://$(ADDRESS):$(IDP_PORT)
export OIDC_CLIENT_ID = $(DEV_OIDC_CLIENT_ID)
export OIDC_CLIENT_SECRET = $(DEV_OIDC_CLIENT_SECRET)
export OIDC_AUDIENCE =
export SESSION_ENCRYPTION_KEY = $(DEV_SESSION_ENCRYPTION_KEY)
export DEV_BACKEND_URL = http://127.0.0.1:$(BACKEND_PORT)

.PHONY: dev https frontend backend dev-idp dbstart dbstop db preview preview-frontend preview-backend preview-idp build build-frontend build-backend check e2e e2e-preview fmt
MAKEFLAGS += -j

dev: frontend backend dev-idp

https: LISTEN_HOST = 0.0.0.0
https: export APP_URL = https://$(ADDRESS):$(PORT)
https: frontend backend dev-idp

frontend:
	@cd frontend && pnpm run dev --host $(LISTEN_HOST) --port $(PORT)

backend: dbstart
	@cd backend && HOST=127.0.0.1 PORT=$(BACKEND_PORT) cargo watch -x 'run --bin food-backend'

dev-idp:
	@cd backend && HOST=$(LISTEN_HOST) PORT=$(IDP_PORT) cargo watch -x 'run --bin dev_idp'

dbstart:
	@mkdir -p "$(PGDATA)"
	@test -f "$(PGDATA)/PG_VERSION" || initdb -D "$(PGDATA)" -U postgres --auth=trust --no-locale --encoding=UTF8
	@pg_ctl -D "$(PGDATA)" status >/dev/null 2>&1 || \
		pg_ctl -D "$(PGDATA)" -l "$(PGDATA)/postgres.log" -o "-h '' -k '$(PGDATA)'" -w start

dbstop:
	@pg_ctl -D "$(PGDATA)" stop

db:
	@psql "$(DATABASE_URL)"

preview: preview-frontend preview-backend preview-idp

preview-frontend: build
	@cd frontend && pnpm run preview --host 127.0.0.1 --port $(PORT)

preview-backend: build dbstart
	@HOST=127.0.0.1 PORT=$(BACKEND_PORT) cargo run --release --manifest-path backend/Cargo.toml --bin food-backend

preview-idp: build
	@HOST=127.0.0.1 PORT=$(IDP_PORT) cargo run --release --manifest-path backend/Cargo.toml --bin dev_idp

build: build-frontend build-backend

build-frontend:
	@cd frontend && pnpm run build

build-backend:
	@cargo build --release --manifest-path backend/Cargo.toml --bins

check: dbstart
	@cargo fmt --manifest-path backend/Cargo.toml --check
	@cargo test --manifest-path backend/Cargo.toml --bins --features import-tools
	@cargo clippy --manifest-path backend/Cargo.toml --bins --features import-tools -- -D warnings
	@cd frontend && pnpm run fmt:check && pnpm run lint && pnpm run typecheck

e2e:
	@scripts/e2e.sh $(ARGS)

e2e-preview:
	@E2E_PREVIEW=1 scripts/e2e.sh $(ARGS)

fmt:
	@cargo fmt --manifest-path backend/Cargo.toml
	@cd frontend && pnpm run fmt
