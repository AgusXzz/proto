'use strict';

const config = require('./config');

class HttpError extends Error {
   constructor(message, { url, status, cause } = {}) {
      super(message);
      this.name = 'HttpError';
      this.url = url;
      this.status = status;
      this.cause = cause;
   }
}

function sleep(ms) {
   return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch a URL as text, with timeout + retry with exponential backoff.
 * Replaces request-promise-native (deprecated, unmaintained, has open CVEs)
 * with native fetch, which every supported Node runtime already ships.
 *
 * `retries` is the number of attempts made after the initial request.
 * Exponential backoff: delay = baseDelay * (2 ^ (attempt - 1))
 * This prevents overwhelming the server during transient failures.
 */
async function fetchText(url, { retries = config.maxRetries } = {}) {
   if (!Number.isInteger(retries) || retries < 0) {
      throw new TypeError('retries must be a non-negative integer');
   }

   let lastError;
   const maxAttempts = retries + 1;

   for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(
         () => controller.abort(),
         config.requestTimeoutMs
      );

      try {
         const response = await fetch(url, {
            headers: config.headers,
            signal: controller.signal,
         });

         if (!response.ok) {
            throw new HttpError(
               `Request failed with status ${response.status}`,
               { url, status: response.status }
            );
         }

         return await response.text();
      } catch (err) {
         lastError = err;
         const isLastAttempt = attempt === maxAttempts;
         const retryable =
            !(err instanceof HttpError) ||
            err.status === 408 ||
            err.status === 429 ||
            err.status >= 500;
         const reason = err.name === 'AbortError' ? 'timed out' : err.message;
         console.warn(
            `[httpClient] attempt ${attempt}/${maxAttempts} for ${url} failed: ${reason}`
         );

         if (!retryable || isLastAttempt) {
            if (err instanceof HttpError && !retryable) throw err;
            break;
         }

         if (!isLastAttempt) {
            // Exponential backoff: 2^(attempt-1) * baseDelay
            const backoffDelay = config.retryDelayMs * Math.pow(2, attempt - 1);
            await sleep(backoffDelay);
         }
      } finally {
         clearTimeout(timeout);
      }
   }

   throw new HttpError(`Failed to fetch ${url} after ${maxAttempts} attempts`, {
      url,
      status: lastError?.status,
      cause: lastError,
   });
}

module.exports = { fetchText, HttpError };
