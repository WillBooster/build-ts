import fs from 'node:fs';
import path from 'node:path';

import { removeNpmAndYarnEnvironmentVariables, spawnAsync } from '@willbooster/shared-lib-node';
import { describe, expect, it } from 'vitest';

const bunfigPath = `${process.cwd()}/bunfig.toml`;

describe('build', { timeout: 60_000 }, () => {
  it('app-node', async () => {
    await buildAndRunApp('app-node', 'app', '--inline', 'A');
    const indexJs = await readGeneratedCode('test/fixtures/app-node/dist/index.js');
    // The minifier may emit string literals with double quotes or backticks.
    expect(indexJs).to.match(/\((?:"1"|`1`)\)/);
    expect(indexJs).to.not.includes('console.log');
    expect(indexJs).to.not.includes('console.table');
    expect(indexJs).to.includes('console.info');
    expect(indexJs).to.includes('console.warn');
    expect(indexJs).to.includes('console.error');
    expect(indexJs).to.includes('console.debug');
    expect(indexJs).to.not.includes('core-js');
    expect(indexJs).to.not.includes('@logged');
    expect(indexJs).to.not.includes('process.env.A');
  });

  it('app-node inlines fnox-declared env vars with --auto-inline', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-auto-inline';
    await writeAutoInlineFixture(fixtureDirPath);

    await buildWithPackagePathInEnv(fixtureDirPath, environmentWithoutA(), 'app', '--auto-inline');
    const indexJs = await readGeneratedCode(`${fixtureDirPath}/dist/index.js`);
    expect(indexJs).to.not.includes('process.env.A');
    // The built app runs without A in its environment, so only an inlined value can print it.
    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: fixtureDirPath, env: environmentWithoutA() });
    expect(execRet.status).toBe(0);
    expect(execRet.stdout.trim()).toBe('1');
  });

  it('app-node ignores a package .env with --auto-inline', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-auto-inline-dot-env';
    await writeAutoInlineFixture(fixtureDirPath);
    // fnox.toml declares A = "1", so a .env file overriding it must have no effect at all.
    await fs.promises.writeFile(`${fixtureDirPath}/.env`, 'A=from-env-file\n');

    await buildWithPackagePathInEnv(fixtureDirPath, environmentWithoutA(), 'app', '--auto-inline');
    const indexJs = await readGeneratedCode(`${fixtureDirPath}/dist/index.js`);
    expect(indexJs).to.not.includes('from-env-file');
    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: fixtureDirPath, env: environmentWithoutA() });
    expect(execRet.status).toBe(0);
    expect(execRet.stdout.trim()).toBe('1');
  });

  it('app-node keeps env vars unresolved without --auto-inline', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-no-auto-inline';
    await writeAutoInlineFixture(fixtureDirPath);

    await buildWithPackagePathInEnv(fixtureDirPath, environmentWithoutA(), 'app');
    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: fixtureDirPath, env: environmentWithoutA() });
    expect(execRet.status).toBe(0);
    expect(execRet.stdout.trim()).toBe('missing');
  });

  it('app-node removes only global console calls in valid statements', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-console-scope';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/package.json`, JSON.stringify({}));
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/index.ts`,
      `import './declare.js';
import './exported.js';
import './namespace-local.js';
import './static-block.js';
import './type-only.js';

if (Math.random() < 0) console.log('global-if');
else process.stdout.write('else');
if (Math.random() < 0) console.log;
else process.stdout.write(':member-else');
if (Math.random() < 0) console.log.bind(console)();
else process.stdout.write(':bind-else');
for (let i = 0; i < 0; i++) console.log('global-for');
\\u0063onsole.log('escaped-global');
console.log || process.stdout.write(':fallback');
console.log.bind(console)();
if (Math.random() < 0) console?.log('optional-member');
console.log?.(process.stdout.write(':optional-call'));
if (Math.random() < 0) console.error?.('kept-error');
if (Math.random() < 0) {
  console.log++;
  for (console.log in { done: 1 }) {}
  ({ x: console.log } = { x: 'done' });
}
{
  const console = { log: (value: string) => process.stdout.write(value) };
  console.log(':block');
}

function localVarConsole() {
  {
    var console = { log: (value: string) => process.stdout.write(value) };
  }
  console.log(':var');
}

function localFunctionConsole() {
  function console() {}
  console.log = (value: string) => process.stdout.write(value);
  console.log(':function');
}

localVarConsole();
localFunctionConsole();

const power = console.log('power-global') ** 2;
void power;

if (Math.random() < 0) {
  class Derived extends console.log('extends-global') {}
  void Derived;
}

function foo() {
  process.stdout.write(':foo');
}

foo()
console.log('asi-global');
(function () {
  process.stdout.write(':iife');
})();
foo()
console.log?.(process.stdout.write(':optional-asi'));

function asiFunction(value: unknown) {
  process.stdout.write(':bad-asi');
  return value;
}

asiFunction
console.log('call-expression-asi-global') + 2;

function createLogger() {
  process.stdout.write(':logger');
  return 5;
}

createLogger()
console.log;
createLogger()
console.log.bind(console)();
switch (1) {
  case 1:
    createLogger()
    console.log;
}

function parameterDefault(value = console.log('param-default-global')) {
  const console = { log: (message: string) => process.stdout.write(message) };
  console.log(':param-body');
  return value;
}

parameterDefault();
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/declare.ts`,
      `declare const console: { log: (value: string) => void };

console.log('declare-global');
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/exported.ts`,
      `export const console = { log: (value: string) => process.stdout.write(value) };

console.log(':export');
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/static-block.ts`,
      `class StaticBlock {
  static {
    if (Math.random() > -1) {
      var console = { log: (value: string) => process.stdout.write(value) };
    }
    console.log(':static');
  }
}

console.log('static-global');
void StaticBlock;
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/namespace-local.ts`,
      `namespace LexicalNamespace {
  const console = { log: (value: string) => process.stdout.write(value) };
  console.log(':namespace-lexical');
}

namespace VarNamespace {
  if (Math.random() > -1) {
    var console = { log: (value: string) => process.stdout.write(value) };
  }
  console.log(':namespace-var');
}

console.log('namespace-global');
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/type-only.ts`,
      `import type { console } from './types.js';

console.log('type-only-global');
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/types.ts`,
      `export type console = { log: (value: string) => void };
`
    );

    await buildWithPackagePath(fixtureDirPath, 'app');
    const code = await readGeneratedCode(`${fixtureDirPath}/dist/index.js`);
    expect(code).to.not.includes('global-if');
    expect(code).to.not.includes('global-for');
    expect(code).to.not.includes('escaped-global');
    expect(code).to.not.includes('asi-global');
    expect(code).to.not.includes('call-expression-asi-global');
    expect(code).to.not.includes('extends-global');
    expect(code).to.not.includes('declare-global');
    expect(code).to.not.includes('param-default-global');
    expect(code).to.not.includes('power-global');
    expect(code).to.not.includes('static-global');
    expect(code).to.not.includes('namespace-global');
    expect(code).to.not.includes('type-only-global');
    expect(code).to.includes('optional-member');
    expect(code).to.includes('optional-call');
    expect(code).to.includes('kept-error');
    expect(code).to.includes(':block');
    expect(code).to.includes(':var');
    expect(code).to.includes(':function');
    expect(code).to.includes(':export');
    expect(code).to.includes(':static');
    expect(code).to.includes(':namespace-lexical');
    expect(code).to.includes(':namespace-var');
    expect(code).to.includes(':param-body');
    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: fixtureDirPath });
    expect(execRet.status).toBe(0);
    expect(execRet.stdout.toString()).toBe(
      ':export:namespace-lexical:namespace-var:staticelse:member-else:bind-else:optional-call:block:var:function:foo:iife:foo:optional-asi:logger:logger:logger:param-body'
    );
  });

  it('app-node removes console calls in CommonJS inputs with top-level return', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-cjs-return';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/package.json`, JSON.stringify({}));
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/index.cjs`,
      `console.log('cjs-before');
return;
console.log('cjs-after');
`
    );

    await buildWithPackagePath(fixtureDirPath, 'app', '--input', `${fixtureDirPath}/src/index.cjs`);
    const code = await readGeneratedCode(`${fixtureDirPath}/dist/index.js`);
    expect(code).to.not.includes('cjs-before');
    expect(code).to.not.includes('cjs-after');

    const jsFixtureDirPath = '.tmp/test-fixtures/app-node-cjs-js-return';
    await fs.promises.rm(jsFixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${jsFixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(`${jsFixtureDirPath}/package.json`, JSON.stringify({}));
    await fs.promises.writeFile(
      `${jsFixtureDirPath}/src/index.js`,
      `console.log('cjs-js-before');
return;
console.log('cjs-js-after');
`
    );

    await buildWithPackagePath(jsFixtureDirPath, 'app', '--input', `${jsFixtureDirPath}/src/index.js`);
    const jsCode = await readGeneratedCode(`${jsFixtureDirPath}/dist/index.js`);
    expect(jsCode).to.not.includes('cjs-js-before');
    expect(jsCode).to.not.includes('cjs-js-after');
  });

  it('app-node with multiple inputs', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-multiple-inputs';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/package.json`, JSON.stringify({}));
    await fs.promises.writeFile(`${fixtureDirPath}/src/a.ts`, `console.log('a');\n`);
    await fs.promises.writeFile(`${fixtureDirPath}/src/b.ts`, `console.log('b');\n`);

    await buildWithPackagePath(
      fixtureDirPath,
      'app',
      '--input',
      `${fixtureDirPath}/src/a.ts`,
      '--input',
      `${fixtureDirPath}/src/b.ts`
    );
    await expectFileExists(`${fixtureDirPath}/dist/a.js`);
    await expectFileExists(`${fixtureDirPath}/dist/b.js`);
  });

  it('app-node preserves dynamic import chunks', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-dynamic-import';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(
      `${fixtureDirPath}/package.json`,
      JSON.stringify({
        type: 'module',
      })
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/index.ts`,
      `const mod = await import('./lazy.js');
process.stdout.write(mod.marker);
`
    );
    await fs.promises.writeFile(`${fixtureDirPath}/src/lazy.ts`, `export const marker = 'lazy-loaded';\n`);

    await buildWithPackagePath(fixtureDirPath, 'app', '--module-type', 'esm');
    const distFileNames = await fs.promises.readdir(`${fixtureDirPath}/dist`);
    expect(distFileNames.filter((fileName) => fileName.endsWith('.js')).length).toBeGreaterThan(1);
    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: fixtureDirPath });
    expect(execRet.status).toBe(0);
    expect(execRet.stdout.trim()).toBe('lazy-loaded');
  });

  it.each([
    ['app', 'entry', '--minify'],
    ['app', 'shared', '--minify'],
    ['app', 'shared', '--no-minify'],
    ['functions', 'shared', '--minify'],
  ])('%s ESM output runs CommonJS dependencies in %s chunks (%s)', async (subCommand, chunkKind, minifyOption) => {
    const fixtureDirPath = `.tmp/test-fixtures/node-esm-cjs-require-${subCommand}-${chunkKind}${minifyOption}`;
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await writeFixtureFiles(fixtureDirPath, {
      'package.json': JSON.stringify({
        type: 'module',
        dependencies: { 'external-dep': 'file:./packages/external-dep' },
        devDependencies: {
          'browser-condition-dep': 'file:./packages/browser-condition-dep',
          'callable-dep': 'file:./packages/callable-dep',
          'cjs-dep': 'file:./packages/cjs-dep',
          'conditional-dep': 'file:./packages/conditional-dep',
          'dual-dep': 'file:./packages/dual-dep',
        },
      }),
      'packages/external-dep/package.json': JSON.stringify({ name: 'external-dep', version: '1.0.0' }),
      'packages/external-dep/index.js': `exports.marker = 'external';\n`,
      'packages/cjs-dep/package.json': JSON.stringify({ name: 'cjs-dep', version: '1.0.0' }),
      'packages/cjs-dep/index.js': `const os = require('os');
const path = require('node:path');
const call = require('callable-dep');
const { condition } = require('browser-condition-dep');
const { target } = require('conditional-dep');
exports.describe = () =>
  [typeof os.cpus, path.posix.join('a', 'b'), require('external-dep').marker, call(), target, condition].join();
`,
      'packages/callable-dep/package.json': JSON.stringify({
        name: 'callable-dep',
        version: '1.0.0',
        browser: 'browser.js',
        main: 'main.js',
        module: 'module.js',
      }),
      'packages/callable-dep/browser.js': `module.exports = () => 'browser';\n`,
      'packages/callable-dep/main.js': `module.exports = () => 'called';\n`,
      'packages/callable-dep/module.js': `export default () => 'module';\n`,
      'packages/conditional-dep/package.json': JSON.stringify({
        name: 'conditional-dep',
        version: '1.0.0',
        exports: { node: './node.js', default: './browser.js' },
      }),
      'packages/conditional-dep/browser.js': `exports.target = 'browser';\n`,
      'packages/conditional-dep/node.js': `exports.target = 'node';\n`,
      'packages/browser-condition-dep/package.json': JSON.stringify({
        name: 'browser-condition-dep',
        version: '1.0.0',
        exports: { browser: './browser.js', default: './default.js' },
      }),
      'packages/browser-condition-dep/browser.js': `exports.condition = 'browser';\n`,
      'packages/browser-condition-dep/default.js': `exports.condition = 'default';\n`,
      'packages/dual-dep/package.json': JSON.stringify({
        name: 'dual-dep',
        version: '1.0.0',
        browser: 'browser.js',
        main: 'main.js',
        module: 'module.js',
      }),
      'packages/dual-dep/browser.js': `export default () => 'browser';\n`,
      'packages/dual-dep/main.js': `Object.defineProperty(exports, '__esModule', { value: true });
exports.default = () => 'main';
`,
      'packages/dual-dep/module.js': `export default () => 'module';\n`,
      'src/index.ts': createCjsConsumerEntry('index'),
      'src/other.ts': createCjsConsumerEntry('other'),
    });

    // Two entries importing the same dependency move it out of the entry chunks.
    const entryNames = chunkKind === 'shared' ? ['index', 'other'] : ['index'];
    await buildWithPackagePath(
      fixtureDirPath,
      subCommand,
      minifyOption,
      ...entryNames.flatMap((name) => ['--input', `${fixtureDirPath}/src/${name}.ts`])
    );
    const distFileNames = await fs.promises.readdir(`${fixtureDirPath}/dist`);
    expect(distFileNames.filter((name) => name.endsWith('.js')).length).toBe(chunkKind === 'shared' ? 3 : 1);

    const inlinedNodeEnv = minifyOption === '--minify' ? 'production' : 'development';
    for (const name of entryNames) {
      const code = await fs.promises.readFile(`${fixtureDirPath}/dist/${name}.js`, 'utf8');
      expect(code.startsWith('#!/usr/bin/env node\n')).toBe(true);
      const execRet = await spawnAsync('node', ['--enable-source-maps', `dist/${name}.js`], {
        cwd: fixtureDirPath,
        env: { ...process.env, NODE_ENV: 'runtime' },
      });
      expect(execRet.stdout, execRet.stderr).toBe(
        `${name} function,a/b,external,called,node,default function module ${inlinedNodeEnv}`
      );
      expect(execRet.stderr).toContain(`src/${name}.ts:8:`);
    }
  });

  it('lib ESM output does not import node:module for bundled CommonJS dependencies', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/lib-esm-cjs-require';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await writeFixtureFiles(fixtureDirPath, {
      'package.json': JSON.stringify({ type: 'module', devDependencies: { 'cjs-dep': 'file:./packages/cjs-dep' } }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: { allowJs: true, module: 'esnext', moduleResolution: 'bundler' },
      }),
      'packages/cjs-dep/package.json': JSON.stringify({ name: 'cjs-dep', version: '1.0.0' }),
      'packages/cjs-dep/index.js': `exports.getOs = () => require('os');\n`,
      'packages/cjs-dep/index.d.ts': `export declare function getOs(): unknown;\n`,
      'src/index.ts': `export { getOs } from 'cjs-dep';\n`,
    });

    await buildWithPackagePath(fixtureDirPath, 'lib', '--module-type', 'esm');
    const distFileNames = await fs.promises.readdir(`${fixtureDirPath}/dist`, { recursive: true });
    const codes = await Promise.all(
      distFileNames
        .filter((name) => name.endsWith('.js'))
        .map((name) => fs.promises.readFile(`${fixtureDirPath}/dist/${name}`, 'utf8'))
    );
    expect(codes.join('\n')).toContain('getOs');
    expect(codes.join('\n')).not.toContain('node:module');
  });

  it('app-node preserves explicit js imports when ts sibling exists', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/app-node-explicit-js-import';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(
      `${fixtureDirPath}/package.json`,
      JSON.stringify({
        type: 'module',
      })
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/index.ts`,
      `import { marker } from './mod.js';
process.stdout.write(marker);
`
    );
    await fs.promises.writeFile(`${fixtureDirPath}/src/mod.js`, `export const marker = 'js-file';\n`);
    await fs.promises.writeFile(`${fixtureDirPath}/src/mod.ts`, `export const marker = 'ts-file';\n`);

    await buildWithPackagePath(fixtureDirPath, 'app', '--module-type', 'esm');
    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: fixtureDirPath });
    expect(execRet.status).toBe(0);
    expect(execRet.stdout.trim()).toBe('js-file');
  });

  it('functions', async () => {
    await buildAndRunApp('functions', 'functions');
    const packageJson = await fs.promises.readFile('test/fixtures/functions/dist/package.json', 'utf8');
    expect(packageJson).to.includes('lodash.chunk');
    expect(packageJson).to.not.includes('lodash.compact');
    expect(packageJson).to.includes('lodash.concat');
    expect(packageJson).to.includes('"main":"index.js"');
  });

  it.each([
    ['lib', 'index.js', 'index.mjs', "export { add } from './module';"],
    ['lib-esm', 'index.cjs', 'index.js', "export { add } from './module.js';"],
  ])('%s', async (dirName, cjsName, esmName, indexDeclaration) => {
    await buildWithCommand(dirName, 'lib', '--module-type', 'both');
    const [cjsCode, esmCode] = await Promise.all([
      fs.promises.readFile(`test/fixtures/${dirName}/dist/${cjsName}`, 'utf8'),
      fs.promises.readFile(`test/fixtures/${dirName}/dist/${esmName}`, 'utf8'),
    ]);
    expect(cjsCode).to.includes('lodash.chunk');
    expect(esmCode).to.includes('lodash.chunk');
    await expectDeclarationFiles(dirName, {
      'index.d.ts': indexDeclaration,
      'module.d.ts': 'export declare function add(a: number, b: number): number;',
    });

    const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: `test/fixtures/${dirName}` });
    expect(execRet.status).toBe(0);
  });

  it.each(['--minify', '--no-minify'])(
    'lib writes bundled packages to loadable paths that do not depend on where they are installed (%s)',
    async (minifyOption) => {
      const outputs: Record<string, string>[] = [];
      for (const storeDirPath of ['node_modules/.store', `../lib-bundled-store${minifyOption}/home/someone/.store`]) {
        const fixtureDirPath = `.tmp/test-fixtures/lib-bundled${minifyOption}`;
        await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
        await fs.promises.rm(`.tmp/test-fixtures/lib-bundled-store${minifyOption}`, { recursive: true, force: true });
        await writeFixtureFiles(fixtureDirPath, {
          '.git': '',
          'package.json': JSON.stringify({ name: 'bundling-lib', version: '3.2.1', type: 'module' }),
          'tsconfig.json': JSON.stringify({
            compilerOptions: { module: 'nodenext', resolveJsonModule: true, strict: true, target: 'es2024' },
          }),
          'src/index.ts': `import { getVersion } from 'dup';
import { getInnerVersion } from '@scope/user';
import packageJson from '../package.json' with { type: 'json' };

export const versions: string[] = [getVersion(), getInnerVersion(), packageJson.version];
`,
        });
        const storePath = path.resolve(fixtureDirPath, storeDirPath);
        await writeFixtureFiles(storePath, {
          ...createStorePackage('dup', '1.0.0', "export const getVersion = () => 'dup1' + process.pid * 0;\n"),
          ...createStorePackage('dup', '2.0.0', "export const getVersion = () => 'dup2' + process.pid * 0;\n"),
          ...createStorePackage(
            '@scope/user',
            '1.0.0',
            "import { getVersion } from 'dup';\nexport const getInnerVersion = () => getVersion();\n"
          ),
        });
        const linkPackage = async (target: string, linkPath: string): Promise<void> => {
          await fs.promises.mkdir(path.dirname(linkPath), { recursive: true });
          await fs.promises.symlink(path.join(storePath, target), linkPath);
        };
        await linkPackage(getStorePackagePath('dup', '2.0.0'), `${fixtureDirPath}/node_modules/dup`);
        await linkPackage(getStorePackagePath('dup', '1.0.0'), `${storePath}/@scope/user-1.0.0/node_modules/dup`);
        await linkPackage(getStorePackagePath('@scope/user', '1.0.0'), `${fixtureDirPath}/node_modules/@scope/user`);

        const buildRet = await runBuild(fixtureDirPath, createFixtureCommandEnv(), 'lib', [minifyOption]);
        expect(buildRet.status, buildRet.stderr).toBe(0);
        expect(buildRet.stderr).not.toContain('SOURCEMAP_BROKEN');
        // Node would load packages that were not bundled from here.
        await fs.promises.rm(`${fixtureDirPath}/node_modules`, { recursive: true });
        const loadRet = await spawnAsync(
          'node',
          [
            '--no-experimental-detect-module',
            '-e',
            `import('./dist/index.js').then((esm) => console.log(esm.versions.join(), require('./dist/index.cjs').versions.join()));`,
          ],
          { cwd: fixtureDirPath }
        );
        expect(loadRet.stdout.trim(), loadRet.stderr).toBe('dup20,dup10,3.2.1 dup20,dup10,3.2.1');

        const distFileNames = await fs.promises.readdir(`${fixtureDirPath}/dist`, { recursive: true });
        outputs.push(
          Object.fromEntries(
            await Promise.all(
              distFileNames
                .filter((fileName) => fs.statSync(`${fixtureDirPath}/dist/${fileName}`).isFile())
                .toSorted()
                .map(async (fileName) => [
                  fileName,
                  await fs.promises.readFile(`${fixtureDirPath}/dist/${fileName}`, 'utf8'),
                ])
            )
          )
        );
      }

      const [output, ...otherStoreOutputs] = outputs;
      expect(Object.keys(output ?? {}).filter((fileName) => fileName.includes('node_modules'))).toEqual([]);
      for (const otherStoreOutput of otherStoreOutputs) expect(otherStoreOutput).toEqual(output);
    }
  );

  it('lib refuses to bundle files outside the repository', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/lib-outside-link/lib';
    const checkoutDirPath = '.tmp/test-fixtures/lib-outside-link/home/someone/tools';
    await fs.promises.rm(path.dirname(fixtureDirPath), { recursive: true, force: true });
    await writeFixtureFiles(fixtureDirPath, {
      '.git': '',
      'package.json': JSON.stringify({ name: 'linking-lib', type: 'module' }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'nodenext', target: 'es2024' } }),
      'src/index.ts': "export { value } from 'tools';\n",
    });
    await writeFixtureFiles(checkoutDirPath, {
      'package.json': JSON.stringify({ name: 'tools', version: '1.0.0', type: 'module', main: 'index.js' }),
      'index.js': 'export const value = process.pid;\n',
      'index.d.ts': 'export declare const value: number;\n',
    });
    await fs.promises.mkdir(`${fixtureDirPath}/node_modules`);
    await fs.promises.symlink(path.resolve(checkoutDirPath), `${fixtureDirPath}/node_modules/tools`);

    const buildRet = await runBuild(fixtureDirPath, createFixtureCommandEnv(), 'lib', ['--module-type', 'esm']);
    expect(buildRet.status).not.toBe(0);
    expect(buildRet.stderr).toContain('it is outside the repository');
  });

  it('lib-react', async () => {
    const dirName = 'lib-react';
    await buildWithCommand(dirName, 'lib', '--module-type', 'both');
    const [cjsCode, esmCode] = await Promise.all([
      fs.promises.readFile(`test/fixtures/${dirName}/dist/index.js`, 'utf8'),
      fs.promises.readFile(`test/fixtures/${dirName}/dist/index.mjs`, 'utf8'),
    ]);
    expect(cjsCode).to.includes('use client');
    expect(cjsCode).to.includes('use strict');
    expect(esmCode).to.includes('use client');
    expect(cjsCode).to.includes('lodash.chunk');
    expect(esmCode).to.includes('lodash.chunk');
    expect(esmCode).to.not.includes('@sealed');
    const sourceMap = JSON.parse(await fs.promises.readFile(`test/fixtures/${dirName}/dist/index.js.map`, 'utf8'));
    expect(sourceMap.mappings).not.toBe('');
    await expectDeclarationFiles(dirName, {
      'index.d.ts': 'export declare function Component(): import("react/jsx-runtime").JSX.Element;',
    });
  });

  it('lib with --out-dir and --declaration-only', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/lib-custom-out';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(
      `${fixtureDirPath}/package.json`,
      JSON.stringify({
        type: 'module',
      })
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/tsconfig.json`,
      JSON.stringify({
        // `declarationDir` and `include` must be overridden by build-ts; otherwise declarations
        // would go to `configured-types` and cover `unreachable.ts` despite the explicit `--input`.
        compilerOptions: {
          declarationDir: 'configured-types',
          module: 'esnext',
          moduleResolution: 'bundler',
          strict: true,
          target: 'es2022',
        },
        include: ['src/**/*'],
      })
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/routes.ts`,
      `import { helper } from './helper.js';
export const routes = { helper };
`
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/helper.ts`,
      'export function helper(): number {\n  return 1;\n}\n'
    );
    await fs.promises.writeFile(`${fixtureDirPath}/src/unreachable.ts`, 'export const secret = 42;\n');

    const runtimeOutDirPath = '.tmp/test-fixtures/lib-custom-out-runtime';
    await fs.promises.rm(runtimeOutDirPath, { recursive: true, force: true });
    await buildWithPackagePath(
      fixtureDirPath,
      'lib',
      '--module-type',
      'esm',
      '--input',
      `${fixtureDirPath}/src/routes.ts`,
      '--out-dir',
      runtimeOutDirPath
    );
    const runtimeFileNames = await fs.promises.readdir(runtimeOutDirPath);
    expect(runtimeFileNames.toSorted()).toEqual([
      'helper.d.ts',
      'helper.js',
      'helper.js.map',
      'routes.d.ts',
      'routes.js',
      'routes.js.map',
    ]);
    expect(fs.existsSync(`${fixtureDirPath}/dist`)).toBe(false);

    const typesOutDirPath = '.tmp/test-fixtures/lib-custom-out-types';
    await fs.promises.rm(typesOutDirPath, { recursive: true, force: true });
    await buildWithPackagePath(
      fixtureDirPath,
      'lib',
      '--declaration-only',
      '--input',
      `${fixtureDirPath}/src/routes.ts`,
      '--out-dir',
      typesOutDirPath
    );
    const typesFileNames = await fs.promises.readdir(typesOutDirPath);
    expect(typesFileNames.toSorted()).toEqual(['helper.d.ts', 'routes.d.ts']);
    expect(fs.existsSync(`${fixtureDirPath}/configured-types`)).toBe(false);

    const failedRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/src/routes.ts`,
      '--out-dir',
      `${fixtureDirPath}/src`
    );
    // The input lives inside the requested output directory, so the input guard rejects it first.
    expect(failedRet.stderr.toString()).toContain('must not contain the input file');
    expect(failedRet.status).not.toBe(0);
    expect(fs.existsSync(`${fixtureDirPath}/src/routes.ts`)).toBe(true);

    // An input outside `src` still must not be erased by the output directory.
    await fs.promises.mkdir(`${fixtureDirPath}/scripts`, { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/scripts/main.ts`, 'export const main = 1;\n');
    const containedRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/scripts/main.ts`,
      '--out-dir',
      `${fixtureDirPath}/scripts`
    );
    expect(containedRet.stderr.toString()).toContain('must not contain the input file');
    expect(containedRet.status).not.toBe(0);
    expect(fs.existsSync(`${fixtureDirPath}/scripts/main.ts`)).toBe(true);

    // The default `dist` is removed too, so an input inside it must be refused.
    await fs.promises.mkdir(`${fixtureDirPath}/dist`, { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/dist/main.ts`, 'export const main = 1;\n');
    const defaultRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/dist/main.ts`
    );
    expect(defaultRet.stderr.toString()).toContain('must not contain the input file');
    expect(defaultRet.status).not.toBe(0);
    expect(fs.existsSync(`${fixtureDirPath}/dist/main.ts`)).toBe(true);

    // An alias of `src` that differs only by symlink must not bypass the guard either.
    await fs.promises.symlink('src', `${fixtureDirPath}/src-link`);
    const aliasRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/scripts/main.ts`,
      '--out-dir',
      `${fixtureDirPath}/src-link`
    );
    expect(aliasRet.stderr.toString()).toContain('must not be inside the source directory');
    expect(aliasRet.status).not.toBe(0);
    expect(fs.existsSync(`${fixtureDirPath}/src/routes.ts`)).toBe(true);

    // A not-yet-existing directory beneath a symlinked `src` alias resolves into `src` as well.
    const nestedAliasRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/scripts/main.ts`,
      '--out-dir',
      `${fixtureDirPath}/src-link/generated`
    );
    expect(nestedAliasRet.stderr.toString()).toContain('must not be inside the source directory');
    expect(nestedAliasRet.status).not.toBe(0);
    expect(fs.existsSync(`${fixtureDirPath}/src/generated`)).toBe(false);

    // An output symlink lexically inside `src` must be refused even though it resolves outside, which
    // only the lexical half of the containment check catches. Its target must exist, or the canonical
    // half would already reject it.
    await fs.promises.mkdir(`${fixtureDirPath}/outside-output`, { recursive: true });
    await fs.promises.symlink('../outside-output', `${fixtureDirPath}/src/output-link`);
    const outwardLinkRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/scripts/main.ts`,
      '--out-dir',
      `${fixtureDirPath}/src/output-link`
    );
    expect(outwardLinkRet.stderr.toString()).toContain('must not be inside the source directory');
    expect(outwardLinkRet.status).not.toBe(0);
    expect(fs.lstatSync(`${fixtureDirPath}/src/output-link`).isSymbolicLink()).toBe(true);
    await fs.promises.unlink(`${fixtureDirPath}/src/output-link`);

    // An output directory holding its own package.json is another package, so it must be refused.
    const victimDirPath = '.tmp/test-fixtures/lib-custom-out-victim';
    await fs.promises.rm(victimDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${victimDirPath}/src`, { recursive: true });
    await fs.promises.writeFile(`${victimDirPath}/package.json`, JSON.stringify({ name: 'victim' }));
    await fs.promises.writeFile(`${victimDirPath}/src/important.ts`, 'export const important = 1;\n');
    const victimRet = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'lib',
      '--input',
      `${fixtureDirPath}/scripts/main.ts`,
      '--out-dir',
      victimDirPath
    );
    expect(victimRet.stderr.toString()).toContain('contains a package.json');
    expect(victimRet.status).not.toBe(0);
    expect(fs.existsSync(`${victimDirPath}/src/important.ts`)).toBe(true);
  });

  it('lib with glob --input builds every matched module as an entry', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/lib-glob-input';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src/sub`, { recursive: true });
    await fs.promises.writeFile(
      `${fixtureDirPath}/package.json`,
      JSON.stringify({
        type: 'module',
      })
    );
    await fs.promises.writeFile(
      `${fixtureDirPath}/tsconfig.json`,
      JSON.stringify({
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          strict: true,
          target: 'es2022',
        },
        include: ['src/**/*'],
      })
    );
    await fs.promises.writeFile(`${fixtureDirPath}/src/index.ts`, 'export function main(): number {\n  return 1;\n}\n');
    // Not imported from index.ts, so a single-entry build would drop its exports.
    await fs.promises.writeFile(`${fixtureDirPath}/src/schemas.ts`, 'export const schema = { id: 1 };\n');
    await fs.promises.writeFile(
      `${fixtureDirPath}/src/sub/util.ts`,
      'export function util(): number {\n  return 2;\n}\n'
    );
    await fs.promises.writeFile(`${fixtureDirPath}/src/ambient.d.ts`, 'declare const AMBIENT: string;\n');
    // A broken symlink matched by the glob must be skipped, not crash the build.
    await fs.promises.symlink('missing.ts', `${fixtureDirPath}/src/broken.ts`);

    await buildWithPackagePath(
      fixtureDirPath,
      'lib',
      '--module-type',
      'esm',
      '--input',
      `${fixtureDirPath}/src/**/*.ts`
    );

    await expectFileExists(`${fixtureDirPath}/dist/index.js`);
    await expectFileExists(`${fixtureDirPath}/dist/schemas.js`);
    await expectFileExists(`${fixtureDirPath}/dist/schemas.d.ts`);
    await expectFileExists(`${fixtureDirPath}/dist/sub/util.js`);
    expect(fs.existsSync(`${fixtureDirPath}/dist/ambient.js`)).toBe(false);
    expect(fs.existsSync(`${fixtureDirPath}/dist/broken.js`)).toBe(false);

    const ret = await spawnAsync(
      'node',
      ['-e', "import('./dist/schemas.js').then((mod) => process.exit(mod.schema.id === 1 ? 0 : 1))"],
      { cwd: fixtureDirPath }
    );
    expect(ret.status).toBe(0);

    // A brace alternation expands to each listed entry.
    const braceOutDirPath = '.tmp/test-fixtures/lib-glob-input-brace';
    await buildWithPackagePath(
      fixtureDirPath,
      'lib',
      '--declaration-only',
      '--input',
      `${fixtureDirPath}/src/{index,schemas}.ts`,
      '--out-dir',
      braceOutDirPath
    );
    expect(fs.readdirSync(braceOutDirPath).toSorted()).toEqual(['index.d.ts', 'schemas.d.ts']);
  });

  it('functions fails on conflicting entry names instead of silently dropping one', async () => {
    const fixtureDirPath = '.tmp/test-fixtures/functions-conflicting-entries';
    await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src/one`, { recursive: true });
    await fs.promises.mkdir(`${fixtureDirPath}/src/two`, { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/package.json`, JSON.stringify({ type: 'module' }));
    await fs.promises.writeFile(`${fixtureDirPath}/src/index.ts`, 'export const main = 1;\n');
    await fs.promises.writeFile(`${fixtureDirPath}/src/one/handler.ts`, 'export const marker = "one";\n');
    await fs.promises.writeFile(`${fixtureDirPath}/src/two/handler.ts`, 'export const marker = "two";\n');

    const ret = await buildWithPackagePathAndGetStatus(
      fixtureDirPath,
      'functions',
      '--input',
      `${fixtureDirPath}/src/index.ts`,
      '--input',
      `${fixtureDirPath}/src/one/handler.ts`,
      '--input',
      `${fixtureDirPath}/src/two/handler.ts`
    );
    expect(ret.status).not.toBe(0);
  });

  it('lib-react-ts-entry', async () => {
    const dirName = 'lib-react-ts-entry';
    await buildWithCommand(dirName, 'lib', '--module-type', 'both');

    const [cjsCode, esmCode] = await Promise.all([
      fs.promises.readFile(`test/fixtures/${dirName}/dist/component.cjs`, 'utf8'),
      fs.promises.readFile(`test/fixtures/${dirName}/dist/component.js`, 'utf8'),
    ]);
    expect(cjsCode).to.includes('use client');
    expect(esmCode).to.includes('use client');
    expect(cjsCode).to.includes('require("@scope/dep")');
    expect(esmCode).to.includes('from"@scope/dep"');

    await expectFileExists(`test/fixtures/${dirName}/dist/index.cjs`);
    await expectFileExists(`test/fixtures/${dirName}/dist/index.js`);
    await expectPathDoesNotExist(`test/fixtures/${dirName}/dist/src`);
    await expectPathDoesNotExist(`test/fixtures/${dirName}/dist/node_modules`);
    await expectDeclarationFiles(dirName, {
      'component.d.ts': 'export declare function Component(): import("react/jsx-runtime").JSX.Element;',
      'index.d.ts': "export { Component } from './component';",
    });
  });
});

async function buildAndRunApp(dirName: string, subCommand: string, ...options: string[]): Promise<void> {
  await buildWithCommand(dirName, subCommand, ...options);

  const [code] = await Promise.all([
    fs.promises.readFile(`test/fixtures/${dirName}/dist/index.js`, 'utf8'),
    fs.promises.rm(`test/fixtures/${dirName}/node_modules/lodash.compact`, { recursive: true, force: true }),
  ]);
  expect(code).to.includes('lodash.chunk');
  expect(code).to.not.includes('lodash.compact');
  expect(code).to.includes('lodash.concat');
  await runApp(dirName);
}

async function buildWithCommand(dirName: string, subCommand: string, ...options: string[]): Promise<void> {
  await buildWithPackagePath(`test/fixtures/${dirName}`, subCommand, ...options);
}

function createCjsConsumerEntry(name: string): string {
  return `#!/usr/bin/env node
import { createRequire } from 'node:module';
import { describe } from 'cjs-dep';
import getEntryPoint from 'dual-dep';

const require = createRequire(import.meta.url);
process.stdout.write(['${name}', describe(), typeof require('fs').readFileSync, getEntryPoint(), process.env.NODE_ENV].join(' '));
throw new Error('traced');
`;
}

function createStorePackage(name: string, version: string, code: string): Record<string, string> {
  const packagePath = getStorePackagePath(name, version);
  return {
    [`${packagePath}/package.json`]: JSON.stringify({
      name,
      version,
      type: 'module',
      exports: { types: './index.d.ts', default: './lib/index.js' },
    }),
    [`${packagePath}/index.d.ts`]:
      'export declare function getVersion(): string;\nexport declare function getInnerVersion(): string;\n',
    [`${packagePath}/lib/index.js`]: code,
    // Published packages may have subdirectories with a package.json of their own (e.g. preact/hooks).
    [`${packagePath}/lib/package.json`]: JSON.stringify({ name: 'inner', version: '0.1.0', type: 'module' }),
  };
}

function getStorePackagePath(name: string, version: string): string {
  return `${name}-${version}/node_modules/${name}`;
}

async function writeFixtureFiles(fixtureDirPath: string, files: Record<string, string>): Promise<void> {
  for (const [filePath, content] of Object.entries(files)) {
    await fs.promises.mkdir(path.dirname(`${fixtureDirPath}/${filePath}`), { recursive: true });
    await fs.promises.writeFile(`${fixtureDirPath}/${filePath}`, content);
  }
}

async function writeAutoInlineFixture(fixtureDirPath: string): Promise<void> {
  await fs.promises.rm(fixtureDirPath, { recursive: true, force: true });
  await fs.promises.mkdir(`${fixtureDirPath}/src`, { recursive: true });
  await fs.promises.writeFile(`${fixtureDirPath}/package.json`, JSON.stringify({}));
  await fs.promises.writeFile(`${fixtureDirPath}/src/index.ts`, `process.stdout.write(process.env.A ?? 'missing');\n`);
}

/**
 * `--auto-inline` only inlines variables it loads itself, so `A` must be absent from the build
 * process's own environment for these tests to prove that fnox supplied it.
 */
function environmentWithoutA(): NodeJS.ProcessEnv {
  const env = createFixtureCommandEnv();
  delete env.A;
  return env;
}

async function buildWithPackagePath(packagePath: string, subCommand: string, ...options: string[]): Promise<void> {
  const buildRet = await buildWithPackagePathAndGetStatus(packagePath, subCommand, ...options);
  expect(buildRet.status).toBe(0);
}

async function buildWithPackagePathInEnv(
  packagePath: string,
  env: NodeJS.ProcessEnv,
  subCommand: string,
  ...options: string[]
): Promise<void> {
  const buildRet = await spawnBuild(packagePath, env, subCommand, options);
  expect(buildRet.status).toBe(0);
}

async function buildWithPackagePathAndGetStatus(
  packagePath: string,
  subCommand: string,
  ...options: string[]
): Promise<Awaited<ReturnType<typeof spawnAsync>>> {
  return spawnBuild(packagePath, createFixtureCommandEnv(), subCommand, options);
}

async function spawnBuild(
  packagePath: string,
  fixtureEnv: NodeJS.ProcessEnv,
  subCommand: string,
  options: string[]
): Promise<Awaited<ReturnType<typeof spawnAsync>>> {
  await fs.promises.rm(`${packagePath}/node_modules`, { recursive: true, force: true });
  const installRet = await spawnAsync('bun', ['install', `--config=${bunfigPath}`], {
    cwd: packagePath,
    env: fixtureEnv,
    stdio: 'inherit',
  });
  expect(installRet.status).toBe(0);
  return runBuild(packagePath, fixtureEnv, subCommand, options);
}

async function runBuild(
  packagePath: string,
  fixtureEnv: NodeJS.ProcessEnv,
  subCommand: string,
  options: string[]
): Promise<Awaited<ReturnType<typeof spawnAsync>>> {
  // stderr is piped so that a failure can be attributed to the guard that rejected it.
  return spawnAsync('bun', ['run', 'start', subCommand, path.resolve(packagePath), ...options], {
    env: fixtureEnv,
    stdio: ['inherit', 'inherit', 'pipe'],
  });
}

function createFixtureCommandEnv(): NodeJS.ProcessEnv {
  const fixtureEnv = { ...process.env };
  removeNpmAndYarnEnvironmentVariables(fixtureEnv);
  delete fixtureEnv.CI;
  delete fixtureEnv.GITHUB_ACTIONS;
  delete fixtureEnv.GITHUB_EVENT_NAME;
  delete fixtureEnv.GITHUB_EVENT_PATH;
  return fixtureEnv;
}

async function readGeneratedCode(filePath: string): Promise<string> {
  const code = await fs.promises.readFile(filePath, 'utf8');
  return code.split('\n//# sourceMappingURL=')[0] ?? code;
}

async function runApp(dirName: string): Promise<void> {
  const execRet = await spawnAsync('node', ['dist/index.js'], { cwd: `test/fixtures/${dirName}` });
  expect(execRet.status).toBe(0);
}

async function expectDeclarationFiles(dirName: string, expectedDeclarations: Record<string, string>): Promise<void> {
  const fixtureDirPath = `test/fixtures/${dirName}`;
  await Promise.all(
    Object.entries(expectedDeclarations).map(async ([fileName, expected]) => {
      const declaration = await fs.promises.readFile(`${fixtureDirPath}/dist/${fileName}`, 'utf8');
      expect(declaration.trim()).toBe(expected);
    })
  );
  const fixtureFileNames = await fs.promises.readdir(fixtureDirPath);
  const tempConfigFiles = fixtureFileNames.filter((fileName) => fileName.startsWith('.build-ts-tsgo.'));
  expect(tempConfigFiles).toEqual([]);
}

async function expectFileExists(filePath: string): Promise<void> {
  await expect(fs.promises.stat(filePath)).resolves.toBeDefined();
}

async function expectPathDoesNotExist(filePath: string): Promise<void> {
  await expect(fs.promises.stat(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
}
