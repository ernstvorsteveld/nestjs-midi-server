import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import * as ts from 'typescript';
import {
  ARCHITECTURAL_LAYERS,
  classifyAdaptersOutRole,
  classifyProjectPath,
  classifySubdomain,
  collectTsFiles,
  extractModuleReferences,
  extractSimpleTypeName,
  findDirectedCycles,
  formatViolation,
  GENERATED_OPENAPI_DTS_PATH,
  getLineNumber,
  getStaticPropertyName,
  hasExportModifier,
  isGlobalIdentifier,
  isNestJsPackage,
  type Layer,
  type ModuleReference,
  parseSourceFile,
  PROJECT_ROOT,
  resolveModuleReference,
  SRC_DIR,
  SUBDOMAIN_ROOTS,
  toPosixRelative,
} from './ts-module-graph';

const LEGACY_DIRECTORIES: ReadonlyArray<string> = [
  'src/port',
  'src/adapter',
  'src/domain/service',
  'src/util',
];

const REQUIRED_COMPOSITION_FILES: ReadonlyArray<string> = [
  'src/composition/tokens.ts',
  'src/composition/env.helpers.ts',
  'src/composition/shared-infrastructure.module.ts',
  'src/composition/light-control.wiring.ts',
  'src/composition/light-control.module.ts',
  'src/composition/midi-panel-feedback.wiring.ts',
  'src/composition/midi-panel-feedback.module.ts',
];

const REQUIRED_PURE_TS_WIRING_FILES: ReadonlyArray<string> = [
  'src/composition/light-control.wiring.ts',
  'src/composition/midi-panel-feedback.wiring.ts',
];

const APP_MODULE_PATH = 'src/app.module.ts';

const FORBIDDEN_APP_MODULE_DIRECT_PREFIXES: ReadonlyArray<string> = [
  'src/application/',
  'src/adapters/in/',
  'src/adapters/out/',
  'src/ports/',
  'src/domain/',
];

const REQUIRED_DDD_SUBPACKAGES: ReadonlyArray<string> = [
  'src/domain/model/shared',
  'src/domain/model/light-control',
  'src/domain/model/midi-panel-feedback',
  'src/domain/services/light-control',
  'src/ports/in/light-control',
  'src/ports/in/midi-panel-feedback',
  'src/ports/out/shared',
  'src/ports/out/light-control',
  'src/ports/out/midi-panel-feedback',
  'src/application/shared',
  'src/application/light-control',
  'src/application/midi-panel-feedback',
];

const CONSOLE_LOGGER_ADAPTER_PATH =
  'src/adapters/out/system/console-logger.adapter.ts';

describe('Hexagonal Architecture & Dependency Boundaries', () => {
  const allSrcFiles = collectTsFiles(SRC_DIR);
  const domainModelFiles = collectTsFiles(join(SRC_DIR, 'domain', 'model'));
  const domainServiceFiles = collectTsFiles(
    join(SRC_DIR, 'domain', 'services'),
  );
  const allDomainFiles = collectTsFiles(join(SRC_DIR, 'domain'));
  const portsInFiles = collectTsFiles(join(SRC_DIR, 'ports', 'in'));
  const portsOutFiles = collectTsFiles(join(SRC_DIR, 'ports', 'out'));
  const applicationFiles = collectTsFiles(join(SRC_DIR, 'application'));
  const adaptersInFiles = collectTsFiles(join(SRC_DIR, 'adapters', 'in'));
  const adaptersOutFiles = collectTsFiles(join(SRC_DIR, 'adapters', 'out'));

  describe('1. Cycle-Free 4-Layer Hexagonal Dependencies & Legacy Cleanup', () => {
    it('scans non-empty source files across every hexagonal layer and confirms no legacy directories remain', () => {
      expect(allSrcFiles.length).toBeGreaterThan(0);
      expect(domainModelFiles.length).toBeGreaterThan(0);
      expect(domainServiceFiles.length).toBeGreaterThan(0);
      expect(portsInFiles.length).toBeGreaterThan(0);
      expect(portsOutFiles.length).toBeGreaterThan(0);
      expect(applicationFiles.length).toBeGreaterThan(0);
      expect(adaptersInFiles.length).toBeGreaterThan(0);
      expect(adaptersOutFiles.length).toBeGreaterThan(0);

      const existingLegacyDirs = LEGACY_DIRECTORIES.filter((dir) =>
        existsSync(join(PROJECT_ROOT, dir)),
      );
      expect(existingLegacyDirs).toEqual([]);
    });

    it('enforces src/domain/model/** imports ONLY src/domain/model/**', () => {
      expect(domainModelFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];

      for (const filePath of domainModelFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category !== 'INTERNAL' ||
            target.layer !== 'DOMAIN_MODEL'
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'domain/model may import ONLY domain/model',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/domain/services/** imports ONLY src/domain/model/** or src/domain/services/**', () => {
      expect(domainServiceFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];
      const allowedLayers = new Set<Layer>(['DOMAIN_MODEL', 'DOMAIN_SERVICES']);

      for (const filePath of domainServiceFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category !== 'INTERNAL' ||
            !allowedLayers.has(target.layer)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'domain/services may import ONLY domain/model or domain/services',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/ports/in/** imports ONLY src/domain/model/** or src/ports/in/**', () => {
      expect(portsInFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];
      const allowedLayers = new Set<Layer>(['DOMAIN_MODEL', 'PORTS_IN']);

      for (const filePath of portsInFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category !== 'INTERNAL' ||
            !allowedLayers.has(target.layer)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'ports/in may import ONLY domain/model or ports/in',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/ports/out/** imports ONLY src/domain/model/** or src/ports/out/**', () => {
      expect(portsOutFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];
      const allowedLayers = new Set<Layer>(['DOMAIN_MODEL', 'PORTS_OUT']);

      for (const filePath of portsOutFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category !== 'INTERNAL' ||
            !allowedLayers.has(target.layer)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'ports/out may import ONLY domain/model or ports/out',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/application/** imports ONLY domain/model, domain/services, ports/in, ports/out, or application', () => {
      expect(applicationFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];
      const allowedLayers = new Set<Layer>([
        'DOMAIN_MODEL',
        'DOMAIN_SERVICES',
        'PORTS_IN',
        'PORTS_OUT',
        'APPLICATION',
      ]);

      for (const filePath of applicationFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category !== 'INTERNAL' ||
            !allowedLayers.has(target.layer)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'application may import ONLY domain/model, domain/services, ports/in, ports/out, or application',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/adapters/in/** never imports adapters/out, ports/out, application, domain/services, or composition root', () => {
      expect(adaptersInFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];
      const forbiddenLayers = new Set<Layer>([
        'ADAPTERS_OUT',
        'PORTS_OUT',
        'APPLICATION',
        'DOMAIN_SERVICES',
        'COMPOSITION_ROOT',
        'OTHER_SRC',
      ]);

      for (const filePath of adaptersInFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category === 'INTERNAL' &&
            forbiddenLayers.has(target.layer)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'adapters/in must never import adapters/out, ports/out, application, domain/services, or composition root',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/adapters/out/** never imports adapters/in, ports/in, application, domain/services, composition root, @nestjs/*, or generated/openapi/**', () => {
      expect(adaptersOutFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];
      const forbiddenLayers = new Set<Layer>([
        'ADAPTERS_IN',
        'PORTS_IN',
        'APPLICATION',
        'DOMAIN_SERVICES',
        'COMPOSITION_ROOT',
        'GENERATED_OPENAPI',
        'OTHER_SRC',
      ]);

      for (const filePath of adaptersOutFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category === 'INTERNAL' &&
            forbiddenLayers.has(target.layer)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'adapters/out must never import adapters/in, ports/in, application, domain/services, composition root, or generated/openapi',
              ),
            );
          } else if (
            target.category === 'THIRD_PARTY' &&
            isNestJsPackage(target.packageName)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'adapters/out must never import @nestjs/* packages',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('has zero circular module dependencies across src/ and zero inter-layer cycles', () => {
      expect(allSrcFiles.length).toBeGreaterThan(0);

      const moduleGraph = new Map<string, Set<string>>();
      const layerGraph = new Map<string, Set<string>>();

      for (const filePath of allSrcFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceLayer = classifyProjectPath(relativePath);
        const moduleEdges = new Set<string>();
        moduleGraph.set(relativePath, moduleEdges);

        if (
          ARCHITECTURAL_LAYERS.has(sourceLayer) &&
          !layerGraph.has(sourceLayer)
        ) {
          layerGraph.set(sourceLayer, new Set<string>());
        }

        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category === 'INTERNAL' &&
            target.resolvedPath.startsWith('src/')
          ) {
            moduleEdges.add(target.resolvedPath);
            if (
              ARCHITECTURAL_LAYERS.has(sourceLayer) &&
              ARCHITECTURAL_LAYERS.has(target.layer) &&
              sourceLayer !== target.layer
            ) {
              layerGraph.get(sourceLayer)?.add(target.layer);
            }
          }
        }
      }

      const moduleCycles = findDirectedCycles(moduleGraph).map((cycle) =>
        cycle.join(' -> '),
      );
      const layerCycles = findDirectedCycles(layerGraph).map((cycle) =>
        cycle.join(' -> '),
      );

      expect(moduleCycles).toEqual([]);
      expect(layerCycles).toEqual([]);
    });
  });

  describe('2. Modular Composition Root & Isolation', () => {
    it('enforces composition-root isolation: zero imports of src/app.module.ts, src/main.ts, or src/composition/** from any of the 4 layers (domain, ports, application, adapters)', () => {
      expect(classifyProjectPath('src/app.module.ts')).toBe('COMPOSITION_ROOT');
      expect(classifyProjectPath('src/main.ts')).toBe('COMPOSITION_ROOT');
      expect(classifyProjectPath('src/composition/tokens.ts')).toBe(
        'COMPOSITION_ROOT',
      );
      expect(
        classifyProjectPath('src/composition/light-control.wiring.ts'),
      ).toBe('COMPOSITION_ROOT');
      expect(
        classifyProjectPath('src/composition/midi-panel-feedback.wiring.ts'),
      ).toBe('COMPOSITION_ROOT');

      const fourLayerFiles = [
        ...allDomainFiles,
        ...portsInFiles,
        ...portsOutFiles,
        ...applicationFiles,
        ...adaptersInFiles,
        ...adaptersOutFiles,
      ];
      expect(fourLayerFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const filePath of fourLayerFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category === 'INTERNAL' &&
            target.layer === 'COMPOSITION_ROOT'
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'domain, ports, application, and adapters must never import composition root (src/app.module.ts, src/main.ts, or src/composition/**)',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('verifies required modular composition root files exist under src/composition/', () => {
      const missingFiles = REQUIRED_COMPOSITION_FILES.filter((relativePath) => {
        const absolutePath = join(PROJECT_ROOT, relativePath);
        return !existsSync(absolutePath) || !statSync(absolutePath).isFile();
      });

      expect(missingFiles).toEqual([]);
    });

    it('enforces pure-TS wiring builders (src/composition/*.wiring.ts) exist and contain zero @nestjs/* imports', () => {
      const discoveredWiringPaths = collectTsFiles(
        join(SRC_DIR, 'composition'),
      )
        .map((filePath) => toPosixRelative(filePath))
        .filter((relativePath) => relativePath.endsWith('.wiring.ts'));

      const wiringRelativePaths = Array.from(
        new Set([...REQUIRED_PURE_TS_WIRING_FILES, ...discoveredWiringPaths]),
      ).sort();

      expect(wiringRelativePaths.length).toBeGreaterThanOrEqual(
        REQUIRED_PURE_TS_WIRING_FILES.length,
      );

      const violations: string[] = [];

      for (const relativePath of wiringRelativePaths) {
        const absolutePath = join(PROJECT_ROOT, relativePath);
        if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
          violations.push(
            `${relativePath}: required pure-TS wiring builder does not exist`,
          );
          continue;
        }

        const sourceFile = parseSourceFile(absolutePath);
        const refs = extractModuleReferences(absolutePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(absolutePath, ref.specifier);
          if (
            target.category === 'THIRD_PARTY' &&
            isNestJsPackage(target.packageName)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                `${relativePath} must remain pure TypeScript with zero @nestjs/* imports`,
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces thin src/app.module.ts contains zero direct imports from src/domain/**, src/ports/**, src/application/**, or src/adapters/**', () => {
      const appModuleAbsolutePath = join(PROJECT_ROOT, APP_MODULE_PATH);
      expect(existsSync(appModuleAbsolutePath)).toBe(true);

      const sourceFile = parseSourceFile(appModuleAbsolutePath);
      const refs = extractModuleReferences(appModuleAbsolutePath, sourceFile);
      const violations: string[] = [];

      for (const ref of refs) {
        const target = resolveModuleReference(
          appModuleAbsolutePath,
          ref.specifier,
        );
        if (
          target.category === 'INTERNAL' &&
          FORBIDDEN_APP_MODULE_DIRECT_PREFIXES.some((prefix) =>
            target.resolvedPath.startsWith(prefix),
          )
        ) {
          violations.push(
            formatViolation(
              ref,
              target,
              'thin src/app.module.ts must delegate capability and adapter wiring to src/composition/ modules rather than directly importing domain/**, ports/**, application/**, or adapters/**',
            ),
          );
        }
      }

      expect(violations).toEqual([]);
    });
  });

  describe('3. Subdomain Module Boundaries (shared/ + <capability>/)', () => {
    const subdomainFiles = [
      ...domainModelFiles,
      ...domainServiceFiles,
      ...portsInFiles,
      ...portsOutFiles,
      ...applicationFiles,
    ];

    it('enforces non-empty shared/, light-control/, and midi-panel-feedback/ DDD subpackages across domain, ports, and application', () => {
      const emptySubpackages = REQUIRED_DDD_SUBPACKAGES.filter(
        (subpkg) => collectTsFiles(join(PROJECT_ROOT, subpkg)).length === 0,
      );

      expect(emptySubpackages).toEqual([]);
    });

    it('enforces zero flat catch-all files under domain/model/, domain/services/, ports/in/, ports/out/, or application/', () => {
      expect(subdomainFiles.length).toBeGreaterThan(0);

      const flatViolations: string[] = [];
      for (const filePath of subdomainFiles) {
        const relativePath = toPosixRelative(filePath);
        const subdomain = classifySubdomain(relativePath, SUBDOMAIN_ROOTS);
        if (subdomain?.kind === 'FLAT') {
          flatViolations.push(
            `${relativePath}: flat catch-all file outside allowed DDD subpackages (shared/ or <capability>/)`,
          );
        }
      }

      expect(flatViolations).toEqual([]);
    });

    it('enforces shared/ subpackages across domain, ports, and application never import any capability module or flat capability file', () => {
      const sharedFiles = subdomainFiles.filter((filePath) => {
        const subdomain = classifySubdomain(
          toPosixRelative(filePath),
          SUBDOMAIN_ROOTS,
        );
        return subdomain?.kind === 'SHARED';
      });
      expect(sharedFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const filePath of sharedFiles) {
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (target.category === 'INTERNAL') {
            const targetSubdomain = classifySubdomain(
              target.resolvedPath,
              SUBDOMAIN_ROOTS,
            );
            if (
              targetSubdomain === undefined ||
              targetSubdomain.kind !== 'SHARED'
            ) {
              violations.push(
                formatViolation(
                  ref,
                  target,
                  'shared/ must never import any capability module or flat capability file',
                ),
              );
            }
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces symmetric sibling capability isolation across all capability modules (including light-control/ and midi-panel-feedback/)', () => {
      const capabilityFilesByName = new Map<string, string[]>();

      for (const filePath of subdomainFiles) {
        const subdomain = classifySubdomain(
          toPosixRelative(filePath),
          SUBDOMAIN_ROOTS,
        );
        if (subdomain?.kind === 'CAPABILITY') {
          const files = capabilityFilesByName.get(subdomain.capability) ?? [];
          files.push(filePath);
          capabilityFilesByName.set(subdomain.capability, files);
        }
      }

      const discoveredCapabilities = Array.from(
        capabilityFilesByName.keys(),
      ).sort();
      expect(discoveredCapabilities).toEqual(
        expect.arrayContaining(['light-control', 'midi-panel-feedback']),
      );

      const violations: string[] = [];
      for (const [capability, files] of capabilityFilesByName) {
        for (const filePath of files) {
          const sourceFile = parseSourceFile(filePath);
          const refs = extractModuleReferences(filePath, sourceFile);
          for (const ref of refs) {
            const target = resolveModuleReference(filePath, ref.specifier);
            if (target.category === 'INTERNAL') {
              const targetSubdomain = classifySubdomain(
                target.resolvedPath,
                SUBDOMAIN_ROOTS,
              );
              if (targetSubdomain === undefined) {
                violations.push(
                  formatViolation(
                    ref,
                    target,
                    `${capability}/ may import ONLY shared/ or ${capability}/`,
                  ),
                );
              } else if (targetSubdomain.kind === 'FLAT') {
                violations.push(
                  formatViolation(
                    ref,
                    target,
                    `${capability}/ must never import flat capability files`,
                  ),
                );
              } else if (
                targetSubdomain.kind === 'CAPABILITY' &&
                targetSubdomain.capability !== capability
              ) {
                violations.push(
                  formatViolation(
                    ref,
                    target,
                    `${capability}/ must never import sibling capability '${targetSubdomain.capability}'`,
                  ),
                );
              }
            }
          }
        }
      }

      expect(violations).toEqual([]);
    });
  });

  describe('4. Ports/Out Purity', () => {
    it('enforces zero Symbol(...), Symbol.for(...), or unique symbol anywhere in src/ports/out/**', () => {
      expect(portsOutFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const filePath of portsOutFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const visit = (node: ts.Node): void => {
          if (ts.isCallExpression(node)) {
            const callee = node.expression;
            if (isGlobalIdentifier(callee, 'Symbol')) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} uses forbidden Symbol(...) in ports/out`,
              );
            } else if (
              (ts.isPropertyAccessExpression(callee) ||
                ts.isElementAccessExpression(callee)) &&
              isGlobalIdentifier(callee.expression, 'Symbol') &&
              getStaticPropertyName(callee) === 'for'
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} uses forbidden Symbol.for(...) in ports/out`,
              );
            }
          } else if (
            ts.isTypeOperatorNode(node) &&
            node.operator === ts.SyntaxKind.UniqueKeyword &&
            node.type.kind === ts.SyntaxKind.SymbolKeyword
          ) {
            violations.push(
              `${relativePath}:${getLineNumber(sourceFile, node)} declares forbidden unique symbol in ports/out`,
            );
          }

          ts.forEachChild(node, visit);
        };

        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });
  });


  describe('5. Adapters/Out Technical-Role Placement', () => {
    it('enforces every file under src/adapters/out/** resides inside a technical-role subpackage', () => {
      expect(adaptersOutFiles.length).toBeGreaterThan(0);

      const flatAdapterViolations: string[] = [];
      for (const filePath of adaptersOutFiles) {
        const relativePath = toPosixRelative(filePath);
        if (classifyAdaptersOutRole(relativePath) === undefined) {
          flatAdapterViolations.push(
            `${relativePath}: adapters/out file must reside inside a technical-role subpackage (e.g. config/, persistence/, events/, system/, hue/, midi/)`,
          );
        }
      }

      expect(flatAdapterViolations).toEqual([]);
    });

    it('enforces non-empty src/adapters/out/config/ and requires config loaders (*-config.adapter.ts / *ConfigAdapter) to reside in src/adapters/out/config/**', () => {
      const configAdapterFiles = collectTsFiles(
        join(SRC_DIR, 'adapters', 'out', 'config'),
      );
      const violations: string[] = [];

      if (configAdapterFiles.length === 0) {
        violations.push(
          'src/adapters/out/config/ must contain at least one config loader adapter',
        );
      }

      for (const filePath of adaptersOutFiles) {
        const relativePath = toPosixRelative(filePath);
        if (classifyAdaptersOutRole(relativePath) === 'config') {
          continue;
        }

        const fileName = basename(filePath);
        if (fileName.endsWith('-config.adapter.ts')) {
          violations.push(
            `${relativePath}: config loader file (*-config.adapter.ts) must reside under src/adapters/out/config/**`,
          );
        }

        const sourceFile = parseSourceFile(filePath);
        const visit = (node: ts.Node): void => {
          if (
            ts.isClassDeclaration(node) &&
            node.name !== undefined &&
            node.name.text.endsWith('ConfigAdapter')
          ) {
            violations.push(
              `${relativePath}:${getLineNumber(sourceFile, node)} class ${node.name.text} must reside under src/adapters/out/config/**`,
            );
          }
          ts.forEachChild(node, visit);
        };
        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/adapters/out/persistence/** contains strictly stateful repositories/stores (zero *-config.adapter.ts, *registry*.ts, *ConfigAdapter, or *Registry)', () => {
      const persistenceFiles = collectTsFiles(
        join(SRC_DIR, 'adapters', 'out', 'persistence'),
      );
      expect(persistenceFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const filePath of persistenceFiles) {
        const relativePath = toPosixRelative(filePath);

        const fileName = basename(filePath);
        if (fileName.endsWith('-config.adapter.ts')) {
          violations.push(
            `${relativePath}: config loader file (*-config.adapter.ts) must not reside in src/adapters/out/persistence/**`,
          );
        }
        if (/registry/i.test(fileName)) {
          violations.push(
            `${relativePath}: ephemeral registry file (*registry*.ts) must not reside in src/adapters/out/persistence/**`,
          );
        }

        const sourceFile = parseSourceFile(filePath);
        const visit = (node: ts.Node): void => {
          if (ts.isClassDeclaration(node) && node.name !== undefined) {
            if (node.name.text.endsWith('ConfigAdapter')) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} class ${node.name.text} is a config loader and must not reside in src/adapters/out/persistence/**`,
              );
            }
            if (node.name.text.endsWith('Registry')) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} class ${node.name.text} is an ephemeral registry and must not reside in src/adapters/out/persistence/**`,
              );
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });
  });

  describe('6. Domain & Logging Purity', () => {
    it('enforces src/domain/**/*.ts contains zero Date.now(), wall-clock new Date()/Date(), randomUUID(), process.env, console.*, or Node/third-party imports', () => {
      expect(allDomainFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];

      for (const filePath of allDomainFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (target.category !== 'INTERNAL') {
            violations.push(
              formatViolation(
                ref,
                target,
                'domain must not import I/O, Node stdlib, or third-party/framework modules',
              ),
            );
          }
        }

        const visit = (node: ts.Node): void => {
          if (
            ts.isPropertyAccessExpression(node) ||
            ts.isElementAccessExpression(node)
          ) {
            const propName = getStaticPropertyName(node);
            if (
              propName === 'now' &&
              isGlobalIdentifier(node.expression, 'Date')
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} uses forbidden Date.now()`,
              );
            }
            if (
              propName === 'env' &&
              isGlobalIdentifier(node.expression, 'process')
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} accesses forbidden process.env`,
              );
            }
            if (isGlobalIdentifier(node.expression, 'console')) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} uses forbidden console.${propName ?? '<computed>'} in domain`,
              );
            }
          }

          if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer !== undefined
          ) {
            if (isGlobalIdentifier(node.initializer, 'process')) {
              for (const element of node.name.elements) {
                const propName =
                  element.propertyName !== undefined
                    ? element.propertyName.getText(sourceFile)
                    : ts.isIdentifier(element.name)
                      ? element.name.text
                      : undefined;
                if (propName === 'env') {
                  violations.push(
                    `${relativePath}:${getLineNumber(sourceFile, node)} destructures forbidden process.env`,
                  );
                }
              }
            }
            if (isGlobalIdentifier(node.initializer, 'console')) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} destructures forbidden console in domain`,
              );
            }
          }

          if (ts.isNewExpression(node)) {
            if (
              isGlobalIdentifier(node.expression, 'Date') &&
              (node.arguments === undefined || node.arguments.length === 0)
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} calls forbidden zero-argument wall-clock new Date()`,
              );
            }
          }

          if (ts.isCallExpression(node)) {
            const callee = node.expression;
            if (isGlobalIdentifier(callee, 'Date')) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} calls forbidden wall-clock Date()`,
              );
            }
            if (ts.isIdentifier(callee) && callee.text === 'randomUUID') {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} calls forbidden randomUUID()`,
              );
            }
            if (
              (ts.isPropertyAccessExpression(callee) ||
                ts.isElementAccessExpression(callee)) &&
              getStaticPropertyName(callee) === 'randomUUID'
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} calls forbidden *.randomUUID()`,
              );
            }
          }

          ts.forEachChild(node, visit);
        };

        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });

    it('enforces zero decorators (e.g. @Injectable/@Inject) and zero @nestjs/* imports across domain, ports, and application', () => {
      const pureCoreFiles = [
        ...allDomainFiles,
        ...portsInFiles,
        ...portsOutFiles,
        ...applicationFiles,
      ];
      expect(pureCoreFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];

      for (const filePath of pureCoreFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const refs = extractModuleReferences(filePath, sourceFile);
        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category === 'THIRD_PARTY' &&
            isNestJsPackage(target.packageName)
          ) {
            violations.push(
              formatViolation(
                ref,
                target,
                'domain/ports/application must not import @nestjs/*',
              ),
            );
          }
        }

        const visit = (node: ts.Node): void => {
          if (ts.canHaveDecorators(node)) {
            const decorators = ts.getDecorators(node);
            if (decorators !== undefined && decorators.length > 0) {
              for (const decorator of decorators) {
                violations.push(
                  `${relativePath}:${getLineNumber(sourceFile, decorator)} uses forbidden decorator ${decorator.getText(sourceFile)}`,
                );
              }
            }
          }
          ts.forEachChild(node, visit);
        };

        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });

    it('enforces zero raw console.* calls in src/application/** or src/adapters/out/** outside src/adapters/out/system/console-logger.adapter.ts', () => {
      const scannedFiles = [...applicationFiles, ...adaptersOutFiles];
      expect(scannedFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];

      if (!existsSync(join(PROJECT_ROOT, CONSOLE_LOGGER_ADAPTER_PATH))) {
        violations.push(
          `${CONSOLE_LOGGER_ADAPTER_PATH}: required LoggerPort console adapter does not exist`,
        );
      }

      for (const filePath of scannedFiles) {
        const relativePath = toPosixRelative(filePath);
        if (relativePath === CONSOLE_LOGGER_ADAPTER_PATH) {
          continue;
        }

        const sourceFile = parseSourceFile(filePath);
        const visit = (node: ts.Node): void => {
          if (
            (ts.isPropertyAccessExpression(node) ||
              ts.isElementAccessExpression(node)) &&
            isGlobalIdentifier(node.expression, 'console')
          ) {
            const propName = getStaticPropertyName(node) ?? '<computed>';
            violations.push(
              `${relativePath}:${getLineNumber(sourceFile, node)} uses forbidden raw console.${propName} (inject LoggerPort instead)`,
            );
          }

          if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer !== undefined &&
            isGlobalIdentifier(node.initializer, 'console')
          ) {
            violations.push(
              `${relativePath}:${getLineNumber(sourceFile, node)} destructures forbidden raw console (inject LoggerPort instead)`,
            );
          }

          ts.forEachChild(node, visit);
        };
        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });
  });

  describe('7. Strict 1-to-1 Application Services per Inbound Port & Async Handlers', () => {
    it('verifies every ports/in *UseCase interface is implemented by exactly one dedicated application service class, no class implements multiple ports/in interfaces, and *AsyncHandler classes implement zero ports/in interfaces', () => {
      expect(portsInFiles.length).toBeGreaterThan(0);
      expect(applicationFiles.length).toBeGreaterThan(0);

      const useCaseInterfaces = new Set<string>();
      const allPortsInInterfaces = new Set<string>();

      for (const filePath of portsInFiles) {
        const sourceFile = parseSourceFile(filePath);
        const visit = (node: ts.Node): void => {
          if (ts.isInterfaceDeclaration(node) && hasExportModifier(node)) {
            allPortsInInterfaces.add(node.name.text);
            if (node.name.text.endsWith('UseCase')) {
              useCaseInterfaces.add(node.name.text);
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(sourceFile);
      }

      expect(useCaseInterfaces.size).toBeGreaterThan(0);

      const implementersByUseCase = new Map<string, string[]>();
      for (const useCaseName of useCaseInterfaces) {
        implementersByUseCase.set(useCaseName, []);
      }

      const multiPortClasses: string[] = [];
      const asyncHandlerViolations: string[] = [];
      let scannedApplicationClasses = 0;
      let scannedAsyncHandlers = 0;

      for (const filePath of applicationFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const visit = (node: ts.Node): void => {
          if (ts.isClassDeclaration(node) && node.name !== undefined) {
            scannedApplicationClasses += 1;
            const className = node.name.text;
            const implementedPortsIn: string[] = [];

            for (const clause of node.heritageClauses ?? []) {
              if (clause.token !== ts.SyntaxKind.ImplementsKeyword) {
                continue;
              }
              for (const exprWithTypeArgs of clause.types) {
                const implementedName = extractSimpleTypeName(
                  exprWithTypeArgs.expression,
                );
                if (allPortsInInterfaces.has(implementedName)) {
                  implementedPortsIn.push(implementedName);
                }
                const list = implementersByUseCase.get(implementedName);
                if (list !== undefined) {
                  list.push(`${className} (${relativePath})`);
                }
              }
            }

            if (implementedPortsIn.length > 1) {
              multiPortClasses.push(
                `${className} (${relativePath}) implements multiple ports/in interfaces: ${implementedPortsIn.join(', ')}`,
              );
            }

            if (className.endsWith('AsyncHandler')) {
              scannedAsyncHandlers += 1;
              if (implementedPortsIn.length > 0) {
                asyncHandlerViolations.push(
                  `${className} (${relativePath}) must not implement ports/in interfaces: ${implementedPortsIn.join(', ')}`,
                );
              }
            }
          }
          ts.forEachChild(node, visit);
        };

        visit(sourceFile);
      }

      expect(scannedApplicationClasses).toBeGreaterThan(0);
      expect(scannedAsyncHandlers).toBeGreaterThan(0);
      expect(multiPortClasses).toEqual([]);
      expect(asyncHandlerViolations).toEqual([]);

      const cardinalityViolations: string[] = [];
      for (const [useCaseName, implementers] of implementersByUseCase) {
        if (implementers.length !== 1) {
          cardinalityViolations.push(
            `${useCaseName} must have exactly 1 application class implementer, found ${implementers.length}: [${implementers.join(', ')}]`,
          );
        }
      }

      expect(cardinalityViolations).toEqual([]);
    });
  });

  describe('8. Build Entrypoint Preservation (OpenAPI Type-Only Contract)', () => {
    it('verifies generated/openapi/midi-server-api.d.ts exists outside src/ and is imported strictly via type-only imports inside src/adapters/in/rest/', () => {
      expect(existsSync(GENERATED_OPENAPI_DTS_PATH)).toBe(true);
      expect(
        readFileSync(GENERATED_OPENAPI_DTS_PATH, 'utf-8').trim().length,
      ).toBeGreaterThan(0);

      const relFromSrc = relative(SRC_DIR, GENERATED_OPENAPI_DTS_PATH)
        .split(sep)
        .join('/');
      expect(relFromSrc.startsWith('..')).toBe(true);

      expect(allSrcFiles.length).toBeGreaterThan(0);

      const restOpenApiImports: ModuleReference[] = [];
      const violations: string[] = [];

      for (const filePath of allSrcFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);
        const refs = extractModuleReferences(filePath, sourceFile);

        for (const ref of refs) {
          const target = resolveModuleReference(filePath, ref.specifier);
          if (
            target.category === 'INTERNAL' &&
            target.layer === 'GENERATED_OPENAPI'
          ) {
            if (!relativePath.startsWith('src/adapters/in/rest/')) {
              violations.push(
                formatViolation(
                  ref,
                  target,
                  'generated/openapi may be imported ONLY inside src/adapters/in/rest/',
                ),
              );
              continue;
            }

            if (
              !ref.isTypeOnly ||
              (ref.kind !== 'IMPORT_DECLARATION' && ref.kind !== 'IMPORT_TYPE')
            ) {
              violations.push(
                formatViolation(
                  ref,
                  target,
                  'generated/openapi must be imported strictly via type-only import (import type)',
                ),
              );
              continue;
            }

            restOpenApiImports.push(ref);
          }
        }
      }

      expect(restOpenApiImports.length).toBeGreaterThan(0);
      expect(violations).toEqual([]);
    });
  });
});
