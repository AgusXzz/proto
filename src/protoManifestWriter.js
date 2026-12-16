'use strict';

const fs = require('fs/promises');
const path = require('path');
const config = require('./config');

function countDefinitions(entries) {
   return entries.reduce(
      (counts, entry) => {
         counts[entry.type] += 1;
         return counts;
      },
      { message: 0, enum: 0 }
   );
}

async function writeProtoManifest(
   decodedProtoMap,
   revision,
   outputDir = config.outputDir
) {
   const protoNames = Object.keys(decodedProtoMap).sort();
   const rows = protoNames.map((protoName) => {
      const counts = countDefinitions(decodedProtoMap[protoName]);
      return `| ${protoName} | ${counts.message} | ${counts.enum} |`;
   });

   const definitionCount = protoNames.reduce(
      (total, protoName) => total + decodedProtoMap[protoName].length,
      0
   );
   const updatedDate = new Date().toISOString().slice(0, 10);

   const content =
      '# WhatsApp Proto Definitions\n\n' +
      `- **Last extracted:** ${updatedDate}\n` +
      `- **WhatsApp Web version:** 2.3000.${revision}\n` +
      `- **Proto files:** ${protoNames.length}\n` +
      `- **Total definitions:** ${definitionCount}\n\n` +
      '## Available proto files\n\n' +
      '| Proto file | Messages | Enums |\n' +
      '|---|---:|---:|\n' +
      `${rows.join('\n')}\n`;

   await fs.mkdir(outputDir, { recursive: true });
   await fs.writeFile(path.join(outputDir, 'README.md'), content, 'utf8');
}

module.exports = { writeProtoManifest };
