import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { InputOptions } from '@babel/core';
import { RUNTIME_MODULE_ID } from 'rolldown';
import type { Plugin, SourceMapInput } from 'rolldown';
import { exactRegex } from 'rolldown/filter';
import type { PackageJson } from 'type-fest';

import type { TargetCategory } from '../../types.js';
import { getBuildTsRootPath } from '../../utils.js';

import { containsDecorator } from './decoratorDetection.js';
import { getConsoleRemovalExcludedMethods, removeConsolePlugin } from './removeConsolePlugin.js';
import { isTransformTargetFile } from './transformUtils.js';

export function setupPlugins(targetCategory: TargetCategory, isEsmOutput: boolean): Plugin[] {
  const plugins: Plugin[] = [];
  const excludedConsoleMethods = getConsoleRemovalExcludedMethods();
  if (excludedConsoleMethods) {
    plugins.push(removeConsolePlugin(excludedConsoleMethods));
  }
  plugins.push(babelDecoratorsPlugin(), textPlugin());
  if (targetCategory !== 'lib') {
    plugins.push(nodeMainPlugin());
    if (isEsmOutput) plugins.push(nodeRequirePlugin());
  }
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

// The bundler reads one order of entry fields for `import` and `require` alike. `module` comes first there because the
// default import of a transpiled CommonJS `main` is its whole exports object, but a CommonJS dependency cannot call the
// namespace of a `module` file. A package that names a browser build usually expects such calls, so it loads `main`.
function nodeMainPlugin(): Plugin {
  return {
    name: 'node-main',
    resolveId: {
      filter: { id: /^[^./\0]/ },
      async handler(source, importer, { kind }) {
        const resolved = await this.resolve(source, importer, { kind, skipSelf: true });
        if (!resolved?.packageJsonPath || resolved.external) return resolved;
        const packageJson: PackageJson = JSON.parse(await readFile(resolved.packageJsonPath, 'utf8'));
        const { browser, exports, main, name } = packageJson;
        if (source !== name || exports || !main || typeof browser !== 'string') return resolved;
        return this.resolve(path.resolve(path.dirname(resolved.packageJsonPath), main), importer, { kind, skipSelf: true });
      },
    },
  };
}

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
