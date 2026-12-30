import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { InputOptions } from '@babel/core';
import { RUNTIME_MODULE_ID } from 'rolldown';
import type { Plugin, SourceMapInput } from 'rolldown';
import { exactRegex } from 'rolldown/filter';

import { getBuildTsRootPath } from '../../utils.js';

import { containsDecorator } from './decoratorDetection.js';
import { getConsoleRemovalExcludedMethods, removeConsolePlugin } from './removeConsolePlugin.js';
import { isTransformTargetFile } from './transformUtils.js';

export function setupPlugins(isNodeEsmOutput: boolean): Plugin[] {
  const plugins: Plugin[] = [];
  const excludedConsoleMethods = getConsoleRemovalExcludedMethods();
  if (excludedConsoleMethods) {
    plugins.push(removeConsolePlugin(excludedConsoleMethods));
  }
  plugins.push(babelDecoratorsPlugin(), textPlugin());
  if (isNodeEsmOutput) plugins.push(nodeRequirePlugin());
  return plugins;
}

function babelDecoratorsPlugin(): Plugin {
  const babelConfigPath = path.join(getBuildTsRootPath(), 'babel.config.mjs');
  return {
    name: 'babel-decorators',
    transform: {
      filter: { code: /@/ },
      async handler(code, id) {
        if (!isTransformTargetFile(id) || !containsDecorator(code, id)) {
          return undefined;
        }

        const { transformAsync } = await import('@babel/core');
        const options: InputOptions = {
          caller: {
            name: 'build-ts',
            supportsDynamicImport: true,
            supportsExportNamespaceFrom: true,
            supportsStaticESM: true,
          },
          configFile: babelConfigPath,
          filename: id,
          sourceMaps: true,
        };
        const result = await transformAsync(code, options);
        if (!result?.code) return undefined;

        return {
          code: result.code,
          map: result.map as SourceMapInput,
        };
      },
    },
  };
}

// Rolldown's text module type strips the UTF-8 BOM from spreadsheet templates.
function textPlugin(): Plugin {
  return {
    name: 'text',
    load: {
      filter: { id: /\.(csv|txt)$/ },
      async handler(id) {
        const content = await readFile(id, 'utf8');
        return { code: `export default ${JSON.stringify(content)};`, moduleType: 'js' };
      },
    },
  };
}

// `platform: 'node'` also provides `require`, but it adds the `node` export condition as well, so a package's Node build
// can end up importing the browser build of a package without export conditions (e.g. axios and form-data).
function nodeRequirePlugin(): Plugin {
  return {
    name: 'node-require',
    transform: {
      filter: { id: exactRegex(RUNTIME_MODULE_ID) },
      handler(code) {
        return `import { createRequire } from 'node:module';
const require = /* @__PURE__ */ createRequire(import.meta.url);
${code}`;
      },
    },
  };
}
