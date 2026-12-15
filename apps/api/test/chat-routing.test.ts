import { describe, expect, it } from "vitest";
import { routeIntent } from "../src/pool/assistant.js";
import { careerMap } from "../src/pool/suggest.js";
import { conversePrompt } from "../src/services/prompts.js";
import { setup } from "./helpers.js";

// Open-ended chat is the main way people use Hirelens AI: every phrasing below must land on the right path.
// job_code / help / find_jobs (search) / jobs_for_resume (rank pool by resume) / ask_documents (cited answer from their files) / converse (AI advice)
const CASES: [string, string][] = [
// job searches (find_jobs)
 ["react developer jobs in bangalore","find_jobs"],["remote python roles","find_jobs"],["data engineer noida","find_jobs"],["any openings at microsoft?","find_jobs"],
 ["show me sharepoint jobs","find_jobs"],["frontend internships","find_jobs"],["devops jobs with kubernetes in pune","find_jobs"],["jobs posted today","find_jobs"],
 ["are there any remote java jobs?","find_jobs"],["looking for node.js backend positions in gurgaon","find_jobs"],
 // personal picks (jobs_for_resume / find_jobs personal)
 ["jobs that match my resume","jobs_for_resume"],["what are my best matches","jobs_for_resume"],["top 5 jobs for me","jobs_for_resume"],["which job should I apply to first?","jobs_for_resume"],
 ["recommend me a few roles","jobs_for_resume"],["best react jobs for me","find_jobs"],["show remote jobs that fit my profile","find_jobs"],["give me the single best job for me","jobs_for_resume"],
 ["what jobs am I qualified for?","jobs_for_resume"],["find me something that matches my experience","jobs_for_resume"],
 // career change / advice (converse)
 ["I want a career change, suggest me which one can i easily hop in?","converse"],["I'm tired of frontend, what else could I do?","converse"],
 ["how do I become a data engineer?","converse"],["is it a good time to switch to AI/ML?","converse"],["what should I learn next to get a better job?","converse"],
 ["how can I improve my chances of getting hired?","converse"],["which skills are in demand right now?","converse"],["can I move into product management?","converse"],
 ["how do I prepare for a system design interview?","converse"],["what salary should I ask for?","converse"],["should I take a job abroad?","converse"],
 ["hi","converse"],["thanks!","converse"],["I just got laid off, where do I start?","converse"],["write me a cover letter for this","converse"],
 // own documents (ask_documents)
 ["what's in my resume?","ask_documents"],["summarise my experience","ask_documents"],["have I worked with Azure?","ask_documents"],["what are my strongest skills?","ask_documents"],
 ["how many years of experience do I have?","ask_documents"],
 // job id / help
 ["HL-VPR8MGN","job_code"],["tell me about HL-HNZ9QUC","job_code"],["help","help"],["what can you do","help"],
["need a job asap, anything in delhi for a fresher","find_jobs"],["UI/UX designer jobs","find_jobs"],["work from home jobs for java developers","find_jobs"],
 ["companies hiring in hyderabad","find_jobs"],["I want remote work","find_jobs"],["entry level QA roles","find_jobs"],["latest jobs","find_jobs"],
 ["where should I apply with my resume?","jobs_for_resume"],["am I a good fit for any of these?","jobs_for_resume"],["what roles suit my resume?","jobs_for_resume"],
 ["top 3 matches","jobs_for_resume"],["which openings fit me best in bangalore","find_jobs"],["any good remote jobs for me?","find_jobs"],
 ["I don't want to code anymore, what can I do?","converse"],["what's a realistic next step after 4 years as a developer?","converse"],
 ["is it worth learning rust?","converse"],["how do I negotiate an offer?","converse"],["help me write a LinkedIn summary","converse"],
 ["should I do an MBA?","converse"],["what do recruiters look for?","converse"],["explain what a data engineer does","converse"],
 ["I want to move abroad for work","converse"],["can I become a product manager without an MBA?","converse"],["good morning","converse"],
 ["which of my projects is most impressive?","ask_documents"],["what did I do at Cars24?","ask_documents"],["list the skills on my cv","ask_documents"],
 ["do I know docker?","ask_documents"],["HL-ABC1234 match it","job_code"],["how does this app work","help"],
];

describe("chat routing for open-ended messages", () => {
  it.each(CASES)("%s → %s", (msg, kind) => {
    expect(routeIntent(msg).kind).toBe(kind);
  });
  it("personal searches keep only the WHAT, ranked by fit", () => {
    expect(routeIntent("best react jobs for me")).toEqual({ kind: "find_jobs", query: "react", personal: true });
    expect(routeIntent("which openings fit me best in bangalore")).toEqual({ kind: "find_jobs", query: "bangalore", personal: true });
  });
});

describe("career-change advice is grounded in the resume and the live pool", () => {
  it("maps role families by skill transfer and live jobs, and puts them in the prompt", async () => {
    const t = await setup();
    await t.db.query(
      "insert into public.postings (job_code, source, external_id, title, company, location, remote, url, description, tags) values ('HL-TESTCA1','test','t1','Test Data Engineer','Test Co','Pune, India',false,'https://example.com/t1','Test posting: data engineer with SQL, Python, Airflow','{}')",
    );
    const map = await careerMap(t.db, "Test Candidate. React, TypeScript, Next.js, Node.js, SQL, Python, Azure, Docker.");
    const data = map.find((m) => m.label === "Data")!;
    expect(map[0]!.transfer).toBeGreaterThanOrEqual(data.transfer); // sorted easiest first
    expect(data).toMatchObject({ role: "data engineer", have: expect.arrayContaining(["SQL", "Python"]), liveJobs: 1 });
    expect(data.missing).toEqual(expect.arrayContaining(["Spark"]));
    const prompt = conversePrompt({ message: "I want a career change", history: [], resume: { title: "Test", skills: ["React"] }, poolSize: 1, careers: map });
    expect(prompt).toContain("CAREER OPTIONS");
    expect(prompt).toMatch(/Data \(search: "data engineer"\): \d+% transfer · 1 live jobs/);
    await t.db.close();
  });
});
