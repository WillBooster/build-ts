import * as child_process from 'node:child_process';

import { defineCommand } from '@willbooster/args';

import { loadEnvironmentVariablesWithCache } from '../env.js';
import { sharedOptions } from '../sharedOptions.js';

export const run = defineCommand({
  name: 'run',
  description: 'Run script',
  options: {
    ...sharedOptions,
    watch: {
      description: 'Whether watch mode is enabled or not',
      type: 'boolean',
      alias: 'w',
    },
  },
  positionals: {
    file: { description: 'TypeScript file to run', type: 'string', required: true },
  },
  doubleDash: 'separate',
  epilogue: 'Arguments after -- are passed to the script.',
  run(argv, { rest }) {
    loadEnvironmentVariablesWithCache(argv, process.cwd());

    const isRunningOnBun = process.versions.bun;
    const runtime = isRunningOnBun ? 'bun' : 'node';
    const args = isRunningOnBun ? ['--bun'] : ['--no-warnings', '--import', import.meta.resolve('tsx')];
    if (argv.watch) {
      args.push('--watch');
    }
    const runtimeArgs = [...args, argv.file, ...rest];
    if (argv.verbose) {
      console.info(`Running '${runtime} ${runtimeArgs.join(' ')}'`);
    }
    const ret = child_process.spawnSync(runtime, runtimeArgs, {
      stdio: 'inherit',
      env: { ...process.env },
    });
    process.exit(ret.status ?? 1);
  },
});
