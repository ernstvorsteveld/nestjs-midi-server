# Project Configuration

*(Copy or rename this file to `project.md` in your project root and replace the placeholders below with your project-specific choices.)*

All project-specific coordinates, versions, paths, backing services, and dependencies live in `project.md`.

## Toolchain & Stack Versions

*(Pin exact versions here; shared stack rules reference these placeholders instead of hardcoding versions.)*

- **Language version (`<language-version>`)**: `<e.g., 25 / 2.1>`
- **JVM toolchain (`<jvm-version>`)**: `<e.g., 25 / 21>` *(for JVM projects)*
- **Build tool (`<build-tool-version>`)**: `<e.g., Gradle 8.x>`
- **Framework (`<framework-version>`)**: `<e.g., Spring Boot 3.x>`
- **Container images**:
  - Build (`<build-image>`): `<e.g., eclipse-temurin:25-jdk>`
  - Runtime (`<runtime-image>`): `<e.g., eclipse-temurin:25-jre>`

## Identity & Package Coordinates

- **Base package (`<base-package>`)**: `<com.example.myproject>`
- **Base package path (`<base-package-path>`)**: `<com/example/myproject>`
- **Application entry point**: `<com.example.myproject.MyProjectApplication>`
- **Generated OpenAPI packages** *(derived from `<base-package>`)*:
  - `<base-package>.api` (API interfaces)
  - `<base-package>.api.model` (request/response DTOs)

## API & Documentation Paths

- **OpenAPI specification (`<openapi-spec>`)**: `<src/api/project-api.yaml>`
- **HTTP `curl` examples (`<http-examples-doc>`)**: `<docs/api-examples.md>`

## Backing Infrastructure & Runtime Config

- **Primary database**: `<database-name>` (`<image:pinned-version>`, pinned to match integration tests)
- **Compose database service (`<db-service>`)**: `<db-service-name>`
  - Port: `localhost:<db-port>`
  - Named volume: `<db-volume>:/<data-path>`
  - Healthcheck: `<healthcheck-command>`
- **Application port**: `localhost:<app-port>`
- **Runtime environment variables**: `<SERVER_PORT>`, `<DB_URI>`, `<DB_NAME>`

## Project-Specific Approved Dependencies

*(Supplements the approved stack defaults; do not add or change without explicit approval.)*

- **Production (`adapters.out` only)**: `<group:artifact>`
- **Test only**: `<testcontainers-module>`
