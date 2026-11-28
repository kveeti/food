#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
run_dir="$(mktemp -d)"
pids=()

cleanup() {
  status=$?
  if ((${#pids[@]})); then
    kill "${pids[@]}" 2>/dev/null || true
    wait "${pids[@]}" 2>/dev/null || true
  fi
  if ((status != 0)); then
    for log in "$run_dir"/*.log; do
      [[ -f "$log" ]] || continue
      echo "--- $(basename "$log")" >&2
      tail -n 50 "$log" >&2
    done
  fi
  pg_ctl -D "$run_dir/postgres" -m fast -w stop >/dev/null 2>&1 || true
  rm -rf "$run_dir"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

wait_for() {
  for _ in {1..300}; do
    if curl --silent --fail --output /dev/null "$1"; then
      return
    fi
    sleep 0.1
  done
  echo "Timed out waiting for $1" >&2
  exit 1
}

read -r app_port backend_port idp_port < <(node -e '
  const net = require("node:net");
  const servers = [1, 2, 3].map(() => net.createServer().listen(0, "127.0.0.1"));
  Promise.all(servers.map((server) => new Promise((resolve) => server.on("listening", resolve)))).then(() => {
    console.log(servers.map((server) => server.address().port).join(" "));
    servers.forEach((server) => server.close());
  });
')

export HOST=127.0.0.1
export APP_URL="http://127.0.0.1:$app_port"
export OIDC_ISSUER="http://127.0.0.1:$idp_port"
export OIDC_CLIENT_ID=food-e2e
export OIDC_CLIENT_SECRET=food-e2e-secret
export SESSION_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
export DATABASE_URL="postgres://postgres@localhost/food_e2e?host=$run_dir"

cargo build --manifest-path "$root/backend/Cargo.toml" --bins --features test-support

vite_command=dev
if [[ "${E2E_PREVIEW:-}" == 1 ]]; then
  vite_command=preview
  (cd "$root/frontend" && pnpm run build)
fi

initdb -D "$run_dir/postgres" -U postgres --auth=trust --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$run_dir/postgres" -l "$run_dir/postgres.log" -o "-h '' -k '$run_dir'" -w start >/dev/null
createdb --host "$run_dir" --username postgres food_e2e
"$root/backend/target/debug/seed-test-catalog"

PORT="$idp_port" "$root/backend/target/debug/dev_idp" >"$run_dir/idp.log" 2>&1 &
pids+=($!)
wait_for "$OIDC_ISSUER/.well-known/openid-configuration"

PORT="$backend_port" "$root/backend/target/debug/food-backend" >"$run_dir/backend.log" 2>&1 &
pids+=($!)
wait_for "http://127.0.0.1:$backend_port/health"

cd "$root/frontend"
DEV_BACKEND_URL="http://127.0.0.1:$backend_port" VITE_CACHE_DIR="$run_dir/vite-cache" \
  node_modules/.bin/vite "$vite_command" --host 127.0.0.1 --port "$app_port" >"$run_dir/vite.log" 2>&1 &
pids+=($!)
wait_for "$APP_URL"

E2E_URL="$APP_URL" pnpm run e2e "$@"
