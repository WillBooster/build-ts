import { readFile } from 'node:fs/promises';

import type { Plugin } from 'rolldown';
import { resolveTsconfig } from 'rolldown/experimental';
import { transform } from 'rolldown/utils';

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

        const { verbatimModuleSyntax, jsx, jsxFactory, jsxFragmentFactory, jsxImportSource } = resolveTsconfig(id)?.tsconfig.compilerOptions ?? {};
        const lang = getParserLang(id);
        const js = await transform(id, code, {
          lang,
          // JSX without import/export syntax otherwise injects require() even in ESM bundles.
          sourceType: lang === 'jsx' || lang === 'tsx' ? 'module' : 'unambiguous',
          jsx: jsx === 'react'
            ? { runtime: 'classic', pragma: jsxFactory, pragmaFrag: jsxFragmentFactory }
            : { runtime: 'automatic', importSource: jsxImportSource },
          sourcemap: true,
          tsconfig: { compilerOptions: { verbatimModuleSyntax, useDefineForClassFields: true } },
        });
        if (js.errors.length) this.error(js.errors.map((error) => error.message).join('\n'));

        const [{ transformAsync }, { default: decorators }] = await Promise.all([
          import('@babel/core'),
          import('@babel/plugin-proposal-decorators'),
        ]);
        const result = await transformAsync(js.code, {
          babelrc: false,
          configFile: false,
          filename: id,
          inputSourceMap: js.map && { ...js.map, file: id, sources: js.map.sources.map((source) => source ?? id) },
          plugins: [[decorators, { version: '2023-11' }]],
          sourceMaps: true,
        });
        if (!result?.code) return undefined;
        return { code: result.code, map: JSON.stringify(result.map) };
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
