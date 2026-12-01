# API contract

Base /api. JSON UTF-8, camelCase. Initial state always string "1". Default source: `1:login:2\n2:show:2\n2:logout:1`. In-memory only.

Transition = {event: string, target: string}
State = {id: string, transitions: Transition[]}
Schema = {version: number, initialState: "1", source: string, states: State[]}
Instance = {id: string, schemaVersion: number, currentState: string, revision: number, schema: Schema, availableEvents: Transition[]}

- GET /api/health -> 200 {status:"ok"}
- GET /api/schema -> 200 Schema (latest published full text, without altering running processes).
- POST /api/schema accepts JSON {source:string} OR multipart/form-data file field "file", max 64 KiB source. -> 200 Schema; validation failure 400 {code:"INVALID_SCHEMA",message:string,line?:number}; previous schema kept. Require state "1". Reject duplicate (source,event), empty ids/events, >3 colon segments, empty scheme. Include target-only states. Trim surrounding whitespace and CRLF, accept UTF-8 BOM, ignore blank lines. State IDs/events strings case-sensitive. Sorted display. Schema version increments only successful publish.
- POST /api/instances -> 201 Instance. Each client clones current prototype at state 1 with revision 0.
- GET /api/instances/:id -> 200 Instance; unknown 404 {code:"INSTANCE_NOT_FOUND",message:string}; closed/replaced 410 {code:"INSTANCE_CLOSED",message:string}.
- POST /api/instances/:id/events JSON {event:string} -> 200 {status:"ok",event:string,previousState:string,instance:Instance}. Unsupported event -> 422 {status:"Illegal",event:string,previousState:string,instance:Instance}. Trim surrounding event whitespace only. State/revision unchanged on Illegal; successful self-loop increments revision. Empty event is Illegal. Malformed JSON 400.
- POST /api/instances/:id/restart -> 201 new Instance on latest schema state 1. Old process marked closed; late events on old id get 410. Serialize with events. Repeat restart may return existing replacement if implemented, but never update other clients.
- DELETE /api/instances/:id -> 204. Optional if convenient.

Errors not described above: {code:string,message:string}. No auth framework required by task; one-page schema publisher is admin area, document trusted-network default. No external services, DB, local persistence. Backend listen default :8080, static FRONTEND_DIR default ./web/dist. Fiber v2 chosen for compatibility, pin dependency. Enable Immutable in Fiber config to safely retain strings. Session identity opaque random cryptographic ID.

Frontend /web React TypeScript Vite FSD. Root page composes independent features; no same-layer cross slice imports. app > pages > widgets > features > entities > shared. Public index.ts per slice. One page: running client (state, transitions, arbitrary input, Illegal, reload) + server schema editor initialized to GET /api/schema source, file upload reads TXT into editor then publish (same flow). Editor is latest server scheme; running instance schema always instance.schema until manual restart. Explanatory labels make distinction explicit. Poll only metadata/latest (e.g. 5-10s), never overwrite dirty editor. Persist instanceId only in sessionStorage across refresh; recover expired instance after server restart and explain. Never automatic event retry. Avoid StrictMode double initial POST. On response update only matching active instance id; latest request guard for restart. Buttons busy to prevent duplicate actions. Matrix falling letters decorative canvas, reduced motion and toggle, subtle behind solid dark panels, green accent, Russian UI.
