'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const protobuf = require('protobufjs');
const config = require('./config');

function normalizeOptions(options) {
   if (!options) return {};
   return Object.keys(options)
      .sort()
      .reduce((normalized, key) => {
         const value = options[key];
         normalized[key] =
            value && typeof value === 'object' && !Array.isArray(value)
               ? normalizeOptions(value)
               : value;
         return normalized;
      }, Object.create(null));
}

function getProtoSchema(root) {
   const schema = Object.create(null);

   function visit(object) {
      for (const nested of object.nestedArray || []) {
         if (nested instanceof protobuf.Type) {
            const fields = Object.create(null);
            for (const field of nested.fieldsArray) {
               fields[field.name] = {
                  id: field.id,
                  type: field.type,
                  rule: field.rule || 'optional',
                  keyType: field.keyType || null,
                  oneof: field.partOf ? field.partOf.name : null,
                  options: normalizeOptions(field.options),
               };
            }
            schema[nested.fullName.replace(/^\./, '')] = {
               kind: 'message',
               fields,
               options: normalizeOptions(nested.options),
            };
         } else if (nested instanceof protobuf.Enum) {
            schema[nested.fullName.replace(/^\./, '')] = {
               kind: 'enum',
               values: { ...nested.values },
               options: normalizeOptions(nested.options),
            };
         }
         visit(nested);
      }
   }

   visit(root);
   return schema;
}

async function captureProtoSchema(outputDir = config.outputDir) {
   const snapshot = await readJson(path.join(outputDir, '.manifest.json'));
   if (
      snapshot?.files &&
      Object.values(snapshot.files).every((file) => file.schema)
   ) {
      return snapshot.files;
   }

   let entries;
   try {
      entries = await fs.readdir(outputDir, { withFileTypes: true });
   } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err;
   }

   const previous = {};
   for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const protoName = entry.name;
      const filePath = path.join(outputDir, protoName, `${protoName}.proto`);

      let source;
      try {
         source = await fs.readFile(filePath, 'utf8');
      } catch (err) {
         if (err.code === 'ENOENT') continue;
         throw err;
      }

      previous[protoName] = {
         schema: getProtoSchema(protobuf.parse(source).root),
         sha256: crypto.createHash('sha256').update(source).digest('hex'),
      };
   }

   return previous;
}

async function readProtoFile(filePath) {
   const source = await fs.readFile(filePath, 'utf8');
   return {
      schema: getProtoSchema(protobuf.parse(source).root),
      sha256: crypto.createHash('sha256').update(source).digest('hex'),
   };
}

function describeField(field) {
   const type = field.keyType ? `map<${field.keyType}, ${field.type}>` : field.type;
   const oneof = field.oneof ? `, oneof ${field.oneof}` : '';
   const options = formatOptions(field.options);
   return `${field.rule} ${type} (tag ${field.id}${oneof})${options}`;
}

function formatOptions(options) {
   const entries = Object.entries(options || {});
   if (!entries.length) return '';
   const formatted = entries
      .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
      .join(', ');
   return ` [${formatted}]`;
}

function describeDefinition(definition) {
   if (definition.kind === 'enum') {
      const values = Object.entries(definition.values)
         .map(([name, value]) => `  - \`${name} = ${value}\``)
         .join('\n');
      return values || '  - No values';
   }

   const fields = Object.entries(definition.fields)
      .map(([name, field]) => `  - \`${name}\`: ${describeField(field)}`)
      .join('\n');
   return fields || '  - No fields';
}

function compareDefinitions(previousFiles, currentFiles) {
   const changes = [];
   const protoNames = new Set([
      ...Object.keys(previousFiles),
      ...Object.keys(currentFiles),
   ]);

   for (const protoName of [...protoNames].sort()) {
      const previous = previousFiles[protoName]?.schema || {};
      const current = currentFiles[protoName]?.schema || {};
      const definitions = new Set([
         ...Object.keys(previous),
         ...Object.keys(current),
      ]);

      for (const name of [...definitions].sort()) {
         const before = previous[name];
         const after = current[name];
         if (!before) {
            changes.push(
               `- Added ${after.kind} \`${name}\`:\n${describeDefinition(after)}`
            );
            continue;
         }
         if (!after) {
            changes.push(
               `- Removed ${before.kind} \`${name}\`:\n${describeDefinition(before)}`
            );
            continue;
         }
         if (before.kind !== after.kind) {
            changes.push(`- Changed \`${name}\` from ${before.kind} to ${after.kind}.`);
            continue;
         }

         if (JSON.stringify(before.options) !== JSON.stringify(after.options)) {
            changes.push(
               `- Updated ${after.kind} options for \`${name}\`: ${JSON.stringify(before.options)} → ${JSON.stringify(after.options)}.`
            );
         }

         if (after.kind === 'message') {
            const fieldNames = new Set([
               ...Object.keys(before.fields),
               ...Object.keys(after.fields),
            ]);
            for (const fieldName of [...fieldNames].sort()) {
               const oldField = before.fields[fieldName];
               const newField = after.fields[fieldName];
               const fieldPath = `${name}.${fieldName}`;
               if (!oldField) {
                  changes.push(`- Added field \`${fieldPath}\`: ${describeField(newField)}.`);
               } else if (!newField) {
                  changes.push(`- Removed field \`${fieldPath}\`: ${describeField(oldField)}.`);
               } else if (JSON.stringify(oldField) !== JSON.stringify(newField)) {
                  changes.push(
                     `- Updated field \`${fieldPath}\`: ${describeField(oldField)} → ${describeField(newField)}.`
                  );
               }
            }
         } else {
            const valueNames = new Set([
               ...Object.keys(before.values),
               ...Object.keys(after.values),
            ]);
            for (const valueName of [...valueNames].sort()) {
               const oldValue = before.values[valueName];
               const newValue = after.values[valueName];
               const valuePath = `${name}.${valueName}`;
               if (oldValue === undefined) {
                  changes.push(`- Added enum value \`${valuePath} = ${newValue}\`.`);
               } else if (newValue === undefined) {
                  changes.push(`- Removed enum value \`${valuePath} = ${oldValue}\`.`);
               } else if (oldValue !== newValue) {
                  changes.push(`- Updated enum value \`${valuePath}\`: ${oldValue} → ${newValue}.`);
               }
            }
         }
      }
   }

   return changes;
}

async function readJson(filePath) {
   try {
      return JSON.parse(await fs.readFile(filePath, 'utf8'));
   } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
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
      `- **Current totals:** ${update.fileCount} proto files, ${update.definitionCount} definitions\n\n` +
      '### What changed\n\n' +
      (update.details.length ? `${update.details.join('\n')}\n` : '- No message, field, or enum changes detected.\n');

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
      if (err.code === 'ENOENT') return '';
      throw err;
   }
}

async function writeProtoManifest(
   decodedProtoMap,
   revision,
   outputDir = config.outputDir,
   capturedPrevious = null
) {
   const protoNames = Object.keys(decodedProtoMap).sort();
   const snapshotPath = path.join(outputDir, '.manifest.json');
   const previousSnapshot = await readJson(snapshotPath);
   const files = {};

   for (const protoName of protoNames) {
      const filePath = path.join(outputDir, protoName, `${protoName}.proto`);
      const parsed = await readProtoFile(filePath);
      const counts = Object.values(parsed.schema).reduce(
         (result, definition) => {
            result[definition.kind === 'message' ? 'messages' : 'enums'] += 1;
            result.definitions += 1;
            return result;
         },
         { messages: 0, enums: 0, definitions: 0 }
      );
      files[protoName] = { ...counts, ...parsed };
   }

   const previousFiles = capturedPrevious || previousSnapshot?.files || {};
   const previousNames = Object.keys(previousFiles).sort();
   const currentNameSet = new Set(protoNames);
   const previousNameSet = new Set(previousNames);
   const added = protoNames.filter((name) => !previousNameSet.has(name));
   const removed = previousNames.filter((name) => !currentNameSet.has(name));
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
   const details = compareDefinitions(previousFiles, files);

   const definitionCount = protoNames.reduce(
      (total, name) => total + files[name].definitions,
      0
   );
   const updatedDate = new Date().toISOString().slice(0, 10);
   const changeSummary =
      previousNames.length === 0
         ? 'Initial extraction'
         : details.length === 0
           ? !previousSnapshot
              ? 'Baseline saved; no schema changes detected'
              : 'No schema changes detected'
           : `${added.length} proto files added, ${changed.length} modified, ${removed.length} removed; ${details.length} schema changes`;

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
      '## What changed\n\n' +
      (details.length ? `${details.join('\n')}\n\n` : 'No message, field, or enum changes detected.\n\n') +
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
         details,
      },
      outputDir
   );
}

module.exports = { writeProtoManifest, captureProtoSchema };
