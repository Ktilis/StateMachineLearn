#!/usr/bin/env python3
"""Production binary, static frontend, healthcheck, SIGTERM and RAM-only reset."""
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PORT = os.environ.get('SMOKE_PORT', '18084')
BASE = 'http://127.0.0.1:' + PORT
BINARY = Path(os.environ.get('STATE_MACHINE_BIN', str(ROOT / 'bin/state-machine')))
ENV = {**os.environ, 'PORT': PORT, 'LISTEN_ADDR': '127.0.0.1:' + PORT,
       'FRONTEND_DIR': str(ROOT / 'web/dist')}


def request(path, method='GET', data=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(BASE + path, data=body, method=method,
                                 headers={'Content-Type': 'application/json'} if body else {})
    try:
        with urllib.request.urlopen(req, timeout=3) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def start():
    process = subprocess.Popen([str(BINARY)], cwd=ROOT, env=ENV,
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError(process.stderr.read().decode())
        try:
            if request('/api/health')[0] == 200:
                return process
        except OSError:
            pass
        time.sleep(0.05)
    process.terminate()
    raise RuntimeError('Server did not become ready')


def stop(process):
    process.terminate()
    process.communicate(timeout=10)
    assert process.returncode == 0, 'SIGTERM must result in a clean exit'


def main():
    checks = []
    server = start()
    try:
        status, document = request('/')
        assert status == 200 and b'<div id="root"></div>' in document
        assert subprocess.run([str(BINARY), 'healthcheck'], env=ENV).returncode == 0
        checks.append('Production frontend + API + successful healthcheck')
        assert request('/api/schema', 'POST', {'source': '1:memory:2'})[0] == 200
        status, body = request('/api/instances', 'POST')
        assert status == 201
        instance_id = json.loads(body)['id']
        result = json.loads(request('/api/instances/' + instance_id + '/events', 'POST', {'event': 'memory'})[1])
        assert result['instance']['currentState'] == '2'
        stop(server)
        server = None
        checks.append('Graceful SIGTERM')
        assert subprocess.run([str(BINARY), 'healthcheck'], env=ENV).returncode == 1
        checks.append('Healthcheck detects stopped server')
        server = start()
        current = json.loads(request('/api/schema')[1])
        assert current['version'] == 1
        assert current['source'] == (ROOT / 'examples/default.txt').read_text().strip()
        assert request('/api/instances/' + instance_id)[0] == 404
        checks.append('Restart clears schemas and instances; built-in state 1 restored')
    finally:
        if server is not None:
            stop(server)
    report = {'passed': len(checks), 'failed': 0, 'checks': checks}
    (ROOT / 'tests/process-results.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
