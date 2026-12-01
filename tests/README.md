# Integration checks

Start an isolated instance of the real Go/Fiber server. The integration suite
publishes temporary schemas and creates client processes, so do not point it at
a server that someone is actively using. It restores the originally published
schema at the end; its publication version consequently increases.

```bash
python3 tests/http_integration.py --base-url http://127.0.0.1:8080 --report tests/http-results.json
```

The first test expects the assignment's built-in example. Use
`--allow-existing-schema` only when deliberately checking a reused server; the
report records that initial-example assertion as skipped.

The suite uses Python's standard library and real HTTP requests. It covers:

- startup schema and health;
- independent client instances;
- arbitrary illegal events, current-state validation and successful self-loops;
- JSON publication, old-version pinning and manual restart;
- invalid-schema publication rollback;
- multipart TXT upload, BOM, CRLF and terminal states;
- malformed requests, unknown instance IDs and source size limits;
- 64 concurrent events targeting one process;
- independent concurrent clients;
- concurrent schema publications and process creation;
- concurrent restart and events using the old process ID.

After installing frontend dependencies, check FSD layer boundaries and slice
public APIs:

```bash
node scripts/check-fsd.mjs --report tests/fsd-results.json
```

The checker parses TypeScript syntax with the project's installed compiler. It
checks static imports, re-exports, import types and literal dynamic imports;
external packages are outside its scope. Tests are excluded from slice checks.
