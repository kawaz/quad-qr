# Repository Structure

Dependencies flow strictly downward (core ← library ← CLI), enforced by `tests/quad.test.ts`. The library entry (`src/index.ts`) has no I/O and no runtime dependency.

```
quad-qr/
  README.md / README-ja.md
  package.json          @kawaz/quad-qr: exports "." = dist/index.js (+ .d.ts), bin quad-qr = dist/cli/main.js, files = dist
  tsconfig.json         Type check of src, tests, scripts (no emit)
  tsconfig.build.json   Emit of src to dist/ (ESM .js and .d.ts; dist/ is ignored by VCS)
  justfile              test / check / build / example
  src/
    index.ts            Public library entry (pure, no I/O)
    generate.ts         generate(): public types, cyclic corner assignment, auto QR version selection, Result types
    render.ts           Pure toSvg() and toText() matrix renderers
    qr/
      tables.ts         ISO/IEC 18004 v5-9 EC-L tables, interleaving slots, UTF-8 byte-mode bit stream
      rs.ts             GF(256) arithmetic, Reed-Solomon encoder, bit-level parity matrix
      layout.ts         QR cell roles, zig-zag data placement, format/version BCH words, masks
    quad/
      gf2.ts            Bit-packed GF(2) Gaussian elimination
      geometry.ts       Corner names (tl, tr, bl, br) and their frames, four-frame rotation, 1.3x fingertip disc offsets, fixed pattern map
      solve.ts          Single-pass quad-QR solver (EC=L, shared mask, 1 GF(2) solve)
    cli/
      main.ts           CLI entry (one of text, svg, json to stdout)
  tests/
    decode.ts           Test-only independent QR decoder (RS + byte-mode parser)
    quad.test.ts        Core, solver, generate() API (including invalid contents and options), and dependency purity tests
    render.test.ts      toText() and toSvg() round-trip, defaults, and invalid options
    cli.test.ts         Subprocess CLI tests (outputs, help vs parser, invalid arguments)
  scripts/
    verify.ts           Dev verification: PNG rasterizer, disc cover painter, external readers
    read_opencv.py      OpenCV QRCodeDetector & QRCodeDetectorAruco helper for verify.ts
  docs/
    DESIGN.md           Reasons for the fixed choices (disc, EC, versions, mask, margin, solver)
    STRUCTURE.md        This document
```
