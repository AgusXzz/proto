'use strict';

const fs = require('fs/promises');
const path = require('path');
const { buildProtoFile } = require('./protoImportResolver');
const config = require('./config');

async function writeProtoFiles(decodedProtoMap, outputDir = config.outputDir) {
   const protoNames = Object.keys(decodedProtoMap);

   if (!protoNames.length) {
      throw new Error('No proto definitions were extracted — nothing to write.');
   }

   // Create directories before writing; mkdir with recursive is idempotent.
   await Promise.all(
      protoNames.map(async (protoName) => {
         const dirName = path.join(outputDir, protoName);
         await fs.mkdir(dirName, { recursive: true });
      })
   );

   // Avoid touching unchanged files so scheduled runs create no noisy diffs.
   await Promise.all(
      protoNames.map(async (protoName) => {
         const fileContent = buildProtoFile(protoName, decodedProtoMap);
         const destinationPath = path.join(outputDir, protoName, `${protoName}.proto`);

         try {
            if ((await fs.readFile(destinationPath, 'utf8')) === fileContent) return;
         } catch (err) {
            if (err.code !== 'ENOENT') throw err;
         }

         console.log(`Generating ${protoName}.proto`);
         await fs.writeFile(destinationPath, fileContent);
      })
   );

   return protoNames.length;
}

module.exports = { writeProtoFiles };
