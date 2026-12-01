#!/bin/sh
# Run this on a machine with Docker Engine; the API checks use Python 3.
set -eu
project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
test_port=${TEST_PORT:-18082}
test_name="state-machine-test-$$"
cleanup() { docker rm -f "$test_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
command -v docker >/dev/null
command -v python3 >/dev/null
docker build -t state-machine:test "$project_dir"
docker run --detach --rm --name "$test_name" --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true -p "127.0.0.1:$test_port:8080" state-machine:test
python3 - "$test_port" <<'PY'
import sys, time, urllib.request
url = 'http://127.0.0.1:' + sys.argv[1] + '/api/health'
for attempt in range(100):
    try:
        with urllib.request.urlopen(url, timeout=1) as response:
            if response.status == 200:
                break
    except (OSError, TimeoutError):
        pass
    time.sleep(0.1)
else:
    raise SystemExit('Container did not become ready')
PY
docker exec "$test_name" /app/state-machine healthcheck
python3 "$project_dir/tests/http_integration.py" --base-url "http://127.0.0.1:$test_port"
