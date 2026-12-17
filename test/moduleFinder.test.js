'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractAllExpressions } = require('../src/astUtils');
const { extractCrossRefs } = require('../src/crossRefExtractor');
const { parseBootstrapBundle } = require('../src/moduleFinder');

test('parses a bootstrap module into AST nodes consumed by the extractor', () => {
   const source =
      'load("WAWebProtobufsSample", function(e) {' +
      'var dependency; dependency = load("WAWebProtobufsCommon");' +
      'var Message = {}; Message.internalSpec = { value: [1, TYPES.STRING] };' +
      '});';
   const modules = parseBootstrapBundle(source);

   assert.equal(modules.length, 1);
   assert.ok(
      extractAllExpressions(modules[0]).some(
         (node) => node?.left?.property?.name === 'internalSpec'
      )
   );
   assert.deepEqual(extractCrossRefs(modules[0]), [
      { alias: 'dependency', module: 'WAWebProtobufsCommon' },
   ]);
});
