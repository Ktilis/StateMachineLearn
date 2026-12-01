#!/usr/bin/env python3
"""Exercise the real Fiber server. Requires only Python 3's standard library.

Run against an isolated server: these tests publish schemas and create processes.
The originally published schema is restored when the suite finishes.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable


DEFAULT = "1:login:2\n2:show:2\n2:logout:1"
SECOND = "1:login:3\n2:show:3\n2:logout:1\n3:show:3\n3:input:2\n3:logout:1"
SELF_LOOP = "1:tick:1"


def check(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def transitions(schema: dict[str, Any]) -> dict[str, dict[str, str]]:
    return {
        state["id"]: {item["event"]: item["target"] for item in state["transitions"]}
        for state in schema["states"]
    }


class API:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.instances: set[str] = set()
        self.lock = threading.Lock()

    def request(
        self,
        method: str,
        path: str,
        payload: Any = None,
        *,
        raw: bytes | None = None,
        content_type: str = "application/json",
    ) -> tuple[int, Any]:
        body = raw
        if payload is not None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if method == "POST" and body is None:
            body = b"{}"
        headers = {"Accept": "application/json"}
        if body is not None:
            headers["Content-Type"] = content_type
        request = urllib.request.Request(
            self.base_url + path, data=body, headers=headers, method=method
        )
        try:
            response = urllib.request.urlopen(request, timeout=15)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            status = response.status
            content = response.read()
        if not content:
            return status, None
        try:
            return status, json.loads(content)
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise AssertionError(
                f"{method} {path}: expected JSON, got HTTP {status}: "
                f"{content[:160]!r}"
            ) from error

    def expect(self, status: int, method: str, path: str, payload: Any = None, **kw: Any) -> Any:
        actual, result = self.request(method, path, payload, **kw)
        check(actual == status, f"{method} {path}: expected HTTP {status}, got {actual}: {result}")
        return result

    def publish(self, source: str) -> dict[str, Any]:
        return self.expect(200, "POST", "/api/schema", {"source": source})

    def create(self) -> dict[str, Any]:
        instance = self.expect(201, "POST", "/api/instances")
        with self.lock:
            self.instances.add(instance["id"])
        return instance

    def get(self, identity: str) -> dict[str, Any]:
        return self.expect(200, "GET", f"/api/instances/{identity}")

    def event(self, identity: str, event: str, status: int = 200) -> dict[str, Any]:
        return self.expect(status, "POST", f"/api/instances/{identity}/events", {"event": event})

    def restart(self, identity: str) -> dict[str, Any]:
        instance = self.expect(201, "POST", f"/api/instances/{identity}/restart")
        with self.lock:
            self.instances.add(instance["id"])
        return instance


def check_snapshot(instance: dict[str, Any]) -> None:
    schema = instance["schema"]
    graph = transitions(schema)
    check(instance["schemaVersion"] == schema["version"], "Instance mixes schema versions")
    check(schema["initialState"] == "1", "Initial state must always be ID 1")
    check(instance["currentState"] in graph, "Current state is absent from its schema")
    available = {entry["event"]: entry["target"] for entry in instance["availableEvents"]}
    check(available == graph[instance["currentState"]], "Available events do not match current state")


def startup(api: API) -> None:
    check(api.expect(200, "GET", "/api/health")["status"] == "ok", "Health check failed")
    schema = api.expect(200, "GET", "/api/schema")
    check(schema["initialState"] == "1", "Startup initial state is not 1")
    check(
        transitions(schema) == {"1": {"login": "2"}, "2": {"show": "2", "logout": "1"}},
        "Fresh server must load the first example from the assignment",
    )


def isolated_clients(api: API) -> None:
    api.publish(DEFAULT)
    first, second = api.create(), api.create()
    check(first["id"] != second["id"], "Two clients share an instance ID")
    check(first["currentState"] == second["currentState"] == "1", "New clients do not start at 1")
    moved = api.event(first["id"], "login")["instance"]
    check(moved["currentState"] == "2" and moved["revision"] == 1, "Login transition failed")
    untouched = api.get(second["id"])
    check(untouched["currentState"] == "1" and untouched["revision"] == 0, "One client changed another")
    check_snapshot(moved)
    check_snapshot(untouched)


def illegal_and_self_loop(api: API) -> None:
    api.publish(DEFAULT)
    instance = api.create()
    for event in ("logout", "not-in-schema", "", "LOGIN"):
        result = api.event(instance["id"], event, 422)
        check(result["status"] == "Illegal", "Illegal response has wrong status")
        check(result["instance"]["currentState"] == "1", "Illegal event changed state")
        check(result["instance"]["revision"] == 0, "Illegal event changed revision")
        check_snapshot(result["instance"])
    login = api.event(instance["id"], " login ")["instance"]
    check(login["currentState"] == "2", "Outer event whitespace was not trimmed")
    # login exists globally but is not available from state 2.
    illegal = api.event(instance["id"], "login", 422)["instance"]
    check(illegal["revision"] == 1 and illegal["currentState"] == "2", "Validation ignored current state")
    result = api.event(instance["id"], "show")
    check(result["status"] == "ok", "Self-loop should succeed")
    check(result["previousState"] == result["instance"]["currentState"] == "2", "Self-loop changed state")
    check(result["instance"]["revision"] == 2, "Self-loop did not increment revision")


def version_pinning_and_restart(api: API) -> None:
    original = api.publish(DEFAULT)
    old, other = api.create(), api.create()
    published = api.publish(SECOND)
    check(published["version"] == original["version"] + 1, "Publication did not increment version once")
    old_after_publish = api.get(old["id"])
    check(old_after_publish["schema"] == old["schema"], "Publication mutated a running client's schema")
    check(api.event(old["id"], "login")["instance"]["currentState"] == "2", "Old rules were replaced")
    new = api.create()
    check(new["schemaVersion"] == published["version"], "New process did not receive latest schema")
    check(api.event(new["id"], "login")["instance"]["currentState"] == "3", "New rules were not used")
    restarted = api.restart(old["id"])
    check(restarted["id"] != old["id"], "Restart reused old instance ID")
    check(restarted["schemaVersion"] == published["version"], "Restart did not select latest schema")
    check(restarted["currentState"] == "1" and restarted["revision"] == 0, "Restart did not reset runtime")
    closed = api.expect(410, "GET", f"/api/instances/{old['id']}")
    check(closed["code"] == "INSTANCE_CLOSED", "Old process is not marked closed")
    api.expect(410, "POST", f"/api/instances/{old['id']}/events", {"event": "show"})
    untouched = api.get(other["id"])
    check(untouched["schemaVersion"] == original["version"], "Restart changed another client's version")
    check(untouched["currentState"] == "1" and untouched["revision"] == 0, "Restart changed another client")


def invalid_schemas(api: API) -> None:
    before = api.publish(DEFAULT)
    invalid = {
        "empty": "",
        "missing initial ID 1": "2:next:3",
        "ambiguous event": "1:go:2\n1:go:3",
        "duplicate identical transition": "1:go:2\n1:go:2",
        "empty event": "1::2",
        "empty source": ":go:2",
        "empty target": "1:go:",
        "extra delimiter": "1:go:2:3",
        "missing delimiter": "1:go",
    }
    for name, source in invalid.items():
        status, result = api.request("POST", "/api/schema", {"source": source})
        check(status == 400, f"Invalid schema ({name}) returned HTTP {status}")
        check(result["code"] == "INVALID_SCHEMA", f"Invalid schema ({name}) has wrong error code")
        check(api.expect(200, "GET", "/api/schema") == before, f"Invalid schema ({name}) replaced working version")


def multipart_and_terminal(api: API) -> None:
    boundary = "fsm-integration-boundary"
    source = "\ufeff 1 : finish : 2 \r\n\r\n"
    raw = (
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="file"; filename="machine.txt"\r\n'
        "Content-Type: text/plain; charset=utf-8\r\n\r\n"
        f"{source}\r\n--{boundary}--\r\n"
    ).encode("utf-8")
    schema = api.expect(200, "POST", "/api/schema", raw=raw, content_type=f"multipart/form-data; boundary={boundary}")
    check(transitions(schema) == {"1": {"finish": "2"}, "2": {}}, "TXT/BOM/CRLF parsing failed")
    instance = api.create()
    terminal = api.event(instance["id"], "finish")["instance"]
    check(terminal["currentState"] == "2", "Target-only state did not exist")
    check(terminal["availableEvents"] == [], "Terminal state must have zero events")
    rejected = api.event(instance["id"], "finish", 422)["instance"]
    check(rejected["revision"] == 1, "Illegal terminal event changed revision")


def malformed_requests_and_missing_id(api: API) -> None:
    api.publish(DEFAULT)
    instance = api.create()
    for path in ("/api/schema", f"/api/instances/{instance['id']}/events"):
        api.expect(400, "POST", path, raw=b'{"broken":')
    result = api.expect(404, "GET", "/api/instances/does-not-exist")
    check(result["code"] == "INSTANCE_NOT_FOUND", "Missing process has incorrect code")
    current = api.get(instance["id"])
    check(current["currentState"] == "1" and current["revision"] == 0, "Malformed request changed runtime")


def source_size_limit(api: API) -> None:
    before = api.publish(DEFAULT)
    oversized = "\n".join(f"1:tick{i:05}:1" for i in range(6000))
    check(len(oversized.encode()) > 65536, "Test source is not oversized")
    status, _ = api.request("POST", "/api/schema", {"source": oversized})
    check(status in (400, 413), f"Oversized schema accepted or caused unexpected HTTP {status}")
    check(api.expect(200, "GET", "/api/schema") == before, "Oversized source changed published schema")


def simultaneous_events(api: API) -> None:
    api.publish(SELF_LOOP)
    instance = api.create()
    count = 64
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        replies = list(pool.map(lambda _: api.event(instance["id"], "tick"), range(count)))
    revisions = sorted(reply["instance"]["revision"] for reply in replies)
    check(revisions == list(range(1, count + 1)), "Parallel events lost updates or returned inconsistent snapshots")
    final = api.get(instance["id"])
    check(final["revision"] == count and final["currentState"] == "1", "Incorrect final runtime after parallel events")


def simultaneous_clients(api: API) -> None:
    api.publish("1:next:2\n2:next:3\n3:next:1")
    client_count, steps = 12, 17

    def run_client(_: int) -> dict[str, Any]:
        instance = api.create()
        for _ in range(steps):
            instance = api.event(instance["id"], "next")["instance"]
            check_snapshot(instance)
        return instance

    with concurrent.futures.ThreadPoolExecutor(max_workers=client_count) as pool:
        instances = list(pool.map(run_client, range(client_count)))
    check(len({instance["id"] for instance in instances}) == client_count, "Parallel clients share IDs")
    for instance in instances:
        check(instance["revision"] == steps, "One client's events leaked into another")
        check(instance["currentState"] == "3", "One client finished at wrong state")


def publish_create_race(api: API) -> None:
    sources = ("1:alpha:A\nA:back:1", "1:beta:B\nB:back:1")
    baseline = api.publish(sources[0])
    gate = threading.Event()

    def publish(index: int) -> tuple[str, dict[str, Any]]:
        gate.wait()
        return "schema", api.publish(sources[index % 2])

    def create(_: int) -> tuple[str, dict[str, Any]]:
        gate.wait()
        return "instance", api.create()

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        futures = []
        for index in range(8):
            futures.append(pool.submit(publish, index))
            for extra in range(4):
                futures.append(pool.submit(create, extra))
        gate.set()
        results = [future.result() for future in futures]
    schemas = {baseline["version"]: baseline}
    versions = []
    for kind, value in results:
        if kind == "schema":
            versions.append(value["version"])
            schemas[value["version"]] = value
    check(sorted(versions) == list(range(baseline["version"] + 1, baseline["version"] + 9)), "Concurrent publications lost or duplicated versions")
    for kind, value in results:
        if kind != "instance":
            continue
        check_snapshot(value)
        check(value["schemaVersion"] in schemas, "Created process references an unpublished version")
        check(value["schema"] == schemas[value["schemaVersion"]], "Created process mixed two schema publications")
        check(value["currentState"] == "1" and value["revision"] == 0, "Concurrent create inherited a running state")


def restart_event_race(api: API) -> None:
    api.publish(SELF_LOOP)
    old = api.create()
    gate = threading.Event()

    def event(_: int) -> tuple[int, Any]:
        gate.wait()
        return api.request("POST", f"/api/instances/{old['id']}/events", {"event": "tick"})

    def restart() -> dict[str, Any]:
        gate.wait()
        return api.restart(old["id"])

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        events = [pool.submit(event, index) for index in range(8)]
        restarted = pool.submit(restart)
        events.extend(pool.submit(event, index) for index in range(8, 24))
        gate.set()
        new = restarted.result()
        replies = [future.result() for future in events]
    for status, reply in replies:
        check(status in (200, 410), f"Event racing restart returned HTTP {status}: {reply}")
        if status == 200:
            check(reply["instance"]["id"] == old["id"], "Old event was applied to the replacement")
        else:
            check(reply["code"] == "INSTANCE_CLOSED", "Closed process has incorrect error")
    current = api.get(new["id"])
    check(current["currentState"] == "1" and current["revision"] == 0, "In-flight old events mutated new process")
    api.expect(410, "POST", f"/api/instances/{old['id']}/events", {"event": "tick"})
    check(api.event(new["id"], "tick")["instance"]["revision"] == 1, "Replacement is not independently usable")


TESTS: list[tuple[str, Callable[[API], None]]] = [
    ("startup_default_schema_and_health", startup),
    ("independent_client_instances", isolated_clients),
    ("illegal_events_and_successful_self_loop", illegal_and_self_loop),
    ("json_publication_version_pinning_and_manual_restart", version_pinning_and_restart),
    ("invalid_schema_publications_are_atomic", invalid_schemas),
    ("txt_upload_bom_crlf_and_target_only_state", multipart_and_terminal),
    ("malformed_requests_and_missing_instance", malformed_requests_and_missing_id),
    ("schema_source_size_limit", source_size_limit),
    ("parallel_events_one_instance", simultaneous_events),
    ("parallel_independent_clients", simultaneous_clients),
    ("concurrent_publication_and_instance_creation", publish_create_race),
    ("concurrent_restart_and_events", restart_event_race),
]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8080", help="Root URL, without /api")
    parser.add_argument("--report", type=Path, help="Optional JSON result file")
    parser.add_argument("--allow-existing-schema", action="store_true", help="Skip startup's default-example assertion on a reused server")
    args = parser.parse_args()
    api = API(args.base_url)
    results: list[dict[str, str]] = []
    original: dict[str, Any] | None = None
    try:
        original = api.expect(200, "GET", "/api/schema")
        for name, test in TESTS:
            if name == "startup_default_schema_and_health" and args.allow_existing_schema:
                api.expect(200, "GET", "/api/health")
                results.append({"name": name, "status": "skipped", "reason": "Existing server schema explicitly allowed"})
                print(f"SKIP {name}")
                continue
            try:
                test(api)
                results.append({"name": name, "status": "passed"})
                print(f"PASS {name}")
            except Exception as error:
                results.append({"name": name, "status": "failed", "error": str(error)})
                print(f"FAIL {name}: {error}", file=sys.stderr)
    except Exception as error:
        results.append({"name": "connect_to_server", "status": "failed", "error": str(error)})
        print(f"FAIL connect_to_server: {error}", file=sys.stderr)
    finally:
        if original is not None:
            try:
                api.publish(original["source"])
                results.append({"name": "restore_original_schema", "status": "passed"})
                print("PASS restore_original_schema")
            except Exception as error:
                results.append({"name": "restore_original_schema", "status": "failed", "error": str(error)})
                print(f"FAIL restore_original_schema: {error}", file=sys.stderr)
        # DELETE is optional in the contract; cleanup is best-effort only.
        for identity in sorted(api.instances):
            try:
                api.request("DELETE", f"/api/instances/{identity}")
            except Exception:
                pass
    report = {
        "suite": "real-http-integration",
        "baseUrl": args.base_url,
        "passed": sum(row["status"] == "passed" for row in results),
        "failed": sum(row["status"] == "failed" for row in results),
        "skipped": sum(row["status"] == "skipped" for row in results),
        "results": results,
    }
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\n{report['passed']} passed, {report['failed']} failed, {report['skipped']} skipped")
    return 1 if report["failed"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
