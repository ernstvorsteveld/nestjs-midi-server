# Agent Extras & Rule Includes

`AGENTS.md` is overwritten whenever shared files are refreshed with `init-agents --force`. Never edit `AGENTS.md` directly for project-specific rule includes; declare them in `extras.md` at the project root instead.

- **Adding Rule Dependencies**: List optional or custom rule includes in `extras.md` (one per line) using `@[Title](path)`, e.g.:
  - `@[Java & Gradle Rules](.agents/rules/java-gradle.md)`
  - `@[Kotlin & Gradle Rules](.agents/rules/kotlin-gradle.md)`
  - `@[Custom Rules](.agents/rules/<name>.md)`
- **Updating `AGENTS.md`**: Run `update-agents` after `init-agents --force` or any edit to `extras.md`. It recreates `AGENTS.md` from the bundled base plus non-duplicate lines from `extras.md` (idempotent; writes base `AGENTS.md` if `extras.md` is missing).
- **Size Limit**: Keep included rules concise so expanded `AGENTS.md` (base + `project.md` + `extras.md` includes) stays under ~20 KB to avoid truncation.
