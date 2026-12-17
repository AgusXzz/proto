'use strict';

const acorn = require('acorn');
const { parseScript } = require('meriyah');
const { fetchText } = require('./httpClient');
const { extractAllExpressions } = require('./astUtils');
const { fetchServiceWorkerInfo } = require('./serviceWorker');
const { measure } = require('./timing');

/**
 * One known WhatsApp quirk: this specific enum's type list is split across
 * two JS declarations, which breaks the simple module-body walk below.
 * Kept as an explicit, documented patch (same fix as the original script)
 * rather than a magic string with no explanation.
 */
const KNOWN_SOURCE_PATCHES = [
   { from: 'LimitSharing$Trigger', to: 'LimitSharing$TriggerType' },
];

function applyKnownPatches(source) {
   return KNOWN_SOURCE_PATCHES.reduce(
      (acc, { from, to }) => acc.replaceAll(from, to),
      source
   );
}

function parseBootstrapBundle(source) {
   try {
      return parseScript(source, { next: true, webcompat: true }).body;
   } catch (meriyahError) {
      if (process.env.DEBUG) {
         console.warn(
            `[moduleFinder] Meriyah fallback to Acorn: ${meriyahError.message}`
         );
      }

      try {
         return acorn.parse(source, { ecmaVersion: 'latest' }).body;
      } catch (acornError) {
         throw new Error(
            `Failed to parse bootstrap bundle as JavaScript: ${acornError.message}. ` +
               `Meriyah also rejected the bundle (${meriyahError.message}); ` +
               'the bundle format may have changed upstream.',
            { cause: acornError }
         );
      }
   }
}

/**
 * Downloads WhatsApp Web's bootstrap bundle, parses it, and returns only
 * the top-level module wrappers that define an `internalSpec` — i.e. the
 * protobuf message/enum definitions we actually want to decode.
 */
async function findAppModules() {
   const { revision, bootstrapScriptURL } = await measure(
      'fetch service worker',
      () => fetchServiceWorkerInfo()
   );
   const bundleSource = await measure(
      'fetch bootstrap bundle',
      () => fetchText(bootstrapScriptURL)
   );
   const patchedSource = applyKnownPatches(bundleSource);
   const parsedBody = await measure(
      'parse bootstrap bundle',
      () => parseBootstrapBundle(patchedSource)
   );
   const modulesWithSpec = await measure('find protobuf modules', () =>
      parsedBody.filter((node) => {
         const expressions = extractAllExpressions(node);
         return expressions.some((e) => e?.left?.property?.name === 'internalSpec');
      })
   );

   if (!modulesWithSpec.length) {
      throw new Error(
         'No modules containing "internalSpec" were found in the bootstrap bundle. ' +
            'WhatsApp may have changed their module wrapper format.'
      );
   }

   console.log(`Found ${modulesWithSpec.length} protobuf-bearing modules.`);
   return { modules: modulesWithSpec, revision };
}

module.exports = { findAppModules, parseBootstrapBundle };
