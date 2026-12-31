import type { Args, Options, Positionals } from '@willbooster/args';

import { sharedOptions } from '../../sharedOptions.js';

export const buildPositionals = {
  package: { description: 'Package directory. Defaults to the current directory.', type: 'string' },
} as const satisfies Positionals;

const buildOptions = {
  ...sharedOptions,
  input: {
    description:
      'Paths or glob patterns (e.g. "src/**/*.ts") of source code files to be built. The first file is main. If no option is given, "src/index.{ts,tsx,cts,mts}" from package directory is targeted.',
    type: 'string',
    multiple: 'greedy',
    parse: requireNonEmpty,
    alias: 'i',
  },
  minify: {
    description: 'Whether or not minification is enabled.',
    type: 'boolean',
    default: true,
  },
  sourcemap: {
    description: 'Whether or not sourcemap is enabled.',
    type: 'boolean',
    default: true,
  },
  external: {
    description: 'Additional external dependencies.',
    type: 'string',
    multiple: 'greedy',
    parse: requireNonEmpty,
  },
  outDir: {
    description: 'Output directory. Defaults to "dist" in the package directory.',
    type: 'string',
    alias: 'o',
  },
  inline: {
    description: 'Environment variables to be inlined.',
    type: 'string',
    multiple: 'greedy',
    parse: requireNonEmpty,
  },
  autoInline: {
    description: 'Inline environment variables defined at env files.',
    type: 'boolean',
    default: false,
  },
  watch: {
    description: 'Whether watch mode is enabled or not',
    type: 'boolean',
    alias: 'w',
  },
} as const satisfies Options;

export const appOptions = {
  ...buildOptions,
  moduleType: {
    description: 'esm, cjs, or either (default).',
    type: 'string',
    alias: 'm',
  },
} as const satisfies Options;

export const functionsOptions = {
  ...appOptions,
  onlyPackageJson: {
    description: 'Whether to generate only package.json.',
    type: 'boolean',
  },
} as const satisfies Options;

export const libOptions = {
  ...buildOptions,
  moduleType: {
    description: 'esm, cjs, either, or both (default).',
    type: 'string',
    alias: 'm',
  },
  declarationOnly: {
    description: 'Emit only declaration (.d.ts) files without bundling JavaScript.',
    type: 'boolean',
    default: false,
  },
} as const satisfies Options;

/** The arguments that every build command receives. */
export type BuildArgs = Args<typeof appOptions, typeof buildPositionals>;

function requireNonEmpty(value: string): string {
  if (value === '') throw new Error('The value must not be empty.');
  return value;
}
