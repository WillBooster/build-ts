import type { Plugin } from 'rolldown';

import { containsDecorator } from './decoratorDetection.js';
import { getConsoleRemovalExcludedMethods, removeConsolePlugin } from './removeConsolePlugin.js';
import { getParserLang, isTransformTargetFile } from './transformUtils.js';

export function setupPlugins(): Plugin[] {
  const plugins: Plugin[] = [];
  const excludedConsoleMethods = getConsoleRemovalExcludedMethods();
  if (excludedConsoleMethods) {
    plugins.push(removeConsolePlugin(excludedConsoleMethods));
  }
  plugins.push(decoratorsPlugin());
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
        const result = await transform(code, {
          loader: getParserLang(id),
          jsx: 'preserve',
          sourcefile: id,
          sourcemap: 'external',
          target: 'es2022',
        });
        return { code: result.code, map: result.map };
      },
    },
  };
}
