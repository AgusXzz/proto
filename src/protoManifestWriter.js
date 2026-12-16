'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const protobuf = require('protobufjs');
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

function getUpdatedProtoFiles(decodedProtoMap) {
   return Object.keys(decodedProtoMap).sort().reduce((files, protoName) => {
      const counts = countDefinitions(decodedProtoMap[protoName]);
      files[protoName] = {
         messages: counts.message,
         enums: counts.enum,
         definitions: decodedProtoMap[protoName].length,
      };
      return files;
   }, {});
}

async function hashFile(filePath) {
   const content = await fs.readFile(filePath);
   return crypto.createHash('sha256').update(content).digest('hex');
}

async function countProtoTypes(filePath, fallback) {
   try {
      const root = await protobuf.load(filePath);
      let messages = 0;
      let enums = 0;

      root.resolveAll();
      function visit(object) {
         for (const nested of object.nestedArray || []) {
            if (nested instanceof protobuf.Type) messages += 1;
            if (nested instanceof protobuf.Enum) enums += 1;
            visit(nested);
         }
      }
      visit(root);

      return { messages, enums, definitions: messages + enums };
   } catch (err) {
      return fallback;
   }
}

async function readJson(filePath) {
   try {
      return JSON.parse(await fs.readFile(filePath, 'utf8'));
   } catch (err) {
      return null;
   }
}

async function writeUpdatesLog(update, outputDir) {
   const updatesPath = path.resolve(outputDir, '..', 'UPDATES.md');
   const existing = await readTextOrEmpty(updatesPath);
   const header = '# Proto Updates\n\n';
   const sections = existing
      .replace(header, '')
      .split(/^## /m)
      .filter(Boolean)
      .filter(
         (section) =>
            !section.startsWith(`${update.date} - 2.3000.${update.revision}`)
      )
      .slice(0, 19)
      .map((section) => `## ${section.trim()}`);

   const latestSection =
      `## ${update.date} - 2.3000.${update.revision}\n\n` +
      `- **Summary:** ${update.summary}\n` +
      (update.added.length
         ? `- **Added:** ${update.added.map((name) => `\`${name}\``).join(', ')}\n`
         : '') +
      (update.changed.length
         ? `- **Changed:** ${update.changed.map((name) => `\`${name}\``).join(', ')}\n`
         : '') +
      (update.removed.length
         ? `- **Removed:** ${update.removed.map((name) => `\`${name}\``).join(', ')}\n`
         : '') +
      `- **Current totals:** ${update.fileCount} proto files, ${update.definitionCount} definitions\n`;

   await fs.writeFile(
      updatesPath,
      `${header}${latestSection}\n${sections.join('\n\n')}`.trimEnd() + '\n',
      'utf8'
   );
}

async function readTextOrEmpty(filePath) {
   try {
      return await fs.readFile(filePath, 'utf8');
   } catch (err) {
      return '';
   }
}

async function writeProtoManifest(
   decodedProtoMap,
   revision,
   outputDir = config.outputDir
) {
   const protoNames = Object.keys(decodedProtoMap).sort();
   const snapshotPath = path.join(outputDir, '.manifest.json');
   const previousSnapshot = await readJson(snapshotPath);
   const fallbackFiles = getUpdatedProtoFiles(decodedProtoMap);
   const files = {};

   for (const protoName of protoNames) {
      const filePath = path.join(outputDir, protoName, `${protoName}.proto`);
      const counts = await countProtoTypes(filePath, fallbackFiles[protoName]);
      files[protoName] = {
         ...counts,
         sha256: await hashFile(filePath),
      };
   }

   const previousFiles = previousSnapshot?.files || {};
   const previousNames = Object.keys(previousFiles).sort();
   const added = protoNames.filter((name) => !previousNames.includes(name));
   const removed = previousNames.filter((name) => !protoNames.includes(name));
   const changed = protoNames.filter(
      (name) =>
         previousFiles[name] &&
         previousFiles[name].sha256 !== files[name].sha256
   );
   const unchanged = protoNames.filter(
      (name) =>
         previousFiles[name] &&
         previousFiles[name].sha256 === files[name].sha256
   );

   const definitionCount = protoNames.reduce(
      (total, name) => total + files[name].definitions,
      0
   );
   const updatedDate = new Date().toISOString().slice(0, 10);
   const changeSummary =
      !previousSnapshot
         ? 'Initial extraction'
         : `${added.length} added, ${changed.length} changed, ${removed.length} removed`;

   const rows = protoNames.map(
      (name) =>
         `| \`${name}\` | ${files[name].messages} | ${files[name].enums} | ${files[name].definitions} |`
   );

   const content =
      '# WhatsApp Proto Definitions\n\n' +
      `> **Latest extraction:** ${updatedDate} | **WhatsApp Web:** \`2.3000.${revision}\`\n\n` +
      '## Update summary\n\n' +
      `| Proto files | Definitions | Added | Changed | Removed |\n` +
      `|---:|---:|---:|---:|---:|\n` +
      `| ${protoNames.length} | ${definitionCount} | ${added.length} | ${changed.length} | ${removed.length} |\n\n` +
      '## Changes\n\n' +
      (added.length
         ? `- **Added:** ${added.map((name) => `\`${name}\``).join(', ')}\n`
         : '- **Added:** None\n') +
      (changed.length
         ? `- **Changed:** ${changed.map((name) => `\`${name}\``).join(', ')}\n`
         : '- **Changed:** None\n') +
      (removed.length
         ? `- **Removed:** ${removed.map((name) => `\`${name}\``).join(', ')}\n`
         : '- **Removed:** None\n') +
      `- **Unchanged:** ${unchanged.length}\n\n` +
      '## Proto index\n\n' +
      '| Proto file | Messages | Enums | Definitions |\n' +
      '|---|---:|---:|---:|\n' +
      `${rows.join('\n')}\n\n` +
      '_Generated automatically by `npm start`; this page contains summaries only._\n';

   await fs.mkdir(outputDir, { recursive: true });
   await fs.writeFile(path.join(outputDir, 'README.md'), content, 'utf8');
   await fs.writeFile(
      snapshotPath,
      JSON.stringify(
         {
            revision,
            extractedAt: updatedDate,
            files,
         },
         null,
         2
      ) + '\n',
      'utf8'
   );

   await writeUpdatesLog(
      {
         date: updatedDate,
         revision,
         summary: changeSummary,
         added,
         changed,
         removed,
         fileCount: protoNames.length,
         definitionCount,
      },
      outputDir
   );
}

module.exports = { writeProtoManifest };
