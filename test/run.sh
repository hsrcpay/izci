#!/usr/bin/env bash
# What CI runs: the inline tests of every file, then the program on a disk and, with MOTO (the path of a moto_server,
# https://github.com/getmoto/moto), on S3.
set -u
cd "$(dirname "$0")/.."
work=$(mktemp -d)
server=
trap '[ -n "$server" ] && kill "$server"; rm -rf "$work"' EXIT
fail=0

xl pkg install || exit 1

echo "== the dashboard"
# Its files become part of the program, so it is built first.
(cd ui && bun install --frozen-lockfile && bun run build && bun run typecheck && bun run test) || exit 1
echo "== inline tests"
# A file also runs the tests of the files it imports, so these cover all of src.
timeout 600 xl test --test -q src/config.xl src/memory.xl src/auth/keys.xl src/auth/password.xl src/auth/users.xl src/auth/throttle.xl src/store/state.xl src/ingest/otlp.xl src/ingest/spans.xl src/ingest/metrics.xl src/query/index.xl src/query/metrics.xl src/query/traces.xl src/store/upkeep.xl src/http/dashboard.xl src/alert/index.xl src/alert/rule.xl src/alert/notify.xl || fail=1

echo "== the program"
xl build -O3 -o "$work/izci" src/main.xl || exit 1
timeout 120 test/e2e.py "$work/izci" disk &
disk=$!
if [ -n "${MOTO:-}" ]; then
  "$MOTO" -p 5555 >"$work/moto.log" 2>&1 &
  server=$!
  curl -s --noproxy '*' --retry 30 --retry-delay 1 --retry-connrefused http://127.0.0.1:5555/ -o /dev/null || exit 1
  timeout 120 test/e2e.py "$work/izci" s3 http://127.0.0.1:5555 || fail=1
fi
wait "$disk" || fail=1
exit $fail
