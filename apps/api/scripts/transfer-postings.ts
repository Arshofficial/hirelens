/* eslint-disable no-console -- CLI script: prints progress for the person running it */
/**
 * Copy job postings (last 45 days) from the old database into the new one, keeping Job IDs.
 * Safe to re-run: postings already present are skipped.
 *
 * Usage (connection strings only in your shell, never in a file you commit):
 *   read -s OLD_DATABASE_URL && export OLD_DATABASE_URL
 *   read -s DATABASE_URL && export DATABASE_URL
 *   read -s SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY   (new project; SUPABASE_URL too)
 *   npm run transfer-postings -w @hirelens/api
 */
import { createDb } from "../src/db/index.js";
import { transferPostings } from "../src/pool/transfer.js";
import { setJobTextStore } from "../src/pool/jobtext.js";
import { SupabaseStorage } from "../src/services/storage.js";

const oldUrl = process.env.OLD_DATABASE_URL;
const newUrl = process.env.DATABASE_URL;
if (!oldUrl || !newUrl || oldUrl === newUrl) {
  console.error("Set OLD_DATABASE_URL (old project) and DATABASE_URL (new project) to two different databases.");
  process.exit(1);
}
// Full texts go to the new project's "jobs" bucket (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY of the NEW project).
if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
  const jobs = new SupabaseStorage(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, "jobs");
  await jobs.ensureBucket();
  setJobTextStore(jobs);
} else console.log("No SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY: full texts are cut to the summary.");
const days = Number(process.env.POOL_MAX_AGE_DAYS ?? 45);
const from = await createDb(oldUrl, 2);
const to = await createDb(newUrl, 2);
try {
  const r = await transferPostings(from, to, { maxAgeDays: days, onProgress: (c, s) => console.log(`checked ${s}, copied ${c}`) });
  console.log(`Done: ${r.copied} postings copied (${r.scanned - r.copied} were already there).`);
} finally {
  await from.close();
  await to.close();
}
