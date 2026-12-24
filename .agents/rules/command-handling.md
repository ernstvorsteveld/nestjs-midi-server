# Command Handling & Persistence Rules

1. **Queries Bypass Pipeline**: `GET`/`OPTIONS`/`HEAD` query directly via `ports.in` -> `application` -> `ports.out`.
2. **Command-First Pipeline (All Non-`GET`/Non-`OPTIONS` Ops)**: Split into **intake** (`ports.in` service in `application`, steps 1–3) and **async handling** (dedicated `application` handler without `ports.in`, step 4):
   1. **Validate**: Synchronously check VO/input invariants via `domain.model` (+ existence/state lookup if immediate `404`/`409` specified); reject invalid commands (`4xx`) without storing/publishing.
   2. **Persist**: Store valid command via `ports.out` with unique `CommandId`, `timestamp`, and `PENDING` status.
   3. **Publish**: Immediately emit `CommandStoredEvent` via `ports.out`.
   4. **Handle Async**: Dispatch `CommandStoredEvent` via in-process `adapters.out` async event bus (wired at composition root); handle idempotently by `CommandId`, load aggregate(s), invoke domain behavior, persist state + command status (`PROCESSED`/`FAILED`) via `ports.out`, and emit business Domain Events. Never swallow errors or crash the bus.
3. **Recovery, Correlation & HTTP**: Replay `PENDING` commands on startup. Log `CommandId` in async handler/bus (stdlib logging in `application` or `adapters.out` bus) to trace `202 Accepted` outcomes. Keep `CommandId` and `CommandStoredEvent` in `domain.model`. Follow `.agents/skills/openapi-rest/SKILL.md` (`202 Accepted`/`ErrorResponsePayload`) and verify outcomes via polling (`testing.md`).
4. **Shared Pipeline Primitives (2+ Commands)**: Avoid premature abstraction on the first command, but once 2+ command types share the same lifecycle state machine (`PENDING`/`PROCESSED`/`FAILED`), store/pagination plumbing, startup replay loop, or async-handler idempotency/error-boundary scaffolding, extract shared domain/application/adapter primitives (and reuse command intake mechanics across multiple entry use cases) instead of copy-pasting pipelines verbatim.
