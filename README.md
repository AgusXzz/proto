# wa-proto-extractor

This Node.js project extracts WhatsApp Web protobuf definitions from the
running web application's JavaScript and writes them to `proto/*.proto`.

## Requirements

- Node.js 18 or newer (declared in `package.json`)
- `npm`
- Network access to `https://web.whatsapp.com`

## Setup

```sh
npm install
```

Run the focused regression tests with:

```sh
npm test
```

## Extract protobuf definitions

```sh
npm start
# Equivalent to: node index.js
```

The extractor reads `src/config.js`, downloads the current service worker and
bootstrap bundle, and writes the resolved definitions under `./proto`. Set
`DEBUG=1` to include a stack trace when extraction fails:

```sh
DEBUG=1 npm start
```

Use `PROFILE=1 npm start` to print per-stage timings when investigating a slow
extraction.

## Project layout

- `index.js` - extraction entry point
- `src/` - service-worker discovery, HTTP retries, AST parsing, and `.proto`
  generation
- `meriyah` parses the bootstrap bundle for speed; Acorn is retained as a
  compatibility fallback when the bundle uses unsupported syntax
- `proto/` - extracted `.proto` files plus human-readable `README.md` and
  machine-readable `.manifest.json` update state
- `UPDATES.md` - chronological, human-readable extraction changelog, including
  added/removed definitions and field or enum-value changes
- `src/config.js` - WhatsApp URL, HTTP, retry, and output-directory settings
- `.github/workflows/update-proto.yml` - scheduled daily extraction and commit
