import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import * as ts from 'typescript';

type Layer =
  | 'DOMAIN_MODEL'
  | 'DOMAIN_SERVICES'
  | 'PORTS_IN'
  | 'PORTS_OUT'
  | 'APPLICATION'
  | 'ADAPTERS_IN'
  | 'ADAPTERS_OUT'
  | 'COMPOSITION_ROOT'
  | 'GENERATED_OPENAPI'
  | 'OTHER_SRC';

type DependencyKind =
  | 'IMPORT_DECLARATION'
  | 'EXPORT_DECLARATION'
  | 'IMPORT_EQUALS'
  | 'DYNAMIC_IMPORT'
  | 'REQUIRE_CALL'
  | 'IMPORT_TYPE';

interface ModuleReference {
  readonly sourceFile: string;
  readonly specifier: string;
  readonly kind: DependencyKind;
  readonly isTypeOnly: boolean;
  readonly line: number;
}

type ResolvedTarget =
  | {
      readonly category: 'INTERNAL';
      readonly layer: Layer;
      readonly resolvedPath: string;
    }
  | {
      readonly category: 'NODE_STDLIB';
      readonly packageName: string;
    }
  | {
      readonly category: 'THIRD_PARTY';
      readonly packageName: string;
    };

const PROJECT_ROOT = resolve(__dirname, '..', '..');
const SRC_DIR = join(PROJECT_ROOT, 'src');
const TEST_DIR = join(PROJECT_ROOT, 'test');
const GENERATED_OPENAPI_DTS_PATH = join(
  PROJECT_ROOT,
  'generated',
  'openapi',
  'midi-server-api.d.ts',
);

const LEGACY_DIRECTORIES: ReadonlyArray<string> = [
  'src/port',
  'src/adapter',
  'src/domain/service',
  'src/util',
];

const FORBIDDEN_JEST_MOCK_APIS: ReadonlySet<string> = new Set([
  'mock',
  'doMock',
  'spyOn',
  'fn',
]);

const FORBIDDEN_DOMAIN_BEHAVIOR_METHODS: ReadonlySet<string> = new Set([
  'determineNextLightState',
  'toggle',
  'markProcessed',
  'markFailed',
  'isPending',
  'isTriggering',
  'findMappingByButtonId',
  'resolveTriggeringButtonId',
  'calculateAdjustedIntensity',
  'recordLightToggled',
  'hasSelection',
  'findIntensityDirectionByButtonId',
  'findLightById',
  'containsButtonId',
  'findDirectionByButtonId',
  'resolveVelocityForLightState',
  'isEnabled',
  'computeExpiration',
  'matchesDeviceName',
]);

const ARCHITECTURAL_LAYERS: ReadonlySet<Layer> = new Set<Layer>([
  'DOMAIN_MODEL',
  'DOMAIN_SERVICES',
  'PORTS_IN',
  'PORTS_OUT',
  'APPLICATION',
  'ADAPTERS_IN',
  'ADAPTERS_OUT',
]);

const NODE_BUILTIN_MODULES: ReadonlySet<string> = (() => {
  const names = new Set<string>();
  for (const mod of builtinModules) {
    names.add(mod);
    if (mod.startsWith('node:')) {
      names.add(mod.slice('node:'.length));
    } else {
      names.add(`node:${mod}`);
    }
  }
  return names;
})();

function toPosixRelative(absolutePath: string): string {
  return relative(PROJECT_ROOT, absolutePath).split(sep).join('/');
}

function collectFiles(
  dirPath: string,
  predicate: (filePath: string) => boolean,
): ReadonlyArray<string> {
  if (!existsSync(dirPath)) {
    return [];
  }

  const results: string[] = [];
  const entries = readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      results.push(...collectFiles(fullPath, predicate));
    } else if (entry.isFile() && predicate(fullPath)) {
      results.push(fullPath);
    }
  }

  return results.sort();
}

function collectTsFiles(dirPath: string): ReadonlyArray<string> {
  return collectFiles(dirPath, (filePath) => filePath.endsWith('.ts'));
}

function parseSourceFile(filePath: string): ts.SourceFile {
  const content = readFileSync(filePath, 'utf-8');
  return ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

function getLineNumber(sourceFile: ts.SourceFile, node: ts.Node): number {
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  );
}

function isImportDeclarationTypeOnly(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (clause === undefined) {
    return false;
  }
  if (clause.isTypeOnly) {
    return true;
  }
  if (clause.name !== undefined) {
    return false;
  }
  if (
    clause.namedBindings !== undefined &&
    ts.isNamedImports(clause.namedBindings)
  ) {
    return (
      clause.namedBindings.elements.length > 0 &&
      clause.namedBindings.elements.every((element) => element.isTypeOnly)
    );
  }
  return false;
}

function isExportDeclarationTypeOnly(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) {
    return true;
  }
  if (
    node.exportClause !== undefined &&
    ts.isNamedExports(node.exportClause)
  ) {
    return (
      node.exportClause.elements.length > 0 &&
      node.exportClause.elements.every((element) => element.isTypeOnly)
    );
  }
  return false;
}

function extractModuleReferences(
  filePath: string,
  sourceFile: ts.SourceFile,
): ReadonlyArray<ModuleReference> {
  const references: ModuleReference[] = [];
  const relativeSourceFile = toPosixRelative(filePath);

  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      references.push({
        sourceFile: relativeSourceFile,
        specifier: node.moduleSpecifier.text,
        kind: 'IMPORT_DECLARATION',
        isTypeOnly: isImportDeclarationTypeOnly(node),
        line: getLineNumber(sourceFile, node),
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      references.push({
        sourceFile: relativeSourceFile,
        specifier: node.moduleSpecifier.text,
        kind: 'EXPORT_DECLARATION',
        isTypeOnly: isExportDeclarationTypeOnly(node),
        line: getLineNumber(sourceFile, node),
      });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      references.push({
        sourceFile: relativeSourceFile,
        specifier: node.moduleReference.expression.text,
        kind: 'IMPORT_EQUALS',
        isTypeOnly: node.isTypeOnly,
        line: getLineNumber(sourceFile, node),
      });
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const firstArg = node.arguments[0];
        const specifier =
          firstArg !== undefined && ts.isStringLiteralLike(firstArg)
            ? firstArg.text
            : '<dynamic-import>';
        references.push({
          sourceFile: relativeSourceFile,
          specifier,
          kind: 'DYNAMIC_IMPORT',
          isTypeOnly: false,
          line: getLineNumber(sourceFile, node),
        });
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require'
      ) {
        const firstArg = node.arguments[0];
        const specifier =
          firstArg !== undefined && ts.isStringLiteralLike(firstArg)
            ? firstArg.text
            : '<dynamic-require>';
        references.push({
          sourceFile: relativeSourceFile,
          specifier,
          kind: 'REQUIRE_CALL',
          isTypeOnly: false,
          line: getLineNumber(sourceFile, node),
        });
      }
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      references.push({
        sourceFile: relativeSourceFile,
        specifier: node.argument.literal.text,
        kind: 'IMPORT_TYPE',
        isTypeOnly: true,
        line: getLineNumber(sourceFile, node),
      });
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return references;
}

function resolveExistingFile(basePath: string): string {
  const candidates: string[] = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.d.ts`,
    join(basePath, 'index.ts'),
    join(basePath, 'index.d.ts'),
  ];

  if (/\.(m|c)?js$/i.test(basePath)) {
    const withoutJs = basePath.replace(/\.(m|c)?js$/i, '');
    candidates.push(`${withoutJs}.ts`, `${withoutJs}.d.ts`);
  }

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return `${basePath}.ts`;
}

function classifyProjectPath(posixPath: string): Layer {
  if (posixPath.startsWith('src/domain/model/')) {
    return 'DOMAIN_MODEL';
  }
  if (posixPath.startsWith('src/domain/services/')) {
    return 'DOMAIN_SERVICES';
  }
  if (posixPath.startsWith('src/ports/in/')) {
    return 'PORTS_IN';
  }
  if (posixPath.startsWith('src/ports/out/')) {
    return 'PORTS_OUT';
  }
  if (posixPath.startsWith('src/application/')) {
    return 'APPLICATION';
  }
  if (posixPath.startsWith('src/adapters/in/')) {
    return 'ADAPTERS_IN';
  }
  if (posixPath.startsWith('src/adapters/out/')) {
    return 'ADAPTERS_OUT';
  }
  if (posixPath === 'src/app.module.ts' || posixPath === 'src/main.ts') {
    return 'COMPOSITION_ROOT';
  }
  if (posixPath.startsWith('generated/openapi/')) {
    return 'GENERATED_OPENAPI';
  }
  return 'OTHER_SRC';
}

function resolveModuleReference(
  sourceFileAbsolutePath: string,
  specifier: string,
): ResolvedTarget {
  if (NODE_BUILTIN_MODULES.has(specifier) || specifier.startsWith('node:')) {
    return {
      category: 'NODE_STDLIB',
      packageName: specifier,
    };
  }

  if (specifier.startsWith('.')) {
    const resolvedAbsolute = resolveExistingFile(
      resolve(dirname(sourceFileAbsolutePath), specifier),
    );
    const posixPath = toPosixRelative(resolvedAbsolute);
    return {
      category: 'INTERNAL',
      layer: classifyProjectPath(posixPath),
      resolvedPath: posixPath,
    };
  }

  if (specifier.startsWith('src/') || specifier.startsWith('generated/')) {
    const resolvedAbsolute = resolveExistingFile(join(PROJECT_ROOT, specifier));
    const posixPath = toPosixRelative(resolvedAbsolute);
    return {
      category: 'INTERNAL',
      layer: classifyProjectPath(posixPath),
      resolvedPath: posixPath,
    };
  }

  return {
    category: 'THIRD_PARTY',
    packageName: specifier,
  };
}

function findDirectedCycles(
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlyArray<ReadonlyArray<string>> {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;

  const color = new Map<string, number>();
  const stack: string[] = [];
  const cycles: ReadonlyArray<string>[] = [];

  const dfs = (node: string): void => {
    color.set(node, GRAY);
    stack.push(node);

    const neighbors = adjacency.get(node);
    if (neighbors !== undefined) {
      for (const neighbor of neighbors) {
        const neighborColor = color.get(neighbor) ?? WHITE;
        if (neighborColor === GRAY) {
          const cycleStart = stack.indexOf(neighbor);
          if (cycleStart !== -1) {
            cycles.push([...stack.slice(cycleStart), neighbor]);
          }
        } else if (neighborColor === WHITE) {
          dfs(neighbor);
        }
      }
    }

    stack.pop();
    color.set(node, BLACK);
  };

  for (const node of adjacency.keys()) {
    if ((color.get(node) ?? WHITE) === WHITE) {
      dfs(node);
    }
  }

  return cycles;
}

function isGlobalIdentifier(node: ts.Expression, name: string): boolean {
  if (ts.isIdentifier(node) && node.text === name) {
    return true;
  }
  if (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    (node.expression.text === 'globalThis' ||
      node.expression.text === 'global') &&
    node.name.text === name
  ) {
    return true;
  }
  return false;
}

function getStaticPropertyName(
  node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  if (
    node.argumentExpression !== undefined &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

function isNestJsPackage(packageName: string): boolean {
  return packageName === '@nestjs' || packageName.startsWith('@nestjs/');
}

function formatViolation(
  ref: ModuleReference,
  target: ResolvedTarget,
  reason: string,
): string {
  const targetDesc =
    target.category === 'INTERNAL'
      ? `${target.layer} (${target.resolvedPath})`
      : `${target.category} (${target.packageName})`;
  return `${ref.sourceFile}:${ref.line} -> '${ref.specifier}' [${targetDesc}]: ${reason}`;
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) {
    return false;
  }
  const modifiers = ts.getModifiers(node);
  return (
    modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    ) ?? false
  );
}

function extractSimpleTypeName(expression: ts.Expression): string {
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.name.text;
  }
  return expression.getText();
}

describe('Hexagonal Architecture & Testing Conventions', () => {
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

  const allTestSpecFiles = collectFiles(TEST_DIR, (filePath) =>
    filePath.endsWith('.spec.ts'),
  );
  const portsInTestFiles = collectFiles(
    join(TEST_DIR, 'ports', 'in'),
    (filePath) => filePath.endsWith('.spec.ts'),
  );

  describe('1. Cycle-Free 4-Layer Hexagonal Dependencies', () => {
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

    it('enforces src/domain/model/** imports ONLY src/domain/model/** (zero external, node:*, @nestjs/*, generated/openapi, or other layer imports)', () => {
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
                'adapters/in must never import adapters/out, ports/out, application, or domain/services',
              ),
            );
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces src/adapters/out/** never imports adapters/in, ports/in, application, domain/services, @nestjs/*, or generated/openapi/**', () => {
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
                'adapters/out must never import adapters/in, ports/in, application, domain/services, or generated/openapi',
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

        if (ARCHITECTURAL_LAYERS.has(sourceLayer) && !layerGraph.has(sourceLayer)) {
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

  describe('2. Domain & Core Layer Purity', () => {
    it('enforces src/domain/**/*.ts contains zero Date.now(), zero wall-clock new Date()/Date(), zero randomUUID(), zero process.env, and zero I/O or framework imports', () => {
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
          }

          if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer !== undefined &&
            isGlobalIdentifier(node.initializer, 'process')
          ) {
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
  });

  describe('3. 1-to-1 Application Services per Inbound Port', () => {
    it('verifies every ports/in *UseCase interface is implemented by exactly one dedicated application service class, and no class implements multiple ports/in interfaces', () => {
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

  describe('4. Inbound-Boundary Testing Conventions', () => {
    it('ensures every src/ports/in/*.use-case.ts has a matching behavioral test file in test/ports/in/<basename>.spec.ts', () => {
      const useCaseFiles = portsInFiles.filter((filePath) =>
        filePath.endsWith('.use-case.ts'),
      );
      expect(useCaseFiles.length).toBeGreaterThan(0);

      const missingTests: string[] = [];
      for (const useCaseFile of useCaseFiles) {
        const base = basename(useCaseFile, '.ts');
        const expectedTestPath = join(TEST_DIR, 'ports', 'in', `${base}.spec.ts`);
        if (!existsSync(expectedTestPath)) {
          missingTests.push(
            `${toPosixRelative(useCaseFile)} -> missing ${toPosixRelative(expectedTestPath)}`,
          );
        }
      }

      expect(missingTests).toEqual([]);
    });

    it('ensures zero *.spec.ts files inside src/ and zero isolated unit tests under test/application/, test/adapters/out/, or test/domain/', () => {
      const srcSpecFiles = collectFiles(SRC_DIR, (filePath) =>
        filePath.endsWith('.spec.ts'),
      ).map(toPosixRelative);

      const forbiddenTestDirs = [
        join(TEST_DIR, 'application'),
        join(TEST_DIR, 'adapters', 'out'),
        join(TEST_DIR, 'domain'),
      ];
      const isolatedUnitTestFiles = forbiddenTestDirs
        .flatMap((dir) =>
          collectFiles(
            dir,
            (filePath) =>
              filePath.endsWith('.spec.ts') || filePath.endsWith('.test.ts'),
          ),
        )
        .map(toPosixRelative);

      expect(srcSpecFiles).toEqual([]);
      expect(isolatedUnitTestFiles).toEqual([]);
    });

    it('enforces zero jest.mock, jest.doMock, jest.spyOn, or jest.fn usage across test/**/*.spec.ts', () => {
      expect(allTestSpecFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];

      for (const filePath of allTestSpecFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const visit = (node: ts.Node): void => {
          if (
            (ts.isPropertyAccessExpression(node) ||
              ts.isElementAccessExpression(node)) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'jest'
          ) {
            const propName = getStaticPropertyName(node);
            if (propName !== undefined && FORBIDDEN_JEST_MOCK_APIS.has(propName)) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} uses forbidden jest.${propName}`,
              );
            }
          }
          ts.forEachChild(node, visit);
        };

        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });

    it('enforces zero direct domain behavior, transition, or evaluation method calls in test/ports/in/*.spec.ts', () => {
      expect(portsInTestFiles.length).toBeGreaterThan(0);
      const violations: string[] = [];

      for (const filePath of portsInTestFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const visit = (node: ts.Node): void => {
          if (ts.isCallExpression(node)) {
            const callee = node.expression;
            if (
              ts.isPropertyAccessExpression(callee) ||
              ts.isElementAccessExpression(callee)
            ) {
              const methodName = getStaticPropertyName(callee);
              if (
                methodName !== undefined &&
                FORBIDDEN_DOMAIN_BEHAVIOR_METHODS.has(methodName)
              ) {
                violations.push(
                  `${relativePath}:${getLineNumber(sourceFile, node)} directly calls forbidden domain method .${methodName}(...)`,
                );
              }
            } else if (
              ts.isIdentifier(callee) &&
              FORBIDDEN_DOMAIN_BEHAVIOR_METHODS.has(callee.text)
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} directly calls forbidden domain function ${callee.text}(...)`,
              );
            }
          }
          ts.forEachChild(node, visit);
        };

        visit(sourceFile);
      }

      expect(violations).toEqual([]);
    });

    it('enforces zero fixed setTimeout calls directly inside test/**/*.spec.ts (polling helper lives in inbound-port-test-support.ts)', () => {
      expect(allTestSpecFiles.length).toBeGreaterThan(0);

      const supportPath = join(
        TEST_DIR,
        'ports',
        'in',
        'inbound-port-test-support.ts',
      );
      expect(existsSync(supportPath)).toBe(true);
      const supportSource = parseSourceFile(supportPath);
      let exportsWaitForCondition = false;
      ts.forEachChild(supportSource, (node) => {
        if (
          ts.isFunctionDeclaration(node) &&
          hasExportModifier(node) &&
          node.name?.text === 'waitForCondition'
        ) {
          exportsWaitForCondition = true;
        }
      });
      expect(exportsWaitForCondition).toBe(true);

      const violations: string[] = [];
      for (const filePath of allTestSpecFiles) {
        const relativePath = toPosixRelative(filePath);
        const sourceFile = parseSourceFile(filePath);

        const visit = (node: ts.Node): void => {
          if (ts.isCallExpression(node)) {
            const callee = node.expression;
            if (
              (ts.isIdentifier(callee) && callee.text === 'setTimeout') ||
              ((ts.isPropertyAccessExpression(callee) ||
                ts.isElementAccessExpression(callee)) &&
                getStaticPropertyName(callee) === 'setTimeout')
            ) {
              violations.push(
                `${relativePath}:${getLineNumber(sourceFile, node)} calls forbidden setTimeout directly in a spec file`,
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

  describe('5. Build Entrypoint Preservation (OpenAPI Type-Only Contract)', () => {
    it('verifies generated/openapi/midi-server-api.d.ts exists outside src/ and is imported strictly via type-only imports inside src/adapters/in/rest/', () => {
      expect(existsSync(GENERATED_OPENAPI_DTS_PATH)).toBe(true);
      expect(readFileSync(GENERATED_OPENAPI_DTS_PATH, 'utf-8').trim().length).toBeGreaterThan(
        0,
      );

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
