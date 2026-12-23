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
- **Hexagonal layout**: Active 4-layer layout per `.agents/rules/typescript-nestjs.md` (`src/domain/model`, `src/domain/services`, `src/application`, `src/ports/in`, `src/ports/out`, `src/adapters/in`, `src/adapters/out`); legacy `src/port/` and `src/adapter/` have been removed.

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
- **Runtime environment variables**: `PORT`, `HUE_BRIDGE_HOST`, `HUE_APPLICATION_KEY`, `NODE_TLS_REJECT_UNAUTHORIZED` (for Hue Bridge self-signed TLS cert)

## Project-Specific Approved Dependencies

*(Supplements the approved TypeScript & NestJS defaults; do not add or change without explicit approval.)*

- **Production (`adapters` only)**: `axios` `^1.12.2`, `@nestjs/axios` `^4.0.1`, `@nestjs/event-emitter` `^3.0.1`, `midi` `^2.0.0`
- **Test only**: `jest` `^29.7.0`, `ts-jest` `^29.2.5`, `supertest` `^7.0.0`, `@nestjs/testing` `^11.0.1`, `typescript` `^5.7.3`
