// Builds the demo page into pages/dist: inlines the minified ESM bundle of src/ into page.html and copies the static assets.
// Usage: bun pages/build.ts (or `just pages`)
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const HERE = import.meta.dir;
const OUT = join(HERE, "dist");

const built = await Bun.build({ entrypoints: [join(HERE, "..", "src", "index.ts")], minify: true, format: "esm" });
if (!built.success) throw new Error(built.logs.join("\n"));
const [artifact] = built.outputs;
if (artifact === undefined) throw new Error("no bundle output");
const lib = (await artifact.text()).trim();
if (/<\/script/i.test(lib)) throw new Error("the bundle contains </script and cannot be inlined as is");

const page = await Bun.file(join(HERE, "page.html")).text();
const marker = "/*__QUAD_QR_LIB__*/";
if (page.split(marker).length !== 2) throw new Error("page.html must contain the library marker exactly once");
// A function replacement keeps "$" sequences of the bundle literal.
const html = page.replace(marker, () => lib);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
await Bun.write(join(OUT, "index.html"), html);
cpSync(join(HERE, "fonts"), join(OUT, "fonts"), { recursive: true });
cpSync(join(HERE, "og.png"), join(OUT, "og.png"));
console.log(`pages/dist/index.html ${html.length} bytes (library ${lib.length} bytes)`);
