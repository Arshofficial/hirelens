// Builds the extension into dist/ and zips it to apps/web/public/hirelens-extension.zip (served by the web app).
// `node build.mjs --test` builds dist-test/ pointed at the local test servers (API :8787, web :3000) for e2e tests.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const test = process.argv.includes("--test");
const out = test ? "dist-test" : "dist";
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/icons`, { recursive: true });
cpSync("src", out, { recursive: true });
cpSync("icons", `${out}/icons`, { recursive: true });
cpSync("../mobile/android/app/src/main/assets/hirelens-fill.js", `${out}/fill.js`); // one form filler for the app and the extension
if (test) {
  const m = JSON.parse(readFileSync(`${out}/manifest.json`, "utf8"));
  m.name = "Test Hirelens AI";
  // A fixed key gives the test build a known extension id (written to dist-test/id.txt).
  const { generateKeyPairSync, createHash } = await import("node:crypto");
  const der = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "der" });
  m.key = der.toString("base64");
  const id = [...createHash("sha256").update(der).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
  writeFileSync(`${out}/id.txt`, id);
  m.host_permissions = ["http://localhost/*"];
  m.content_scripts[0].matches = ["http://localhost:3000/*"];
  writeFileSync(`${out}/manifest.json`, JSON.stringify(m, null, 2));
  const p = readFileSync(`${out}/popup.js`, "utf8")
    .replace('"https://hirelens-api-oop3.onrender.com"', '"http://localhost:8787"')
    .replace('"https://hirelens-web.onrender.com"', '"http://localhost:3000"');
  writeFileSync(`${out}/popup.js`, p);
} else {
  execSync(`cd ${out} && rm -f ../../web/public/hirelens-extension.zip && zip -qr ../../web/public/hirelens-extension.zip .`);
}
console.log(`built ${out}/`);
