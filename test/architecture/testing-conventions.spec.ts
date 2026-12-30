import { existsSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import * as ts from 'typescript';
import {
  collectFiles,
  collectTsFiles,
  getLineNumber,
  getStaticPropertyName,
  hasExportModifier,
  parseSourceFile,
  SRC_DIR,
  TEST_DIR,
  toPosixRelative,
} from './ts-module-graph';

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
  'recordSynchronizedLightStates',
  'resolveObservedLightState',
  'hasSelection',
  'findIntensityDirectionByButtonId',
  'findLightById',
  'containsButtonId',
  'findDirectionByButtonId',
  'resolveVelocityForLightState',
  'isEnabled',
  'computeExpiration',
  'matchesDeviceName',
  'opposite',
  'planLightIntensityRamp',
  'recordHoldToDimTurnOn',
  'classifyInput',
]);

function exportsIdentifier(
  sourceFile: ts.SourceFile,
  identifierName: string,
): boolean {
  let found = false;

  ts.forEachChild(sourceFile, (node) => {
    if (
      ts.isFunctionDeclaration(node) &&
      hasExportModifier(node) &&
      node.name?.text === identifierName
    ) {
      found = true;
    } else if (ts.isVariableStatement(node) && hasExportModifier(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.name.text === identifierName
        ) {
          found = true;
        }
      }
    } else if (
      ts.isExportDeclaration(node) &&
      node.exportClause !== undefined &&
      ts.isNamedExports(node.exportClause)
    ) {
      for (const element of node.exportClause.elements) {
        if (element.name.text === identifierName) {
          found = true;
        }
      }
    }
  });

  return found;
}

describe('Inbound-Boundary Testing Conventions', () => {
  const portsInFiles = collectTsFiles(join(SRC_DIR, 'ports', 'in'));
  const allTestSpecFiles = collectFiles(TEST_DIR, (filePath) =>
    filePath.endsWith('.spec.ts'),
  );
  const portsInTestFiles = collectFiles(
    join(TEST_DIR, 'ports', 'in'),
    (filePath) => filePath.endsWith('.spec.ts'),
  );
  const adaptersInTestFiles = collectFiles(
    join(TEST_DIR, 'adapters', 'in'),
    (filePath) => filePath.endsWith('.spec.ts'),
  );

  it('1. enforces strict relative-subpath mapping: every src/ports/in/<capability>/<file>.ts has a matching test/ports/in/<capability>/<file-without-.ts>.spec.ts', () => {
    expect(portsInFiles.length).toBeGreaterThan(0);

    const portsInRoot = join(SRC_DIR, 'ports', 'in');
    const missingTests: string[] = [];

    for (const portInFile of portsInFiles) {
      const relativeSubdir = dirname(relative(portsInRoot, portInFile));
      const base = basename(portInFile, '.ts');
      const expectedTestPath = join(
        TEST_DIR,
        'ports',
        'in',
        relativeSubdir,
        `${base}.spec.ts`,
      );

      if (!existsSync(expectedTestPath)) {
        missingTests.push(
          `${toPosixRelative(portInFile)} -> missing ${toPosixRelative(expectedTestPath)}`,
        );
      }
    }

    expect(missingTests).toEqual([]);
  });

  it('2. enforces zero duplicate test basenames across test/ports/in/** and test/adapters/in/**', () => {
    const inboundTestFiles = [...portsInTestFiles, ...adaptersInTestFiles];
    expect(inboundTestFiles.length).toBeGreaterThan(0);

    const pathsByBasename = new Map<string, string[]>();
    for (const filePath of inboundTestFiles) {
      const fileName = basename(filePath);
      const list = pathsByBasename.get(fileName) ?? [];
      list.push(toPosixRelative(filePath));
      pathsByBasename.set(fileName, list);
    }

    const duplicateViolations: string[] = [];
    for (const [fileName, paths] of pathsByBasename) {
      if (paths.length <= 1) {
        continue;
      }
      duplicateViolations.push(
        `Duplicate inbound test basename '${fileName}': [${paths.sort().join(', ')}]`,
      );
    }

    expect(duplicateViolations).toEqual([]);
  });

  it('3. ensures zero *.spec.ts files inside src/ and zero isolated unit tests under test/application/, test/adapters/out/, or test/domain/', () => {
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

  it('4. enforces zero jest.mock, jest.doMock, jest.spyOn, or jest.fn usage across test/**/*.spec.ts', () => {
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

  it('5. enforces zero direct domain behavior, transition, or evaluation method calls in test/ports/in/**/*.spec.ts', () => {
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

  it('6. enforces zero direct setTimeout calls inside test/**/*.spec.ts and verifies waitForCondition is exported from test/support/polling.ts', () => {
    expect(allTestSpecFiles.length).toBeGreaterThan(0);

    const pollingSupportPath = join(TEST_DIR, 'support', 'polling.ts');
    expect(existsSync(pollingSupportPath)).toBe(true);
    const pollingSupportSource = parseSourceFile(pollingSupportPath);
    expect(exportsIdentifier(pollingSupportSource, 'waitForCondition')).toBe(
      true,
    );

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
