'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const acorn = require('acorn');
const { extractCrossRefs } = require('../src/crossRefExtractor');

test('indexes only direct string module references with identifier aliases', () => {
   const ast = acorn.parse(
      'moduleAlias = load("WAWebProtobufsE2E"); other = load(moduleName); object.alias = load("ignored");',
      { ecmaVersion: 'latest' }
   );

   assert.deepEqual(extractCrossRefs(ast), [
      { alias: 'moduleAlias', module: 'WAWebProtobufsE2E' },
   ]);
});
