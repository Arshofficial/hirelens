/**
 * Walkthrough steps. Screenshots are real captures of the live app (personal details blurred).
 * Marker x/y are percentages of the screenshot. kind "tap" = a hand on a button you press;
 * kind "look" = an arrow at a region worth reading.
 */
export type Marker = { x: number; y: number; kind: "tap" | "look"; label: string; side?: "tl" | "tr" | "bl" | "br" };
export type Step = { id: string; n: string; title: string; action: string; body: string; img: string; alt: string; markers: Marker[] };

const pct = (px: number, total: number) => Math.round((px / total) * 1000) / 10;
/** Each shot is a 16:10 crop of a 1564×784 capture; markers are given in capture pixels. */
type Crop = [x0: number, y0: number, w: number];
const CROPS: Record<string, Crop> = {
  chat: [420, 8, 900],
  jobs: [460, 40, 850],
  matches: [366, 48, 832],
  report: [366, 48, 832],
  posting: [366, 48, 832],
  documents: [366, 140, 832],
  invite: [366, 140, 832],
};
const on = (shot: string) => (x: number, y: number) => {
  const [x0, y0, w] = CROPS[shot]!;
  return { x: pct(x - x0, w), y: pct(y - y0, w / 1.6) };
};

export const STEPS: Step[] = [
  {
    id: "chat",
    n: "01",
    title: "Start with a question",
    action: "Type a role, a skill or a Job ID.",
    body: "Your resume and your region sit right above the box, so every answer is about you.",
    img: "/walkthrough/chat.webp",
    alt: "Hirelens AI chat screen with a search box, resume and region chips, and suggestion chips below",
    markers: [
      { ...on("chat")(1100, 396), kind: "tap", label: "Ask in plain words", side: "tr" },
      { ...on("chat")(720, 443), kind: "tap", label: "One tap: best matches for your resume", side: "br" },
      { ...on("chat")(920, 356), kind: "look", label: "Set where you work from", side: "tl" },
      { ...on("chat")(885, 26), kind: "tap", label: "Switch to the full job pool", side: "br" },
    ],
  },
  {
    id: "jobs",
    n: "02",
    title: "Browse the live pool",
    action: "Search by keyword, city or Job ID.",
    body: "Fresh postings from public job boards and company career pages. Every job shows where it came from.",
    img: "/walkthrough/jobs.webp",
    alt: "Hirelens AI jobs tab showing pool stats, a search bar and a grid of job cards",
    markers: [
      { ...on("jobs")(830, 143), kind: "tap", label: "Search the whole pool", side: "bl" },
      { ...on("jobs")(1250, 143), kind: "tap", label: "Remote roles only", side: "tl" },
      { ...on("jobs")(880, 83), kind: "look", label: "Live pool stats", side: "tr" },
      { ...on("jobs")(565, 318), kind: "look", label: "Flags jobs outside your region", side: "br" },
    ],
  },
  {
    id: "matches",
    n: "03",
    title: "See what fits you",
    action: "Open My matches.",
    body: "Jobs ranked by the skills you have that each job asks for, plus meaning, not just keywords.",
    img: "/walkthrough/matches.webp",
    alt: "Your matches panel listing jobs with fit percentages and matched skills",
    markers: [
      { ...on("matches")(1136, 203), kind: "look", label: "A fit score on every job", side: "bl" },
      { ...on("matches")(552, 243), kind: "look", label: "Skills you already have", side: "br" },
      { ...on("matches")(717, 155), kind: "tap", label: "Hide weak matches", side: "tr" },
      { ...on("matches")(386, 155), kind: "tap", label: "Open to moving? Rank all equally", side: "tr" },
    ],
  },
  {
    id: "report",
    n: "04",
    title: "Read the reasons",
    action: "Open a match report.",
    body: "Each requirement is marked met, partial or missing, with a quote from your resume as proof. Quotes that can't be verified are removed.",
    img: "/walkthrough/report.webp",
    alt: "Match report with a score ring, must-have and nice-to-have requirements and quoted evidence",
    markers: [
      { ...on("report")(420, 178), kind: "look", label: "Overall fit out of 100", side: "br" },
      { ...on("report")(420, 350), kind: "look", label: "Met, partial or missing", side: "tr" },
      { ...on("report")(600, 398), kind: "look", label: "Proof quoted from your resume", side: "br" },
      { ...on("report")(826, 350), kind: "look", label: "Gaps, before you apply", side: "br" },
    ],
  },
  {
    id: "apply",
    n: "05",
    title: "Apply with AI",
    action: "Open a job, press Apply with AI.",
    body: "Hirelens AI prepares a tailored kit for that job. Finish it with ChatGPT or Claude, or download a PDF and apply yourself.",
    img: "/walkthrough/posting.webp",
    alt: "Job posting panel with tags, a job ID and the Apply with AI button",
    markers: [
      { ...on("posting")(439, 230), kind: "tap", label: "The one button on every job", side: "br" },
      { ...on("posting")(424, 169), kind: "look", label: "Short Job ID to share or search", side: "tr" },
    ],
  },
  {
    id: "documents",
    n: "06",
    title: "Keep it all in one place",
    action: "Open Documents.",
    body: "Your resume, saved jobs and every report, original and tailored, side by side.",
    img: "/walkthrough/documents.webp",
    alt: "Documents panel with the resume card, saved jobs with scores and match reports",
    markers: [
      { ...on("documents")(500, 175), kind: "look", label: "Your resume, private to you", side: "br" },
      { ...on("documents")(1038, 175), kind: "tap", label: "Replace it anytime", side: "bl" },
      { ...on("documents")(1108, 365), kind: "look", label: "Saved jobs keep their score", side: "bl" },
      { ...on("documents")(577, 654), kind: "tap", label: "Reopen any report", side: "tr" },
    ],
  },
  {
    id: "invite",
    n: "07",
    title: "Invite and earn",
    action: "Open Invite & earn.",
    body: "Share your code. When paid plans launch, you earn 10% of every payment from people you invite.",
    img: "/walkthrough/invite.webp",
    alt: "Invite and earn panel with a referral code, a copy link button and how rewards work",
    markers: [
      { ...on("invite")(630, 320), kind: "look", label: "Your personal HLR- code", side: "br" },
      { ...on("invite")(961, 356), kind: "tap", label: "Link fills the code in", side: "tr" },
      { ...on("invite")(597, 507), kind: "look", label: "10%, cash out from $20", side: "br" },
    ],
  },
];
