---
name: project-bootstrap
description: >-
  Stack-agnostic preflight and bootstrap runbook for verifying or setting up `project.md`,
  stack rules in `extras.md`/`AGENTS.md`, `docs/glossary.md`, and project scaffolding before
  starting Kiro SDD work.
---

# Project Bootstrap Runbook

Use this runbook whenever `workflow.md` Step 0 (Preflight) detects missing or incomplete project configuration—whether in a greenfield repository or an existing codebase after `init-agents`. Obey `.agents/rules/safety.md` (explicit user permission for `.agents/`, `extras.md`, `AGENTS.md`, build/dependency/container configs, deletions, and non-allowlisted commands).

## 1. Detect Repository Stack & Preflight Gaps

Inspect workspace root build/config files (`package.json`, `build.gradle*`, `pom.xml`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Dockerfile`, etc.) and check:

1. `project.md` exists at project root and has no unresolved `<...>` placeholders.
2. A stack rule matching the repository's language/framework exists under `.agents/rules/` and is wired via `extras.md` + `AGENTS.md`.
3. `docs/glossary.md` exists as a Markdown table (`| Term | Definition | Notes |`).

## 2. Select or Author Stack Bootstrap

- **Matching stack exists** (e.g., `.agents/skills/java-gradle-bootstrap/SKILL.md`, `.agents/skills/kotlin-gradle-bootstrap/SKILL.md`, `.agents/skills/typescript-nestjs-bootstrap/SKILL.md`): follow that runbook directly.
- **No matching stack exists yet**: inspect an existing `*-bootstrap` skill and its corresponding `.agents/rules/<stack>.md` as a structural template, then propose (and request `safety.md` permission to create):
  1. `.agents/rules/<stack>.md` — concise stack rules covering toolchain, DDD/modeling idioms, composition root, testing + architecture checks, and containerization (keeping expanded `AGENTS.md` under ~20 KB per `.agents/rules/agents-extras.md`).
  2. `.agents/skills/<stack>-bootstrap/SKILL.md` — stack-specific bootstrap runbook.

## 3. Configure Project Metadata, Rules & Glossary

1. **Create `project.md`**: Gather confirmed versions, coordinates, paths, env vars, backing services, and dependencies from the repo and user (never invent values); leave `project.template.md` untouched.
2. **Wire rules**: Add `@[<Stack> Rules](.agents/rules/<stack>.md)` to `extras.md` (never edit `AGENTS.md` directly), then run `update-agents` (with permission).
3. **Initialize `docs/glossary.md`**: Create the shared Ubiquitous Language Markdown table (`| Term | Definition | Notes |`).

## 4. Scaffold or Align Baseline & Verify

- **Greenfield repo**: Scaffold build config, 4-layer layout, composition root, and automated architecture tests per `.agents/rules/<stack>.md` (no feature code or feature tests).
- **Existing repo**: Keep existing code intact; align only agreed baseline pieces (such as architecture tests or missing directories) without unsolicited refactors.
- Run the stack's allowlisted build/check command to confirm a clean baseline, then proceed to `kiro-sdd` + `spec-orchestrator` Phase 1.
