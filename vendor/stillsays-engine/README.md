# StillSays engine

A copy of `src/engine` from StillSays, the sister project that compares a
document with its translation or rewrite. What It Said uses one function of it,
`extractFacts`, to find amounts, dates, obligation words, conditions and
negations in a passage.

Version: 0.2.0

| File | SHA-256 |
|---|---|
| `engine.js` | `c29e0ebb4c7f5715df5df321a4ce520875486def3c8c9096993c60e19a5be749` |
| `engine.d.ts` | `3f428b69743f7d01e54b62d8a01eb1e3dade9af5be9ac6785c1874095cc095da` |
| `types.ts` | `11ffefda012ebe47ebdd53e0c4b46be12e4b03ad08b97faff303f540658c4516` |

`engine.js` is the whole engine as one module, bundled with esbuild and not
minified. `types.ts` is copied as it stands, and `engine.d.ts` declares the
functions for TypeScript.

Do not edit these files. To take a newer engine, run
`node scripts/vendor-engine.ts` beside a copy of StillSays, run the tests, and
then `npm run rebuild`. `node scripts/vendor-engine.ts --check` compares the
files with the checksums above.

Licence: MIT, Copyright (c) 2026 Pablo Bernabeu.
