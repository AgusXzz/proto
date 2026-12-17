'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildProtoFile } = require('../src/protoImportResolver');

test('resolves cross-file types using a shared type index', () => {
   const decodedProtoMap = {
      First: [
         {
            name: 'UsesSecond',
            type: 'message',
            content: 'message UsesSecond { optional SecondType value = 1; }',
         },
      ],
      Second: [
         {
            name: 'SecondType',
            type: 'message',
            content: 'message SecondType { optional string value = 1; }',
         },
      ],
   };

   const output = buildProtoFile('First', decodedProtoMap);

   assert.match(output, /import "\.\.\/Second\/Second\.proto";/);
   assert.match(output, /optional Second\.SecondType value = 1;/);
   assert.doesNotMatch(output, /Auto-generated placeholders/);
});
