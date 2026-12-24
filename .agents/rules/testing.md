# Testing & TDD Rules

1. **Inbound Boundaries (Default) & Pure Domain Exception**
   - `ports.in`: >=1 behavioral test file per `ports.in` interface sharing real wiring/containers via modular test support helpers with per-test DB isolation. Never call domain behavior/transition/evaluation methods directly in `ports.in` tests (even on returned objects)—only construct input VOs/commands/queries, wire real components, and assert getters.
   - `adapters.in.rest`: Dedicated real-HTTP suite per HTTP API checking status codes (`200`, `202`, `4xx`, `5xx`), payloads, query params, and `ErrorResponsePayload` wired to real `application`/`domain`/`adapters.out`.
   - **No isolated unit tests by default** (none for CRUD, simple VOs, `application`, or `adapters.out`). **Sole exception**: pure `domain` unit tests (zero mocking/I/O) explicitly justified in `design.md` and approved for genuinely complex logic (combinatorics, pricing/scheduling math, intricate state machines).
2. **Outside-In TDD**: Red -> Green -> Refactor at inbound boundaries; never write production behavior before a failing inbound test.
3. **EARS & Async**: Map `requirements.md` EARS criteria 1-to-1 to tests; verify async outcomes with polling—never fixed sleeps.
4. **Zero Code Mocking**: No mocking frameworks or hand-written fakes bypassing real adapters; use real containers (DBs/brokers) and wire-level HTTP stubs (external HTTP APIs).
5. **Architecture Tests**: Run automated checks on every change enforcing hexagonal dependencies and inbound-boundary test conventions.
