# Repository Structure

Dependencies flow strictly in one direction: the CLI (`src/cli/`) and demo page (`pages/`) depend on the library entry (`src/index.ts`), which depends on the quad solver (`src/quad/`) and QR primitives (`src/qr/`). The library entry has no I/O and no runtime dependencies. `tests/quad.test.ts` enforces that `package.json` declares no runtime dependencies, that `src/index.ts` reaches only files under `src/`, that `src/cli/main.ts` reaches only `src/` and `package.json`, and that relative imports inside `src/` use `.js` (or `.json`) specifiers.

```
quad-qr/
  README.md / README-ja.md
  LICENSE               MIT License
  package.json          @kawaz/quad-qr: exports "." = dist/index.js (+ .d.ts), bin quad-qr = dist/cli/main.js, files = dist
  tsconfig.json         Type check of src, tests, scripts, pages (noEmit)
  tsconfig.build.json   Emit of src/ to dist/ (ESM .js and .d.ts; dist/ is ignored by VCS)
  .oxlintrc.json        oxlint TypeScript rules (no type assertions, no explicit any, no non-null assertions)
  justfile              test / check / build / pages / example / push
  .github/
    workflows/
      ci.yml            Runs just check, just test, and just build on push/PR to main
      pages.yml         Builds the demo page (just pages) and deploys pages/dist/ to GitHub Pages
      release.yml       Publishes @kawaz/quad-qr to npm when package.json changes on main with an unpublished version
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
      geometry.ts       Corner names (tl, tr, bl, br) and their frames, four-frame rotation, 1.3x fingertip disc offsets, fixed pattern map, coverCorner()
      solve.ts          Single-pass quad-QR solver (EC=L, shared mask, single GF(2) solve)
    cli/
      main.ts           CLI entry (the code as text, svg, or json to stdout; stderr only for errors)
  pages/
    build.ts            Bundles src/index.ts (minified ESM) inline into page.html and copies assets to pages/dist/ (ignored by VCS)
    page.html           Bilingual (EN/JA) interactive demo page template
    og.png              Open Graph preview image
    fonts/              Archivo.woff2, MartianMono.woff2, and SIL OFL 1.1 license files (OFL-*.txt)
  tests/
    decode.ts           Test-only independent QR decoder (RS + byte-mode parser)
    quad.test.ts        Core, solver, generate() API (including invalid contents and options), and dependency/import purity tests
    render.test.ts      toText() and toSvg() round-trip, defaults, and invalid options
    cli.test.ts         Subprocess CLI tests (outputs, help vs parser, invalid arguments)
  scripts/
    verify.ts           Dev verification: PNG rasterizer, disc cover painter, external readers (zxing-cpp via zxing-wasm, zbarimg, OpenCV)
    read_opencv.py      OpenCV QRCodeDetector & QRCodeDetectorAruco helper for verify.ts
  docs/
    DESIGN.md           Rationale for the fixed choices (disc, EC, versions, mask, margin, solver, API boundaries)
    STRUCTURE.md        This document
```
