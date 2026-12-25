# Directory & Package Organization: Root Cause & Prevention (Point 1)

Follow-up analysis to [code-organization-review.md](./code-organization-review.md) focusing on **Point 1: Flat Layer Directories Instead of Capability / Subdomain Grouping**.

---

## 1. Why Was This Not Done From the Beginning?

Five concrete factors in the repository's rules, templates, and incremental history led to flat layer directories:

1. **Rules and templates specify only the 4 technical layers and tactical DDD, omitting DDD Modules and adapter sub-categories.**
   - `.agents/rules/ddd.md` covers tactical DDD (Aggregates, Entities, VOs, Domain Services, Events, Factories, Policies, Repositories) but omits **Strategic DDD / Modules** (grouping domain concepts into cohesive capability/subdomain modules and a minimal shared kernel).
   - `.agents/rules/architecture.md`, `.agents/rules/typescript-nestjs.md`, and `.agents/skills/kiro-sdd/resources/design-template.md` define `domain/model`, `domain/services`, `ports/in`, `ports/out`, `application`, `adapters/in`, and `adapters/out` with no guidance on mapping DDD modules into those layers or separating `adapters/out/config` from `adapters/out/persistence`.
   - The Architect followed the rules and template literally.
2. **Organic incremental growth across three waves of scope.**
   - **Wave 1 (`light-control` toggle)**: ~12 files in `domain/model/` and 4 use cases—flat folders looked small and clean, and placing JSON config files in `adapters/out/persistence/` seemed convenient.
   - **Wave 2 (`light-control` intensity + Active Light)**: Added ~16 more files to `domain/model/` and dropped `env-intensity-control-config.adapter.ts` into the existing `adapters/out/persistence/` bucket to match Wave 1.
   - **Wave 3 (`midi-panel-feedback`)**: Introduced a second capability (`.kiro/specs/midi-panel-feedback/design.md`), appending its models into the same flat `domain/model/` (reaching 38 files) and placing `env-panel-led-config.adapter.ts` and `in-memory-midi-self-echo-registry.ts` in `adapters/out/persistence/` following existing precedent.
3. **"Strict scope" and minimal-diff habits discouraged reorganizing existing files.**
   - `.agents/rules/workflow.md` forbids unsolicited changes outside the active capability.
   - When Waves 2 and 3 were designed, the Architect optimized for leaving Wave 1 file paths untouched rather than proposing a directory restructure.
4. **The Critic gate and architecture tests only check *inter-layer* rules, not *intra-layer* cohesion.**
   - `.agents/skills/spec-orchestrator/resources/review-template.md` and `test/architecture/architecture.spec.ts` validate cycle-free dependencies across layers (`domain/model` -> `ports` -> `application` -> `adapters`), which pass regardless of how many flat files accumulate in one directory or whether config adapters are placed inside `persistence/`.
5. **Isolated capability-scoped workers optimize locally per spec.**
   - Because workers start fresh with zero shared chat history and focus on one capability at a time, each phase fits into the existing tree without stepping back to audit whole-repo ergonomics.

---

## 2. How to Prevent Getting Into This Situation Again

Putting structural guardrails into rules, templates, and automated architecture tests prevents drift automatically instead of relying on manual discipline:

### 2.1 Codify Domain Modules in `ddd.md` and Layer/Adapter Mapping in `architecture.md`

Keep rule responsibilities cleanly separated (`project.md` remains strictly for project-specific coordinates, versions, paths, runtime config, and approved dependencies—not domain-structuring rules):

- **`.agents/rules/ddd.md` — Domain Modules & Subdomains (Strategic DDD)**:
  - Group domain concepts into cohesive, capability-aligned DDD modules (with a minimal shared kernel for genuinely cross-cutting primitives like `CommandId`/`ButtonId`) rather than a single flat model package.
  - Keep sibling modules decoupled, communicating via Domain Events or typed Identity VOs rather than reaching into another module's internals.
- **`.agents/rules/architecture.md` (and stack rules) — Hexagonal Layer & Adapter Mapping**:
  - Specify how DDD modules map onto the 4 hexagonal layers and enforce cross-module boundaries in architecture tests.
  - Separate outbound adapter roles cleanly under `adapters/out/`:
    - `config/`: environment and static file configuration readers
    - `persistence/`: stateful repositories and command stores only
    - `midi/`: MIDI hardware I/O and ephemeral MIDI runtime registries (such as self-echo tracking)
    - `events/`, `hue/`, `system/`: messaging, external clients, and system utilities

Two candidate package layouts to choose between when codifying the mapping in `.agents/rules/architecture.md`:

- **Option A — DDD modules inside each hexagonal layer** *(preserves the existing 4-layer root)*:
  - `src/domain/model/{shared,light-control,panel-feedback}/`
  - `src/ports/{in,out}/{shared,light-control,panel-feedback}/`
  - `src/application/{light-control,panel-feedback}/`
  - `src/adapters/out/{config,persistence,events,hue,midi,system}/`
- **Option B — Top-level capability / bounded-context modules** *(vertical slices)*:
  - `src/shared/...`
  - `src/light-control/{domain,ports,application,adapters}/`
  - `src/panel-feedback/{domain,ports,application,adapters}/`
  - Higher locality per capability, but a larger departure from `.agents/rules/typescript-nestjs.md` and `test/architecture/architecture.spec.ts`.

### 2.2 Require Explicit Package Placement in Phase 2 Designs & Critic Audits

- **Design template** (`.agents/skills/kiro-sdd/resources/design-template.md`): Require `design.md` to declare the target subdomain/capability folder and outbound adapter category for every new file, and explicitly evaluate whether growth warrants splitting a folder.
- **Critic checklist** (`.agents/skills/spec-orchestrator/resources/review-template.md` and `.agents/agents/critic-validator.md`): Add a **Package & Directory Cohesion** gate so misclassified adapters (such as config readers in `persistence/`) or flat dumping grounds fail Phase 2 static review.

### 2.3 Automate Structural Guardrails in `test/architecture/architecture.spec.ts`

- **No root-level dumping**: Require files in `src/domain/model/`, `src/ports/`, and `src/application/` to reside inside an approved subdomain folder (and/or enforce a maximum file count per directory, e.g., <= 15 files).
- **Cross-subdomain dependency boundaries**: Enforce that `shared/` never imports capability-specific folders, and that sibling capabilities (e.g., `panel-feedback` vs. `light-control`) interact only through `shared/` and published domain events rather than internal implementation details.
- **Adapter category placement**: Enforce naming-to-directory alignment in `src/adapters/out/` (for example, `*-config.adapter.ts` must live under `src/adapters/out/config/`, not `src/adapters/out/persistence/`).

### 2.4 Explicitly Permit Planned Structural Tidying at Phase 2

- Update `.agents/agents/architect.md` so that when a new capability or major extension causes an existing folder or adapter category to blur, the Architect is expected to propose a scoped reorganization step in `design.md` for user approval rather than appending to an overcrowded flat directory.

> **Note on governance**: Editing `.agents/` rules, agent definitions, or skill templates requires explicit user permission per `.agents/rules/safety.md`.
