import { readFile } from 'node:fs/promises';

import type { InputOptions, PluginObject } from '@babel/core';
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

        const [{ transformAsync }, { default: decorators }, { default: typescript }] = await Promise.all([
          import('@babel/core'),
          import('@babel/plugin-proposal-decorators'),
          import('@babel/plugin-transform-typescript'),
        ]);
        const lang = getParserLang(id);
        const plugins: InputOptions['plugins'] = [keepJsxPragmas];
        if (lang === 'ts' || lang === 'tsx') {
          const onlyRemoveTypeImports = resolveTsconfig(id)?.tsconfig.compilerOptions.verbatimModuleSyntax;
          plugins.push([typescript, { onlyRemoveTypeImports }]);
        }
        plugins.push([decorators, { version: '2023-11' }]);
        const result = await transformAsync(code, {
          babelrc: false,
          configFile: false,
          filename: id,
          parserOpts: {
            createParenthesizedExpressions: true,
            plugins: lang === 'ts' ? [] : ['jsx'],
          },
          plugins,
          sourceMaps: true,
        });
        if (!result?.code) return undefined;
        return { code: result.code, map: JSON.stringify(result.map) };
      },
    },
  };
}

// Rolldown reads JSX pragmas before the first statement. Babel inserts helpers before that statement.
function keepJsxPragmas(): PluginObject {
  return {
    visitor: {
      Program({ node }) {
        const first = node.directives[0] ?? node.body[0];
        if (first?.leadingComments) {
          node.leadingComments = first.leadingComments.filter((comment) => comment.value.includes('@jsx'));
        }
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
