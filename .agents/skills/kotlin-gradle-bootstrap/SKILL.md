---
name: kotlin-gradle-bootstrap
description: >-
  Runbook for bootstrapping a new Kotlin, Gradle Kotlin DSL, and Spring Boot project after
  `init-agents`.
---

# Kotlin & Gradle Bootstrap Runbook

Procedural setup for a new Kotlin + Gradle Kotlin DSL + Spring Boot hexagonal project. Obey `.agents/rules/safety.md` (user permission for build/dependency configs, deletions, and non-allowlisted commands) and `.agents/rules/kotlin-gradle.md` (source of truth for flags, stack, packages, composition root, and ArchUnit).

1. **Configure `project.md`**: Gather all placeholder values in `project.template.md` from the user (never invent versions, coordinates, or deps) and write `project.md` at project root, leaving `project.template.md` untouched.
2. **Wire rules & glossary**:
   - Create `extras.md` at root with `@[Kotlin & Gradle Rules](.agents/rules/kotlin-gradle.md)` (never edit `AGENTS.md` directly).
   - Run `update-agents` (with permission).
   - Create `docs/glossary.md` as a Markdown table (`| Term | Definition | Notes |`).
3. **Scaffold build & skeleton** (per `.agents/rules/kotlin-gradle.md`):
   - Create `settings.gradle.kts`, `build.gradle.kts`, and Gradle wrapper matching `<build-tool-version>` with user-confirmed plugin/dependency versions.
   - Create `src/main/kotlin/<base-package-path>/` 4-layer packages, `@SpringBootApplication` composition root at `<base-package>`, and env-driven `src/main/resources/application.properties`.
   - Create `src/test/kotlin/<base-package-path>/` (`architecture/`, `ports/in/`, `adapters/in/rest/` if REST) with ArchUnit tests.
   - Do **not** write feature code or feature tests during bootstrap.
4. **Verify & continue**:
   - Run `./gradlew check` to confirm build and ArchUnit pass.
   - Continue via `docker-compose`, `openapi-rest`, and `kiro-sdd` + `spec-orchestrator` for the first capability.
