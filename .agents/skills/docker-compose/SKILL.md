---
name: docker-compose
description: >-
  Guide for authoring and maintaining `Dockerfile`, `.dockerignore`, and `compose.yaml`.
  Use this skill whenever creating, editing, debugging, or reviewing container builds,
  Dockerfiles, `.dockerignore`, or Docker Compose setups.
---

# Docker & Compose Runbook

Language-agnostic rules for containerizing the application and running local backing services. Combine with `project.md` and active stack rules.

## File Placement

Keep `Dockerfile`, `.dockerignore`, and `compose.yaml` at the project root, outside `src/`.

## `Dockerfile`

- **Multi-stage**: Build on pinned `<build-image>` (`project.md`), then copy only the runtime artifact into minimal pinned `<runtime-image>` with no toolchains, caches, or source code.
- **Layer caching**: Copy build/dependency descriptors before `src/` so dependency resolution stays cached across source-only edits.
- **Non-root & signals**: Switch to a non-root `USER app`; use exec-form `ENTRYPOINT [...]` so the process receives `SIGTERM` directly.
- **Configuration**: Pass runtime config via environment variables (`project.md`); never bake secrets or environment-specific settings into the image.

## `.dockerignore`

- Start from [dockerignore-template](./resources/dockerignore-template).
- Exclude stack build/cache directories, `.git/`, `.agents/`, `.kiro/`, and IDE/OS files.

## `compose.yaml`

- Use modern Compose syntax (no top-level `version:` key).
- Pin explicit image versions matching integration tests—never use `:latest`.
- Define a `healthcheck` on every backing service and wire dependents with `depends_on: { condition: service_healthy }`.
- Use named volumes (`project.md`) so `docker compose down -v` resets state cleanly.
- Support both full-stack (`docker compose up --build`) and backing-service-only (`docker compose up <db-service>`) local runs.
