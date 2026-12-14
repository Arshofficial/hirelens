// Minimal static server for the exported site (e2e only).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = join(process.cwd(), "out");
const port = Number(process.env.PORT ?? 3000);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".txt": "text/plain", ".ico": "image/x-icon" };

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  // Live Apply e2e: a stand-in employer application form.
  const forms = { "/e2e-test-form.html": "test-employer-form.html", "/e2e-ashby-form.html": "test-ashby-form.html", "/e2e-components-form.html": "test-components-form.html", "/e2e-greenhouse-form.html": "test-greenhouse-form.html", "/e2e-lever-form.html": "test-lever-form.html", "/e2e-smartrecruiters-form.html": "test-smartrecruiters-form.html", "/e2e-comeet-form.html": "test-comeet-form.html" };
  if (forms[path]) {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(await readFile(join(process.cwd(), "e2e", forms[path])));
  }
  let file = join(root, path);
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  } catch {
    file = join(root, "404.html");
  }
  try {
    const body = await readFile(file);
    res.writeHead(file.endsWith("404.html") ? 404 : 200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(port, () => console.log(`static on ${port}`));
