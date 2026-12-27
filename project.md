# Project Configuration

All project-specific coordinates, versions, paths, backing services, and dependencies live in this file.

## Toolchain & Stack Versions

- **Language version**: TypeScript `5.7.3`
- **Runtime version**: Node.js `23`
- **Build tool**: `npm` + `@nestjs/cli` `^11.0.0`
- **Framework**: NestJS `^11.0.1`
- **Container images**:
  - Build: `node:23-slim`
  - Runtime: `node:23-slim`

## Identity & Directory Coordinates

- **Package name**: `nestjs-midi-server`
- **Source root**: `src/`
- **Test root**: `test/` (`*.spec.ts` via `package.json` Jest `rootDir: "."` and `testRegex: ".*\\.spec\\.ts$"`) and `test/` (`*.e2e-spec.ts` via `test/jest-e2e.json`)
- **Application entry point**: `src/main.ts` (`AppModule` in `src/app.module.ts`)
- **Generated OpenAPI output**: `generated/openapi/` (outside `src/`)
- **Hexagonal layout**: Active 4-layer layout per `.agents/rules/typescript-nestjs.md` organized into `shared/` and per-capability (`light-control/`, `midi-panel-feedback/`) DDD subpackages across `src/domain/model`, `src/domain/services`, `src/ports/in`, `src/ports/out`, and `src/application`; driving adapters under `src/adapters/in` (`rest`, `midi`, `lifecycle`), technical-role driven adapters under `src/adapters/out` (`config`, `persistence`, `events`, `hue`, `midi`, `system`), and a modular composition root under `src/composition/` imported by a thin `src/app.module.ts`.

## API & Documentation Paths

- **OpenAPI specification**: `src/api/midi-server-api.yaml`
- **HTTP `curl` examples**: `docs/api-examples.md`
- **Shared Ubiquitous Language glossary**: `docs/glossary.md`

## Backing Infrastructure & Runtime Config

- **Primary persistence**: Local JSON configuration files under `.device_info/` (`device-info.json`, `device-mappings.json`) and in-memory/local command store (no external database service).
- **External integrations**:
  - Philips Hue Bridge CLIP v2 HTTPS API (`/clip/v2/resource/light/{id}`)
  - Local hardware MIDI input devices (`/dev/snd` in Docker)
- **Application port**: `localhost:3000` (Docker Compose host mapping `localhost:3010:3000`)
- **Runtime environment variables**: `PORT`, `HUE_BRIDGE_HOST`, `HUE_APPLICATION_KEY`, `HUE_BRIDGE_ALLOW_INSECURE_TLS`, `HUE_BRIDGE_TIMEOUT_MS`

## Project-Specific Approved Dependencies

*(Supplements the approved TypeScript & NestJS defaults; do not add or change without explicit approval.)*

- **Production (`adapters` only)**: `axios` `^1.12.2`, `midi` `^2.0.0`
- **Test / Build only**: `jest` `^29.7.0`, `ts-jest` `^29.2.5`, `supertest` `^7.0.0`, `@nestjs/testing` `^11.0.1`, `typescript` `^5.7.3`, `openapi-typescript` `^7.13.0`
