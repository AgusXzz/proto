'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { captureProtoSchema } = require('../src/protoManifestWriter');

test('uses the saved schema snapshot instead of reparsing proto files', async (context) => {
   const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'proto-manifest-'));
   context.after(() => fs.rm(outputDir, { recursive: true, force: true }));

   const snapshot = {
      files: {
         Sample: {
            sha256: 'saved-hash',
            schema: {
               'Sample.Entry': {
                  kind: 'message',
                  fields: {},
                  options: {},
               },
            },
         },
      },
   };
   await fs.writeFile(
      path.join(outputDir, '.manifest.json'),
      JSON.stringify(snapshot)
   );

   assert.deepEqual(await captureProtoSchema(outputDir), snapshot.files);
});
