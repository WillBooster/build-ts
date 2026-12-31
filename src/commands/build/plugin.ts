import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { InputOptions } from '@babel/core';
import type { Plugin, SourceMapInput } from 'rolldown';
import type { PackageJson } from 'type-fest';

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

// A CommonJS dependency cannot call the namespace of a `module` file, so a package that names a browser build loads
// `main`, for imports too: two copies of node-fetch 2 do not accept each other's `Request`. Other packages keep `module`,
// because the default import of a transpiled CommonJS `main` is its whole exports object.
function nodeMainPlugin(): Plugin {
  return {
    name: 'node-main',
    resolveId: {
      filter: { id: /^[^./\0]/ },
      async handler(source, importer, { kind }) {
        const resolved = await this.resolve(source, importer, { kind, skipSelf: true });
        if (!resolved?.packageJsonPath || resolved.external) return resolved;
        const manifest = await readFile(resolved.packageJsonPath, 'utf8');
        const { browser, exports, main, module }: PackageJson = JSON.parse(manifest.replace(/^\uFEFF/, ''));
        if (exports || !main || !module || typeof browser !== 'string') return resolved;

        const packageDirPath = path.dirname(resolved.packageJsonPath);
        const resolveEntry = (entry: string) =>
          this.resolve(path.resolve(packageDirPath, entry), importer, { kind, skipSelf: true });
        const moduleEntry = await resolveEntry(module);
        return resolved.id === moduleEntry?.id ? resolveEntry(main) : resolved;
      },
    },
  };
}
