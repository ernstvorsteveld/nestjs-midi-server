---
name: typescript-nestjs-bootstrap
description: >-
  Runbook for bootstrapping a TypeScript and NestJS hexagonal project after `init-agents`.
---

# TypeScript & NestJS Bootstrap Runbook

Procedural setup for a TypeScript + NestJS hexagonal project. Obey `.agents/rules/safety.md` (user permission for `.agents/`, `extras.md`, `AGENTS.md`, build/dependency/container configs, deletions, and non-allowlisted commands) and `.agents/rules/typescript-nestjs.md` (source of truth for strict TS settings, stack, directories, composition root, and architecture tests).

1. **Configure `project.md`**: Gather all placeholder values from `project.template.md` (confirming Node/TypeScript/NestJS versions, entry point, env vars, backing services, and dependencies with the user; never invent values) and write `project.md` at project root, leaving `project.template.md` untouched.
2. **Wire rules & glossary**:
   - Create or update `extras.md` at root with `@[TypeScript & NestJS Rules](.agents/rules/typescript-nestjs.md)` (never edit `AGENTS.md` directly).
   - Run `update-agents` (with permission).
   - Create `docs/glossary.md` as a Markdown table (`| Term | Definition | Notes |`).
3. **Scaffold or align baseline** (per `.agents/rules/typescript-nestjs.md`):
   - **Greenfield repo**: Create `package.json`, `tsconfig.json`, `tsconfig.build.json`, `nest-cli.json`, `eslint.config.mjs`, `.prettierrc`, `src/` 4-layer directories (`domain/model`, `domain/services`, `application`, `ports/in`, `ports/out`, `adapters/in`, `adapters/out`), modular composition root (`src/app.module.ts`, `src/main.ts`, `src/composition/`), and `test/` (`architecture/`, `ports/in/`, `adapters/in/rest/` if REST) with automated architecture tests.
   - **Existing repo**: Keep existing working code intact; add agreed baseline directories and automated architecture tests without unsolicited refactors.
   - Do **not** write feature code or feature tests during bootstrap.
4. **Verify & continue**:
   - Run `npm run build && npm test` (and `npm run lint` if configured) to confirm build and architecture tests pass.
   - Continue via `docker-compose`, `openapi-rest`, and `kiro-sdd` + `spec-orchestrator` for the first capability.
