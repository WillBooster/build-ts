import fs from 'node:fs';
import path from 'node:path';

import { runCli } from '@willbooster/args';
import { removeNpmAndYarnEnvironmentVariables } from '@willbooster/shared-lib-node';

import { app, functions, lib } from './commands/build/build.js';
import { run } from './commands/run.js';
import { sharedOptions } from './sharedOptions.js';
import { getBuildTsRootPath } from './utils.js';

removeNpmAndYarnEnvironmentVariables(process.env);

try {
  await runCli({
    name: 'build-ts',
    version: getVersion(),
    options: sharedOptions,
    detachedBooleans: true,
    commands: [app, functions, lib, run],
  });
} catch (error) {
  // Node.js reports an uncaught error with the failing line of the minified bundle, which buries the message.
  console.error(error);
  process.exit(1);
}

function getVersion(): string {
  const packageJson = JSON.parse(fs.readFileSync(path.join(getBuildTsRootPath(), 'package.json'), 'utf8')) as {
    version: string;
  };
  return packageJson.version;
}
