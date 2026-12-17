'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveMember } = require('../src/memberResolver');
const { applyOneofConstraints } = require('../src/messageSpecExtractor');

function access(group, name) {
   return {
      type: 'MemberExpression',
      object: {
         type: 'MemberExpression',
         property: { name: group },
      },
      property: { name },
   };
}

test('resolves long type-flag expressions without recursion', () => {
   let expression = access('TYPES', 'string');
   for (let index = 0; index < 20000; index += 1) {
      expression = {
         type: 'BinaryExpression',
         operator: '|',
         left: expression,
         right: access('FLAGS', index % 2 ? 'packed' : 'repeated'),
      };
   }

   const member = resolveMember({
      fieldName: 'value',
      elements: [{ value: 1 }, expression],
      messageName: 'Example',
      identifiers: {},
      crossRefs: [],
      modulesInfo: {},
      rename: (name) => name,
   });

   assert.equal(member.type, 'string');
   assert.equal(member.flags.length, 20000);
});

test('resolves map aliases through the prebuilt alias map', () => {
   const member = resolveMember({
      fieldName: 'items',
      elements: [
         { value: 4 },
         access('TYPES', 'map'),
         {
            type: 'ArrayExpression',
            elements: [
               { property: { name: 'string' } },
               { name: 'itemAlias' },
            ],
         },
      ],
      messageName: 'Example',
      identifiers: {},
      crossRefs: [],
      modulesInfo: {},
      rename: (name) => name,
      aliasMap: new Map([['itemAlias', { name: 'Item' }]]),
   });

   assert.equal(member.type, 'map<string, Item>');
});

test('groups oneof fields without losing unrelated fields', () => {
   const members = [
      { name: 'text', id: 1 },
      { name: 'image', id: 2 },
      { name: 'timestamp', id: 3 },
   ];
   const grouped = applyOneofConstraints(
      [
         {
            key: { name: '__oneofs__' },
            value: {
               type: 'ObjectExpression',
               properties: [
                  {
                     key: { name: 'content' },
                     value: {
                        elements: [{ value: 'text' }, { value: 'image' }],
                     },
                  },
               ],
            },
         },
      ],
      members
   );

   assert.deepEqual(grouped, [
      { name: 'timestamp', id: 3 },
      {
         name: 'content',
         type: '__oneof__',
         members: [
            { name: 'text', id: 1 },
            { name: 'image', id: 2 },
         ],
      },
   ]);
});

test('rejects oneof references to missing or duplicate fields', () => {
   const constraint = (names) => [
      {
         key: { name: '__oneofs__' },
         value: {
            type: 'ObjectExpression',
            properties: [
               {
                  key: { name: 'content' },
                  value: { elements: names.map((value) => ({ value })) },
               },
            ],
         },
      },
   ];

   assert.throws(
      () => applyOneofConstraints(constraint(['missing']), []),
      /references unknown field "missing"/
   );
   assert.throws(
      () =>
         applyOneofConstraints(
            constraint(['text', 'text']),
            [{ name: 'text' }]
         ),
      /appears in more than one oneof/
   );
});
