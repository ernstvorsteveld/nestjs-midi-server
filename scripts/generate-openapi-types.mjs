import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(SCRIPT_DIR, '..');
const OPENAPI_SPEC_PATH = resolve(PROJECT_ROOT, 'src/api/midi-server-api.yaml');
const OUTPUT_DTS_PATH = resolve(
  PROJECT_ROOT,
  'generated/openapi/midi-server-api.d.ts',
);

function getIndent(line) {
  let count = 0;
  while (count < line.length && line[count] === ' ') {
    count += 1;
  }
  return count;
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseKeyValue(trimmedLine) {
  const colonIndex = trimmedLine.indexOf(':');
  if (colonIndex === -1) {
    return undefined;
  }
  const key = unquote(trimmedLine.slice(0, colonIndex));
  const rawValue = trimmedLine.slice(colonIndex + 1).trim();
  return { key, value: unquote(rawValue) };
}

function extractBlock(lines, headerMatcher) {
  const startIndex = lines.findIndex((line) => headerMatcher(line));
  if (startIndex === -1) {
    return undefined;
  }
  const baseIndent = getIndent(lines[startIndex]);
  const block = [];
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (indent <= baseIndent) {
      break;
    }
    block.push(line);
  }
  return block;
}

function parseSchemas(specLines) {
  const componentsBlock = extractBlock(
    specLines,
    (line) => getIndent(line) === 0 && line.trim() === 'components:',
  );
  if (!componentsBlock) {
    throw new Error('OpenAPI spec is missing top-level "components:" section');
  }

  const schemasBlock = extractBlock(
    componentsBlock,
    (line) => line.trim() === 'schemas:',
  );
  if (!schemasBlock || schemasBlock.length === 0) {
    throw new Error('OpenAPI spec is missing "components.schemas" section');
  }

  const schemaIndent = getIndent(schemasBlock[0]);
  const schemas = new Map();

  for (let i = 0; i < schemasBlock.length; i += 1) {
    const line = schemasBlock[i];
    if (getIndent(line) !== schemaIndent) {
      continue;
    }
    const parsed = parseKeyValue(line.trim());
    if (!parsed) {
      continue;
    }

    const schemaLines = [];
    for (let j = i + 1; j < schemasBlock.length; j += 1) {
      if (getIndent(schemasBlock[j]) <= schemaIndent) {
        break;
      }
      schemaLines.push(schemasBlock[j]);
    }
    schemas.set(parsed.key, parseSchemaDefinition(parsed.key, schemaLines));
  }

  return schemas;
}

function parseSchemaDefinition(schemaName, schemaLines) {
  if (schemaLines.length === 0) {
    throw new Error(`OpenAPI schema "${schemaName}" is empty`);
  }

  const fieldIndent = getIndent(schemaLines[0]);
  let type;
  let additionalProperties;
  const required = new Set();
  const properties = new Map();

  for (let i = 0; i < schemaLines.length; i += 1) {
    const line = schemaLines[i];
    if (getIndent(line) !== fieldIndent) {
      continue;
    }
    const parsed = parseKeyValue(line.trim());
    if (!parsed) {
      continue;
    }

    if (parsed.key === 'type') {
      type = parsed.value;
    } else if (parsed.key === 'additionalProperties') {
      additionalProperties = parsed.value === 'true';
    } else if (parsed.key === 'required') {
      for (let j = i + 1; j < schemaLines.length; j += 1) {
        if (getIndent(schemaLines[j]) <= fieldIndent) {
          break;
        }
        const item = schemaLines[j].trim();
        if (item.startsWith('- ')) {
          required.add(unquote(item.slice(2)));
        }
      }
    } else if (parsed.key === 'properties') {
      const propLines = [];
      for (let j = i + 1; j < schemaLines.length; j += 1) {
        if (getIndent(schemaLines[j]) <= fieldIndent) {
          break;
        }
        propLines.push(schemaLines[j]);
      }
      if (propLines.length > 0) {
        const propIndent = getIndent(propLines[0]);
        for (let k = 0; k < propLines.length; k += 1) {
          if (getIndent(propLines[k]) !== propIndent) {
            continue;
          }
          const propHeader = parseKeyValue(propLines[k].trim());
          if (!propHeader) {
            continue;
          }
          const propDetails = {};
          for (let m = k + 1; m < propLines.length; m += 1) {
            if (getIndent(propLines[m]) <= propIndent) {
              break;
            }
            const detail = parseKeyValue(propLines[m].trim());
            if (!detail) {
              continue;
            }
            if (detail.key === 'items') {
              const itemsIndent = getIndent(propLines[m]);
              let n = m + 1;
              for (; n < propLines.length; n += 1) {
                if (getIndent(propLines[n]) <= itemsIndent) {
                  break;
                }
                const itemDetail = parseKeyValue(propLines[n].trim());
                if (itemDetail && itemDetail.key === '$ref') {
                  propDetails.itemsRef = itemDetail.value;
                } else if (itemDetail && itemDetail.key === 'type') {
                  propDetails.itemsType = itemDetail.value;
                }
              }
              m = n - 1;
            } else if (detail.key === 'enum') {
              const enumIndent = getIndent(propLines[m]);
              const enumValues = [];
              let n = m + 1;
              for (; n < propLines.length; n += 1) {
                if (getIndent(propLines[n]) <= enumIndent) {
                  break;
                }
                const item = propLines[n].trim();
                if (item.startsWith('- ')) {
                  enumValues.push(unquote(item.slice(2)));
                }
              }
              propDetails.enum = enumValues;
              m = n - 1;
            } else if (detail.key === 'type') {
              propDetails.type = detail.value;
            } else if (detail.key === '$ref') {
              propDetails.ref = detail.value;
            } else if (detail.key === 'minimum') {
              propDetails.minimum = Number(detail.value);
            } else if (detail.key === 'maximum') {
              propDetails.maximum = Number(detail.value);
            }
          }
          properties.set(propHeader.key, propDetails);
        }
      }
    }
  }

  return {
    name: schemaName,
    type,
    additionalProperties,
    required,
    properties,
  };
}

function validatePostOperation(
  pathsBlock,
  pathKey,
  expectedOperationId,
  requiredStatusCodes,
) {
  const pathBlock = extractBlock(
    pathsBlock,
    (line) => parseKeyValue(line.trim())?.key === pathKey,
  );
  if (!pathBlock) {
    throw new Error(`OpenAPI spec is missing required path "${pathKey}"`);
  }

  const postBlock = extractBlock(
    pathBlock,
    (line) => parseKeyValue(line.trim())?.key === 'post',
  );
  if (!postBlock) {
    throw new Error(
      `OpenAPI spec is missing "post" operation on "${pathKey}"`,
    );
  }

  const postFieldIndent = getIndent(postBlock[0]);
  const operationIdLine = postBlock.find(
    (line) =>
      getIndent(line) === postFieldIndent &&
      parseKeyValue(line.trim())?.key === 'operationId',
  );
  const operationId = operationIdLine
    ? parseKeyValue(operationIdLine.trim())?.value
    : undefined;

  if (operationId !== expectedOperationId) {
    throw new Error(
      `Expected operationId "${expectedOperationId}" on POST ${pathKey}, found "${operationId ?? 'undefined'}"`,
    );
  }

  const responsesBlock = extractBlock(
    postBlock,
    (line) =>
      getIndent(line) === postFieldIndent &&
      parseKeyValue(line.trim())?.key === 'responses',
  );
  if (!responsesBlock || responsesBlock.length === 0) {
    throw new Error(
      `OpenAPI spec is missing responses for POST ${pathKey}`,
    );
  }

  const responseIndent = getIndent(responsesBlock[0]);
  const statusCodes = new Set(
    responsesBlock
      .filter((line) => getIndent(line) === responseIndent)
      .map((line) => parseKeyValue(line.trim())?.key)
      .filter(Boolean),
  );

  for (const requiredCode of requiredStatusCodes) {
    if (!statusCodes.has(requiredCode)) {
      throw new Error(
        `POST ${pathKey} is missing required HTTP ${requiredCode} response definition`,
      );
    }
  }

  return operationId;
}

function validateOperationContracts(specLines) {
  const versionLine = specLines.find(
    (line) => getIndent(line) === 0 && line.trim().startsWith('openapi:'),
  );
  if (!versionLine) {
    throw new Error('OpenAPI spec is missing top-level "openapi:" version');
  }
  const version = parseKeyValue(versionLine.trim())?.value ?? '';
  if (!/^3\.(0|1)\.\d+$/.test(version)) {
    throw new Error(`Unsupported OpenAPI version "${version}" (expected 3.x)`);
  }

  const pathsBlock = extractBlock(
    specLines,
    (line) => getIndent(line) === 0 && line.trim() === 'paths:',
  );
  if (!pathsBlock) {
    throw new Error('OpenAPI spec is missing top-level "paths:" section');
  }

  const toggleOperationId = validatePostOperation(
    pathsBlock,
    '/midi/flip',
    'submitToggleLightCommand',
    ['202', '400', '404', '500'],
  );

  const adjustIntensityOperationId = validatePostOperation(
    pathsBlock,
    '/midi/intensity',
    'submitAdjustLightIntensityCommand',
    ['202', '400', '409', '500'],
  );

  return [toggleOperationId, adjustIntensityOperationId];
}

function resolveRefName(ref) {
  const prefix = '#/components/schemas/';
  if (!ref || !ref.startsWith(prefix)) {
    throw new Error(`Unsupported OpenAPI $ref "${ref ?? 'undefined'}"`);
  }
  return ref.slice(prefix.length);
}

function mapPropertyToTsType(schemaName, propName, propDef) {
  if (propDef.ref) {
    return resolveRefName(propDef.ref);
  }
  switch (propDef.type) {
    case 'integer':
    case 'number':
      return 'number';
    case 'string': {
      if (Array.isArray(propDef.enum)) {
        if (propDef.enum.length === 0) {
          throw new Error(
            `OpenAPI string enum on ${schemaName}.${propName} must not be empty`,
          );
        }
        return propDef.enum
          .map(
            (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`,
          )
          .join(' | ');
      }
      return 'string';
    }
    case 'boolean':
      return 'boolean';
    case 'array': {
      if (propDef.itemsRef) {
        return `ReadonlyArray<${resolveRefName(propDef.itemsRef)}>`;
      }
      if (propDef.itemsType === 'string') {
        return 'ReadonlyArray<string>';
      }
      if (propDef.itemsType === 'integer' || propDef.itemsType === 'number') {
        return 'ReadonlyArray<number>';
      }
      throw new Error(
        `Unsupported array item definition on ${schemaName}.${propName}`,
      );
    }
    default:
      throw new Error(
        `Unsupported OpenAPI type "${propDef.type ?? 'undefined'}" on ${schemaName}.${propName}`,
      );
  }
}

function validateRequiredSchemas(schemas) {
  const expectedSchemas = [
    {
      name: 'ToggleLightRequestPayload',
      requiredProps: ['buttonId'],
      requireNoAdditionalProperties: true,
    },
    {
      name: 'AdjustLightIntensityRequestPayload',
      requiredProps: ['direction'],
      requireNoAdditionalProperties: true,
    },
    {
      name: 'CommandAcceptedResponsePayload',
      requiredProps: ['commandId', 'timestamp'],
    },
    {
      name: 'ErrorDetail',
      requiredProps: ['errorCode', 'timestamp', 'errorDescription'],
    },
    {
      name: 'ErrorResponsePayload',
      requiredProps: ['errors'],
    },
  ];

  for (const expected of expectedSchemas) {
    const schema = schemas.get(expected.name);
    if (!schema) {
      throw new Error(
        `OpenAPI spec is missing required schema "${expected.name}"`,
      );
    }
    if (schema.type !== 'object') {
      throw new Error(
        `OpenAPI schema "${expected.name}" must have type "object"`,
      );
    }
    if (
      expected.requireNoAdditionalProperties &&
      schema.additionalProperties !== false
    ) {
      throw new Error(
        `OpenAPI schema "${expected.name}" must specify "additionalProperties: false"`,
      );
    }
    for (const prop of expected.requiredProps) {
      if (!schema.properties.has(prop)) {
        throw new Error(
          `OpenAPI schema "${expected.name}" is missing property "${prop}"`,
        );
      }
      if (!schema.required.has(prop)) {
        throw new Error(
          `OpenAPI schema "${expected.name}" must mark "${prop}" as required`,
        );
      }
    }
  }

  const toggleRequest = schemas.get('ToggleLightRequestPayload');
  const buttonIdProp = toggleRequest.properties.get('buttonId');
  if (
    buttonIdProp.type !== 'integer' ||
    buttonIdProp.minimum !== 0 ||
    buttonIdProp.maximum !== 127
  ) {
    throw new Error(
      'ToggleLightRequestPayload.buttonId must be an integer with minimum 0 and maximum 127',
    );
  }

  const adjustIntensityRequest = schemas.get(
    'AdjustLightIntensityRequestPayload',
  );
  const directionProp = adjustIntensityRequest.properties.get('direction');
  if (
    directionProp.type !== 'string' ||
    !Array.isArray(directionProp.enum) ||
    directionProp.enum.length !== 2 ||
    directionProp.enum[0] !== 'INCREASE' ||
    directionProp.enum[1] !== 'DECREASE'
  ) {
    throw new Error(
      'AdjustLightIntensityRequestPayload.direction must be a string with enum [INCREASE, DECREASE]',
    );
  }

  const errorResponse = schemas.get('ErrorResponsePayload');
  const errorsProp = errorResponse.properties.get('errors');
  if (
    errorsProp.type !== 'array' ||
    errorsProp.itemsRef !== '#/components/schemas/ErrorDetail'
  ) {
    throw new Error(
      'ErrorResponsePayload.errors must be an array referencing #/components/schemas/ErrorDetail',
    );
  }

  return expectedSchemas.map((entry) => schemas.get(entry.name));
}

function renderInterface(schema) {
  const lines = [`export interface ${schema.name} {`];
  for (const [propName, propDef] of schema.properties.entries()) {
    const optionalMark = schema.required.has(propName) ? '' : '?';
    const tsType = mapPropertyToTsType(schema.name, propName, propDef);
    lines.push(`  readonly ${propName}${optionalMark}: ${tsType};`);
  }
  lines.push('}');
  return lines.join('\n');
}

function renderDeclarationFile(orderedSchemas, operationIds) {
  const header = [
    '/**',
    ' * AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.',
    ' * Source: src/api/midi-server-api.yaml',
    ' * Generator: scripts/generate-openapi-types.mjs',
    ' */',
    '',
  ];

  const schemaBlocks = orderedSchemas.map((schema) => renderInterface(schema));
  const methodLines = operationIds.flatMap((operationId) => [
    `  ${operationId}(`,
    '    payload: unknown,',
    '  ): Promise<CommandAcceptedResponsePayload>;',
  ]);
  const controllerContract = [
    'export interface LightControlApiContract {',
    ...methodLines,
    '}',
  ].join('\n');

  return `${header.join('\n')}\n${schemaBlocks.join('\n\n')}\n\n${controllerContract}\n`;
}

async function main() {
  const yamlContent = await readFile(OPENAPI_SPEC_PATH, 'utf-8');
  const specLines = yamlContent.split(/\r?\n/);

  const operationIds = validateOperationContracts(specLines);
  const schemas = parseSchemas(specLines);
  const orderedSchemas = validateRequiredSchemas(schemas);

  const declarationContent = renderDeclarationFile(
    orderedSchemas,
    operationIds,
  );
  await mkdir(dirname(OUTPUT_DTS_PATH), { recursive: true });
  await writeFile(OUTPUT_DTS_PATH, declarationContent, 'utf-8');

  console.log(
    `Generated OpenAPI types at ${OUTPUT_DTS_PATH} from ${OPENAPI_SPEC_PATH}`,
  );
}

main().catch((error) => {
  console.error(
    `OpenAPI type generation failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
