import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { InputOptions } from '@babel/core';
import type { Plugin, SourceMapInput } from 'rolldown';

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
  if (isNodeEsmOutput) plugins.push(umdRequirePlugin());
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

// TypeScript's UMD wrapper has a parameter `require`, which hides the calls in it from the bundler: they would fail at startup.
// The new name has the same length, so that source maps stay valid.
function umdRequirePlugin(): Plugin {
  const wrapper = /^(\}\)\(function \()require(?=, exports)/m;
  return {
    name: 'umd-require',
    transform: {
      filter: { code: wrapper },
      handler: (code) => ({ code: code.replace(wrapper, '$1_equire'), map: null }),
    },
  };
}
