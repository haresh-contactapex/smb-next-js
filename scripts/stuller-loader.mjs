// Node module-resolution hook for stuller-sync-shop-csv.mjs. The shop's src/ files import each other the way
// Next.js does (extensionless "./db", and "@/lib/..."), which plain Node cannot resolve. This adds the ".js"
// and maps "@/" to the app's src folder so the nightly job can reuse the app's own product export code.
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let srcDir = "";

export function initialize(data) {
  srcDir = data.srcDir;
}

const isFile = (p) => existsSync(p) && statSync(p).isFile();
function withExtension(p) {
  for (const candidate of [p, p + ".js", path.join(p, "index.js")]) {
    if (isFile(candidate)) return candidate;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  let base = null;
  if (specifier.startsWith("@/")) {
    base = path.join(srcDir, specifier.slice(2));
  } else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL && context.parentURL.startsWith("file:")) {
    base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
  }
  if (base) {
    const file = withExtension(base);
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
