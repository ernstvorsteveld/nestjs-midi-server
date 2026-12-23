---
name: openapi-rest
description: >-
  Guide for contract-first OpenAPI 3.x specifications, REST payloads, server stub generation,
  `adapters.in.rest` controllers, and HTTP `curl` examples. Use this skill whenever designing,
  editing, reviewing, or implementing HTTP REST APIs, `<openapi-spec>`, REST controllers, or
  `<http-examples-doc>`.
---

# OpenAPI & REST Adapter Runbook

Language-agnostic rules for contract-first HTTP REST APIs. Combine with `<openapi-spec>` / `<http-examples-doc>` in `project.md` and active stack rules.

## Contract-First Specification

- Specify all HTTP REST APIs in `<openapi-spec>` (OpenAPI 3.x) and get explicit user approval before writing `tasks.md`, generating stubs, or implementing controllers.
- Reuse standard pagination parameters and command/error schemas from [common-schemas.yaml](./resources/common-schemas.yaml).

## Payload Conventions

- **Naming**: Request schemas end with `RequestPayload` (e.g., `CreateTaskRequestPayload`); response schemas end with `ResponsePayload` (e.g., `TaskResponsePayload`, `ErrorResponsePayload`).
- **Collections & Pagination**: Wrap collections in a plural `*ResponsePayload` (e.g., `TasksResponsePayload`) containing the items array, query parameters used, and `count` (items in current page)—never return raw JSON arrays. Expose `pageNumber`, `pageSize`, and deterministic sorting per `architecture.md`.
- **Errors**: All `4xx`/`5xx` responses use `ErrorResponsePayload` containing `errors`: an array of `{ errorCode, timestamp (date-time), errorDescription }`.

## Command Endpoints

- Every mutating endpoint (`POST`, `PUT`, `PATCH`, `DELETE` — all non-`GET`/non-`OPTIONS` operations) returns `202 Accepted` with `CommandAcceptedResponsePayload` (`commandId`, `timestamp`), or `4xx`/`5xx` with `ErrorResponsePayload`.

## Generated Stubs & `adapters.in.rest` Controllers

- Generate server stub interfaces and DTOs into the build output directory—never under `./src`.
- Hand-written controllers in `adapters.in.rest` implement generated interfaces, translate DTOs <-> `domain.model` / `ports.in` (ACL), and delegate directly to `ports.in`.
- Keep generated OpenAPI and web-framework types strictly isolated to `adapters.in.rest` and the composition root.

## HTTP Examples

- Maintain working `curl` examples for every endpoint in `<http-examples-doc>`, updating it with every `<openapi-spec>` change.
