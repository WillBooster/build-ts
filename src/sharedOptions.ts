import type { Options } from '@willbooster/args';
import { envOptions } from '@willbooster/shared-lib-node';

export const sharedOptions = {
  ...envOptions,
  silent: {
    description: 'Whether to suppress non-error output or not',
    type: 'boolean',
    alias: 's',
  },
} as const satisfies Options;
