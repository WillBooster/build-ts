import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import type { InputOptions } from '@babel/core';
import type { Plugin, SourceMapInput } from 'rolldown';
import type { PackageJson } from 'type-fest';

import { getBuildTsRootPath } from '../../utils.js';

import { containsDecorator } from './decoratorDetection.js';
import { getConsoleRemovalExcludedMethods, removeConsolePlugin } from './removeConsolePlugin.js';
import { isTransformTargetFile } from './transformUtils.js';

const require = createRequire(import.meta.url);

export function setupPlugins(isNodeEsmOutput: boolean): Plugin[] {
  const plugins: Plugin[] = [];
  const excludedConsoleMethods = getConsoleRemovalExcludedMethods();
  if (excludedConsoleMethods) {
    plugins.push(removeConsolePlugin(excludedConsoleMethods));
  }
  plugins.push(babelDecoratorsPlugin(), textPlugin());
  if (isNodeEsmOutput) plugins.push(nodeMainPlugin());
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

// A CommonJS dependency cannot call the namespace of a `module` file. This leaves out packages without a browser build:
// loading `main` for `require` alone would give one that is imported and required two separate states.
function nodeMainPlugin(): Plugin {
  return {
    name: 'node-main',
    resolveId: {
      // The root of a package, which may be installed under an alias.
      filter: { id: /^(?:@[^/]+\/)?[^/@#.\0][^/]*$/ },
      async handler(source, importer, { kind }) {
        if (kind !== 'require-call') return undefined;

        const resolved = await this.resolve(source, importer, { kind, skipSelf: true });
        if (!resolved?.packageJsonPath || resolved.external) return resolved;
        const { browser, exports, main } = require(resolved.packageJsonPath) as PackageJson;
        if (exports || !main || typeof browser !== 'string') return resolved;
        return this.resolve(path.resolve(path.dirname(resolved.packageJsonPath), main), importer, { kind, skipSelf: true });
      },
    },
  };
}
