// Builds public/llms-full.txt (every doc page in one file, for AI assistants) from public/docs/*.md.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = join(import.meta.dirname, "..", "public");
const pages = ["how-it-works", "privacy", "terms", "pricing"];
const body = pages.map((p) => readFileSync(join(dir, "docs", `${p}.md`), "utf8").trim()).join("\n\n---\n\n");
writeFileSync(join(dir, "llms-full.txt"), `# Hirelens AI: full documentation\n\nSource: /docs/how-it-works.md, /docs/privacy.md, /docs/terms.md, /docs/pricing.md\n\n---\n\n${body}\n`);
console.log("llms-full.txt written");
