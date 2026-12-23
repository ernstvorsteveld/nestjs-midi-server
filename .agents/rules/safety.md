# Safety & Operational Rules

Mandatory rules taking precedence over all other instructions (enforced by `.agents/hooks/guard_tools.py`):

## Hard Bans (Never Allowed)

1. **No `git` commands**: Never run any `git` command (even read-only like `git status`, `git diff`, `git log`).
2. **Stay in workspace**: Never read, inspect, list, search, or modify anything outside this project directory.

## Permission Required (Ask Before Acting)

3. **Sensitive files & deletions**: State exact file(s) and reason, and get explicit user permission before deleting any file or modifying build/dependency/lockfiles (`build.gradle*`, `settings.gradle*`, `pyproject.toml`, `package.json`, lockfiles), container/CI configs (`Dockerfile`, `compose.yaml`, `.github/`), `.env*`, or agent rules/hooks (`AGENTS.md`, `extras.md`, `.agents/`).
4. **Non-allowlisted commands**: State the exact shell/terminal command and reason, and get explicit user permission before running any command outside standard workspace build/test/codegen/read-only verification (e.g., `./gradlew test|check|openApiGenerate`, `./mvnw test|verify`, `pytest`, `python3 -m unittest`, `uv run pytest`, `npm/pnpm test|lint|typecheck|build`, `go test|vet`, `cargo test|check|clippy`).

## Autonomous Within Approved Scope

5. **Regular edits & checks**: Creating/editing regular workspace source, test, spec (`.kiro/specs/`), and documentation files within the approved task/spec scope, and running allowlisted build/test/codegen/read-only checks, proceed autonomously without asking per file or command.
