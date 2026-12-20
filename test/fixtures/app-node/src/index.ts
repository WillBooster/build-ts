import assert from 'node:assert';

import data from './data.json';
import csv from './data.csv';
import text from './message.txt';
import chunk from 'lodash.chunk';
import compact from 'lodash.compact';
import concat from 'lodash.concat';
import { toASCII } from 'node:punycode';

assert(JSON.stringify(chunk(['a', 'b', 'c', 'd'], 2)) === '[["a","b"],["c","d"]]');
assert(JSON.stringify(compact([0, 1, false, 2, '', 3])) === '[1,2,3]');
assert(JSON.stringify(concat([1], 2, [3], [4])) === '[1,2,3,4]');
assert(toASCII('mañana.com') === 'xn--maana-pta.com');
assert(data.ok);
assert.equal(csv, '\uFEFFname,value\n"one,two",3\n');
assert.equal(text, 'こんにちは!\n');
assert(process.env.A);
assert(Math.random() ? process.env.A : '0');
if (process.env.__BUILD_TS_KEEP_CONSOLE_TEST__) {
  console.log('removed');
  console.table(['removed']);
  console.info('info');
  console.warn('warn');
  console.error('error');
  console.debug('debug');
}

let initialized = false;
function logged(value: unknown, context: ClassDecoratorContext) {
  console.log(value);
  assert(context.kind === 'class');
  context.addInitializer(() => {
    initialized = true;
  });
}

@logged class A {}
assert(initialized);

class Derived extends A {
  @initialize value!: number;
  constructor(public label: string) {
    super();
  }
}

function initialize() {
  return () => 42;
}

const instance = new Derived('ok');
assert.equal(instance.label, 'ok');
assert.equal(instance.value, 42);
