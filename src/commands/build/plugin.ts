import { readFile } from 'node:fs/promises';

import type { Plugin } from 'rolldown';
import { resolveTsconfig } from 'rolldown/experimental';

import { containsDecorator } from './decoratorDetection.js';
import { getConsoleRemovalExcludedMethods, removeConsolePlugin } from './removeConsolePlugin.js';
import { getParserLang, isTransformTargetFile } from './transformUtils.js';

export function setupPlugins(): Plugin[] {
  const plugins: Plugin[] = [];
  const excludedConsoleMethods = getConsoleRemovalExcludedMethods();
  if (excludedConsoleMethods) {
    plugins.push(removeConsolePlugin(excludedConsoleMethods));
  }
  plugins.push(decoratorsPlugin(), textPlugin());
  return plugins;
}

function decoratorsPlugin(): Plugin {
  return {
    name: 'standard-decorators',
    transform: {
      filter: { code: /@/ },
      async handler(code, id) {
        if (!isTransformTargetFile(id) || !containsDecorator(code, id)) return undefined;

        const { transform } = await import('esbuild');
        const { verbatimModuleSyntax } = resolveTsconfig(id)?.tsconfig.compilerOptions ?? {};
        const result = await transform(code, {
          loader: getParserLang(id),
          jsx: 'preserve',
          sourcefile: id,
          sourcemap: 'external',
          supported: { decorators: false },
          tsconfigRaw: { compilerOptions: { verbatimModuleSyntax } },
        });
        return { code: result.code, map: result.map };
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
