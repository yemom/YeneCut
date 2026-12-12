// @ts-check
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const distDir = resolve(__dirname, "../dist");
const errors = [];
const warnings = [];

// 1. Check dist/index.html exists
const indexPath = resolve(distDir, "index.html");
if (!existsSync(indexPath)) {
  errors.push("MISSING: dist/index.html");
} else {
  const html = readFileSync(indexPath, "utf8");

  // 2. Check no .tsx references remain
  if (html.includes(".tsx")) {
    errors.push("CRITICAL: dist/index.html references a .tsx file. Entrypoint was not compiled.");
  }

  // 3. Extract script src references
  const scriptMatches = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)];
  for (const match of scriptMatches) {
    const src = match[1];
    if (src.startsWith("http") || src.startsWith("//")) continue;
    const cleanSrc = src.replace(/^\.\//, "").replace(/^\//, "");
    const refPath = resolve(distDir, cleanSrc);
    if (!existsSync(refPath)) {
      errors.push(`MISSING SCRIPT: referenced in index.html but not found: ${src} -> ${refPath}`);
    }
  }

  // 4. Extract link href references
  const linkMatches = [...html.matchAll(/<link[^>]+href=["']([^"']+)["']/g)];
  for (const match of linkMatches) {
    const href = match[1];
    if (href.startsWith("http") || href.startsWith("//") || href.startsWith("data:")) continue;
    const cleanHref = href.replace(/^\.\//, "").replace(/^\//, "");
    const refPath = resolve(distDir, cleanHref);
    if (!existsSync(refPath)) {
      warnings.push(`MISSING ASSET: link referenced in index.html not found: ${href}`);
    }
  }
}

// 5. Check manifest.json
const manifestPath = resolve(distDir, "manifest.json");
if (!existsSync(manifestPath)) {
  errors.push("MISSING: dist/manifest.json");
} else {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const main = manifest.main;
    if (!main) {
      errors.push("manifest.json missing 'main' field");
    } else {
      const mainPath = resolve(distDir, main);
      if (!existsSync(mainPath)) {
        errors.push(`manifest.main points to missing file: ${main}`);
      }
    }
  } catch (e) {
    errors.push(`manifest.json is invalid JSON: ${e instanceof Error ? e.message : e}`);
  }
}

// 6. Production separation: E2E-only proxy targets and test credentials must
//    never be bundled into the shipped plugin.
const forbiddenMarkers = ["127.0.0.1:8799", "e2e-test-token", "YENECUT_E2E_TOKEN"];
const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const full = resolve(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

for (const file of walk(distDir)) {
  if (!/\.(js|mjs|html|css|json)$/i.test(file)) continue;
  const content = readFileSync(file, "utf8");
  for (const marker of forbiddenMarkers) {
    if (content.includes(marker)) {
      errors.push(`E2E-ONLY CONTENT in production build: "${marker}" found in ${file}`);
    }
  }
}

if (warnings.length > 0) {
  console.warn("Validation Warnings:");
  warnings.forEach((w) => console.warn("  WARN", w));
}

if (errors.length > 0) {
  console.error("Build validation FAILED:");
  errors.forEach((e) => console.error("  ERROR", e));
  process.exit(1);
} else {
  console.log("OK: Build validation passed. dist/ is UXP-ready and contains all referenced assets.");
}
