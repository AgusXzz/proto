'use strict';

const { performance } = require('node:perf_hooks');

async function measure(label, operation) {
   if (!process.env.PROFILE) return operation();

   const startedAt = performance.now();
   try {
      return await operation();
   } finally {
      console.info(`[timing] ${label}: ${(performance.now() - startedAt).toFixed(0)}ms`);
   }
}

module.exports = { measure };
