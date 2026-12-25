import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import * as ts from 'typescript';

export type Layer =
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

export type DependencyKind =
  | 'IMPORT_DECLARATION'
  | 'EXPORT_DECLARATION'
  | 'IMPORT_EQUALS'
  | 'DYNAMIC_IMPORT'
  | 'REQUIRE_CALL'
  | 'IMPORT_TYPE';

export interface ModuleReference {
  readonly sourceFile: string;
  readonly specifier: string;
  readonly kind: DependencyKind;
  readonly isTypeOnly: boolean;
  readonly line: number;
}

export type ResolvedTarget =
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

export type SubdomainClassification =
  | { readonly kind: 'SHARED'; readonly root: string }
  | {
      readonly kind: 'CAPABILITY';
      readonly capability: string;
      readonly root: string;
    }
  | { readonly kind: 'FLAT'; readonly root: string };

export const PROJECT_ROOT = resolve(__dirname, '..', '..');
export const SRC_DIR = join(PROJECT_ROOT, 'src');
export const TEST_DIR = join(PROJECT_ROOT, 'test');
export const GENERATED_OPENAPI_DTS_PATH = join(
  PROJECT_ROOT,
  'generated',
  'openapi',
  'midi-server-api.d.ts',
);

export const ARCHITECTURAL_LAYERS: ReadonlySet<Layer> = new Set<Layer>([
  'DOMAIN_MODEL',
  'DOMAIN_SERVICES',
  'PORTS_IN',
  'PORTS_OUT',
  'APPLICATION',
  'ADAPTERS_IN',
  'ADAPTERS_OUT',
]);

export const DOMAIN_AND_PORTS_ROOTS: ReadonlyArray<string> = [
  'src/domain/model/',
  'src/domain/services/',
  'src/ports/in/',
  'src/ports/out/',
];

export const SUBDOMAIN_ROOTS: ReadonlyArray<string> = [
  ...DOMAIN_AND_PORTS_ROOTS,
  'src/application/',
];

const ADAPTERS_OUT_ROOT = 'src/adapters/out/';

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

export function toPosixRelative(absolutePath: string): string {
  return relative(PROJECT_ROOT, absolutePath).split(sep).join('/');
}

export function collectFiles(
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

export function collectTsFiles(dirPath: string): ReadonlyArray<string> {
  return collectFiles(dirPath, (filePath) => filePath.endsWith('.ts'));
}

export function parseSourceFile(filePath: string): ts.SourceFile {
  const content = readFileSync(filePath, 'utf-8');
  return ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

export function getLineNumber(
  sourceFile: ts.SourceFile,
  node: ts.Node,
): number {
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

export function extractModuleReferences(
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

export function classifyProjectPath(posixPath: string): Layer {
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
  if (
    posixPath === 'src/app.module.ts' ||
    posixPath === 'src/main.ts' ||
    posixPath.startsWith('src/composition/')
  ) {
    return 'COMPOSITION_ROOT';
  }
  if (posixPath.startsWith('generated/openapi/')) {
    return 'GENERATED_OPENAPI';
  }
  return 'OTHER_SRC';
}

export function classifySubdomain(
  posixPath: string,
  roots: ReadonlyArray<string>,
): SubdomainClassification | undefined {
  for (const root of roots) {
    if (!posixPath.startsWith(root)) {
      continue;
    }
    const remainder = posixPath.slice(root.length);
    const segments = remainder.split('/');
    if (segments.length <= 1) {
      return { kind: 'FLAT', root };
    }
    const firstSegment = segments[0];
    if (firstSegment === 'shared') {
      return { kind: 'SHARED', root };
    }
    return {
      kind: 'CAPABILITY',
      capability: firstSegment,
      root,
    };
  }
  return undefined;
}

export function classifyDomainOrPortSubdomain(
  posixPath: string,
): SubdomainClassification | undefined {
  return classifySubdomain(posixPath, DOMAIN_AND_PORTS_ROOTS);
}

export function classifyAdaptersOutRole(posixPath: string): string | undefined {
  if (!posixPath.startsWith(ADAPTERS_OUT_ROOT)) {
    return undefined;
  }
  const remainder = posixPath.slice(ADAPTERS_OUT_ROOT.length);
  const segments = remainder.split('/');
  if (segments.length <= 1) {
    return undefined;
  }
  return segments[0];
}

export function resolveModuleReference(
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

export function findDirectedCycles(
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

export function isGlobalIdentifier(node: ts.Expression, name: string): boolean {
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

export function getStaticPropertyName(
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

export function isNestJsPackage(packageName: string): boolean {
  return packageName === '@nestjs' || packageName.startsWith('@nestjs/');
}

export function formatViolation(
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

export function hasExportModifier(node: ts.Node): boolean {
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

export function extractSimpleTypeName(expression: ts.Expression): string {
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.name.text;
  }
  return expression.getText();
}
