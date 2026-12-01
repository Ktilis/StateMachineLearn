#!/bin/sh
set -eu
project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
server_pid=""
ui_pid=""
cleanup() {
  [ -z "$server_pid" ] || kill "$server_pid" 2>/dev/null || true
  [ -z "$ui_pid" ] || kill "$ui_pid" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
mkdir -p "$project_dir/bin"
(cd "$project_dir/backend" && go build -buildvcs=false -o "$project_dir/bin/state-machine" ./cmd/server)
FRONTEND_DIR="$project_dir/web/dist" "$project_dir/bin/state-machine" &
server_pid=$!
(cd "$project_dir/web" && exec npm run dev -- --host 0.0.0.0) &
ui_pid=$!
wait "$ui_pid"
