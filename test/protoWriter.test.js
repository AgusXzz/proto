'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const protobuf = require('protobufjs');
const { writeProtoFiles } = require('../src/protoWriter');

test('preserves unchanged proto files and produces valid output', async (context) => {
   const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'proto-writer-'));
   context.after(() => fs.rm(outputDir, { recursive: true, force: true }));

   const decodedProtoMap = {
      Sample: [
         {
            name: 'Sample',
            type: 'message',
            content: 'message Sample { optional string value = 1; }',
         },
      ],
   };

   await writeProtoFiles(decodedProtoMap, outputDir);
   const outputPath = path.join(outputDir, 'Sample', 'Sample.proto');
   protobuf.loadSync(outputPath).resolveAll();

   const fixedTime = new Date('2000-01-01T00:00:00.000Z');
   await fs.utimes(outputPath, fixedTime, fixedTime);
   const before = await fs.stat(outputPath);
   await writeProtoFiles(decodedProtoMap, outputDir);
   const after = await fs.stat(outputPath);

   assert.equal(after.mtimeMs, before.mtimeMs);
});
