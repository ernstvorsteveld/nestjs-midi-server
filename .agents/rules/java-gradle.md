# Java & Gradle Rules

Implements `architecture.md`, `testing.md`, `openapi-rest`, and `docker-compose` using coordinates/versions from `project.md`.

## Build, Stack & Packages

- **Gradle Kotlin DSL** (`build.gradle.kts`, `settings.gradle.kts`), **Java `<jvm-version>`** (`JavaLanguageVersion.of(<jvm-version>)`), UTF-8, `-Xlint:all`, `-Werror` (exempt generated OpenAPI code if noisy), `-parameters`.
- **Approved Stack**:
  - Plugins: `org.openapi.generator` (`outputDir = build/generated/openapi`), `org.springframework.boot` (`bootRun`/`bootJar`).
  - Prod (`adapters` only; `domain`/`ports`/`application` pure JDK `<jvm-version>`): `spring-boot-dependencies` BOM, `spring-boot-starter-web`, `spring-boot-starter-validation`, + `project.md` outbound libs.
  - Test: JUnit 5, AssertJ, ArchUnit, Testcontainers (`testcontainers-junit-jupiter` + `project.md` modules), Awaitility, REST Assured, `spring-boot-starter-test` (`@SpringBootTest` only; exclude Mockito). Optional w/ approval: extra Testcontainers, WireMock.
- **Packages**: `src/main/java/<base-package-path>/` with `.domain.model`, `.domain.services`, `.application`, `.ports.in`, `.ports.out`, `.adapters.in` (`.rest`), `.adapters.out`.

## Java Modeling & Idioms

- **Types**: VO `record`s for IDs/concepts (`TaskId`, `TaskTitle`; no raw `String`/`UUID`/`Long` in domain/ports). Entity `equals`/`hashCode` on Identity `record`; no public setters. Use `record`s for VOs, Commands, Queries, Events (`Instant`); `private final` fields; `List.copyOf`/`Set.copyOf`/`Map.copyOf`.
- **Purity**: No `Instant.now()`/`LocalDate.now()`/`ZonedDateTime.now()`/`UUID.randomUUID()` in `domain` (pass `Clock`/timestamps/IDs). No Lombok, reflection, or framework annotations in `domain`/`ports`/`application`.
- **Nulls & Errors**: Never return `null`; validate eagerly via `Objects.requireNonNull(...)`. `Optional<T>` only as optional lookup return (never fields/params/required components); never `Optional.get()`. Use `sealed` outcomes or unchecked domain exceptions; never swallow exceptions or broad `catch (Exception)` in `domain`/`ports`.
- **Modern Java & Concurrency**: Exhaustive `switch` without `default` over `sealed`/`enum`; record/guarded patterns; `getFirst()`/`getLast()`; `.toList()`; `java.time` only (no `Date`/`Calendar`); no wildcard imports (static test assertions excepted); restrained `var`; JavaDoc only on public ports/non-obvious invariants. In `adapters` only: Virtual Threads (`Executors.newVirtualThreadPerTaskExecutor()`) and `ReentrantLock` over unmanaged pools or `synchronized` around blocking I/O.

## OpenAPI, Spring, Testing & JVM Container

- **OpenAPI & Spring**: Generate `interfaceOnly = true` stubs from `<openapi-spec>` into `build/generated/openapi` (`<base-package>.api`, `<base-package>.api.model`); controllers in `adapters/in/rest/`. `@SpringBootApplication` composition root at `<base-package>` (outside 4 layers) wiring `application`/`adapters.out` via `@Bean` (no `@Service`/`@Component`/`@Repository` in `domain`/`ports`/`application`/`adapters.out`; `adapters.in.rest` uses `@RestController` or `@Bean`, never both). `<base-package>.api..` & `org.springframework..` allowed only in `adapters.in.rest` and composition root. Config in `application.properties` (env/CLI overridable); `./gradlew bootRun` / `bootJar`.
- **Tests & ArchUnit**: `src/test/java/<base-package-path>/` with `ports/in/<InboundPortName>Test.java` (`InboundPortTestSupport.java`), `adapters/in/rest/<ControllerName>Test.java` (REST Assured + `@SpringBootTest(webEnvironment = RANDOM_PORT)`), `architecture/`, and approved `domain/.../*Test.java` (pure JDK). JUnit 5 (`@Nested`, `@DisplayName`), AssertJ, Awaitility (never `Thread.sleep`); no Mockito. ArchUnit enforces `architecture.md` (`adapters.out` free of `.api..`/`org.springframework..`) and `testing.md` (locations, `<InboundPortName>Test`/`<ControllerName>Test`, no direct domain behavior calls from `ports.in..`, never `allowEmptyShould(true)`).
- **Containerization**: Build `./gradlew bootJar --no-daemon` on `<build-image>`, copy `gradlew`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts` before `src/`, ignore `build/` and `.gradle/`, run `<runtime-image>` with `ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]`. Local: `./gradlew bootRun` + `docker compose up <db-service>`.
