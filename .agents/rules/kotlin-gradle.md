# Kotlin & Gradle Rules

Implements `architecture.md`, `testing.md`, `openapi-rest`, and `docker-compose` using coordinates/versions from `project.md`.

## Build, Stack & Packages

- **Gradle Kotlin DSL** (`build.gradle.kts`, `settings.gradle.kts`), **Kotlin `<language-version>` / JVM `<jvm-version>`** (`kotlin { jvmToolchain(<jvm-version>) }`), UTF-8, `allWarningsAsErrors = true` (exempt generated OpenAPI code if noisy), `-Xjsr305=strict`.
- **Approved Stack**:
  - Plugins: `org.jetbrains.kotlin.jvm`, `org.jetbrains.kotlin.plugin.spring` (`adapters.in.rest`/composition root only), `org.openapi.generator` (`outputDir = build/generated/openapi`), `org.springframework.boot` (`bootRun`/`bootJar`).
  - Prod (`adapters` only; `domain`/`ports`/`application` pure Kotlin stdlib + `java.time`): `kotlin-stdlib`, `spring-boot-dependencies` BOM, `spring-boot-starter-web`, `spring-boot-starter-validation`, `jackson-module-kotlin` (adapters only), + `project.md` outbound libs.
  - Test: JUnit 5, AssertJ, ArchUnit, Testcontainers (`testcontainers-junit-jupiter` + `project.md` modules), Awaitility, REST Assured, `spring-boot-starter-test` (`@SpringBootTest` only; exclude Mockito; no MockK). Optional w/ approval: extra Testcontainers, WireMock.
- **Packages**: `src/main/kotlin/<base-package-path>/` with `.domain.model`, `.domain.services`, `.application`, `.ports.in`, `.ports.out`, `.adapters.in` (`.rest`), `.adapters.out`.

## Kotlin Modeling & Idioms

- **Types & Immutability**: `@JvmInline value class` (`TaskId`, `TaskTitle`) or immutable `data class` VOs (no raw `String`/`UUID`/`Long` in domain/ports); `val`, `sealed interface`/`sealed class`, `Instant` for Commands, Queries, Events. Entities as regular `class` (never `data class`) with `equals`/`hashCode` on Identity VO, no public `var`/setters, defensively copied read-only collections (`.toList()`/`.toSet()`/`.toMap()`).
- **Purity**: No `Instant.now()`/`LocalDate.now()`/`ZonedDateTime.now()`/`UUID.randomUUID()` in `domain` (pass `Clock`/timestamps/IDs). No reflection or Spring/Jackson/persistence annotations in `domain`/`ports`/`application`.
- **Nulls & Errors**: Non-null by default; `T?` only for optional lookups (no `Optional<T>`, no `!!`). Validate eagerly in `init` (`require(...)` or domain exceptions). Use `sealed` outcomes or unchecked `RuntimeException` subclasses; never swallow exceptions or broad `catch (e: Exception)` in `domain`/`ports`.
- **Idioms & Concurrency**: Exhaustive `when` without `else` over `sealed`/`enum class`; `java.time` only (no `Date`/`Calendar`); no wildcard imports (static test helpers excepted); explicit return types on public `domain`/`ports` APIs; KDoc only on public ports/non-obvious invariants. In `adapters` only: Virtual Threads (`Executors.newVirtualThreadPerTaskExecutor()`) and `ReentrantLock` (or approved Coroutines) over unmanaged pools or `synchronized` around blocking I/O.

## OpenAPI, Spring, Testing & JVM Container

- **OpenAPI & Spring**: Generate `kotlin-spring` (`interfaceOnly = true`) stubs from `<openapi-spec>` into `build/generated/openapi` (`src/main/kotlin`, `<base-package>.api`, `<base-package>.api.model`); controllers in `adapters/in/rest/`. `@SpringBootApplication` composition root at `<base-package>` (outside 4 layers) wiring `application`/`adapters.out` via `@Bean` (no `@Service`/`@Component`/`@Repository` in `domain`/`ports`/`application`/`adapters.out`; `adapters.in.rest` uses `@RestController` or `@Bean`, never both). `<base-package>.api..` & `org.springframework..` allowed only in `adapters.in.rest` and composition root. Config in `application.properties` (env/CLI overridable); `./gradlew bootRun` / `bootJar`.
- **Tests & ArchUnit**: `src/test/kotlin/<base-package-path>/` with `ports/in/<InboundPortName>Test.kt` (`InboundPortTestSupport.kt`), `adapters/in/rest/<ControllerName>Test.kt` (REST Assured + `@SpringBootTest(webEnvironment = RANDOM_PORT)`), `architecture/`, and approved `domain/.../*Test.kt` (pure Kotlin/JDK). JUnit 5 (`@Nested`, `@DisplayName`), AssertJ, Awaitility (never `Thread.sleep`); no Mockito/MockK. ArchUnit enforces `architecture.md` (allowing `kotlin..`/`org.jetbrains.annotations..` + `java..` in `domain`/`ports`/`application`; `adapters.out` free of `.api..`/`org.springframework..`) and `testing.md` (locations, `<InboundPortName>Test`/`<ControllerName>Test`, no direct domain behavior calls from `ports.in..`, never `allowEmptyShould(true)`).
- **Containerization**: Build `./gradlew bootJar --no-daemon` on `<build-image>`, copy `gradlew`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts` before `src/`, ignore `build/` and `.gradle/`, run `<runtime-image>` with `ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]`. Local: `./gradlew bootRun` + `docker compose up <db-service>`.
