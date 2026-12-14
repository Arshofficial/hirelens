import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { resumeHtml, splitDates } from "@hirelens/shared";
import { extractResumeStyle, fontStack } from "../src/lib/resume-style.js";

/** A one-page PDF with positioned text in two fonts (regular + bold) and optional rule lines. */
function styledPdf(rows: { t: string; x: number; y: number; size: number; bold?: boolean }[], rules: number[] = [], font = "Times-Roman"): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const text = rows.map((r) => `BT /${r.bold ? "F2" : "F1"} ${r.size} Tf 1 0 0 1 ${r.x} ${r.y} Tm (${esc(r.t)}) Tj ET`).join("\n");
  const lines = rules.map((y) => `40 ${y} 515 0.8 re f`).join("\n");
  const content = `${text}\n${lines}`;
  const bold = font === "Times-Roman" ? "Times-Bold" : `${font}-Bold`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /${font} >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /${bold} >>`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}

describe("resume style", () => {
  it("reads fonts, sizes, centring, headings, rules and right-hand dates from a PDF", async () => {
    const pdf = styledPdf(
      [
        { t: "TEST PERSON", x: 230, y: 740, size: 20, bold: true },
        { t: "test.person@example.com | +91 90000 00000", x: 200, y: 720, size: 10 },
        { t: "WORK HISTORY", x: 54, y: 690, size: 12, bold: true },
        { t: "Test Engineer, Test Co", x: 54, y: 670, size: 10, bold: true },
        { t: "Jan 2022 - Present", x: 470, y: 670, size: 10 },
        { t: "Built test things for a test team every single day.", x: 54, y: 656, size: 10 },
        { t: "Shipped more test things that a test team needed.", x: 54, y: 642, size: 10 },
        { t: "Test Intern, Test Labs", x: 54, y: 624, size: 10, bold: true },
        { t: "Jun 2021 - Dec 2021", x: 466, y: 624, size: 10 },
        { t: "Helped with tests in a test lab for six test months.", x: 54, y: 610, size: 10 },
        { t: "STUDIES", x: 54, y: 580, size: 12, bold: true },
        { t: "Test Degree, Test University", x: 54, y: 560, size: 10, bold: true },
        { t: "2021", x: 520, y: 560, size: 10 },
      ],
      [686, 576],
    );
    const st = await extractResumeStyle(pdf, "application/pdf");
    expect(st).not.toBeNull();
    expect(st!.font).toMatch(/Times New Roman/);
    expect(st!.bodyPt).toBe(10);
    expect(st!.namePt).toBe(20);
    expect(st!.nameAlign).toBe("center");
    expect(st!.headings).toEqual(["WORK HISTORY", "STUDIES"]);
    expect(st!.headingCaps).toBe(true);
    expect(st!.headingBold).toBe(true);
    expect(st!.headingRule).toBe(true);
    expect(st!.rightDates).toBe(true);
    expect(st!.entryBold).toBe(true);
    expect(st!.page).toBe("Letter");
  });

  it("reads the default font, size, centring and headings from a DOCX", async () => {
    const zip = new JSZip();
    zip.file(
      "word/styles.xml",
      `<w:styles xmlns:w="w"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    );
    const p = (t: string, extra = "", run = "") => `<w:p><w:pPr>${extra}</w:pPr><w:r><w:rPr>${run}</w:rPr><w:t>${t}</w:t></w:r></w:p>`;
    zip.file(
      "word/document.xml",
      `<w:document xmlns:w="w"><w:body>${[
        p("Test Person", '<w:jc w:val="center"/>', '<w:b/><w:sz w:val="36"/>'),
        p("test@example.com", '<w:jc w:val="center"/>'),
        p("EXPERIENCE", '<w:pBdr><w:bottom w:val="single"/></w:pBdr>', "<w:b/>"),
        p("Test Engineer, Test Co"),
        p("Did test work."),
        p("EDUCATION", "", "<w:b/>"),
        p("Test Degree"),
      ].join("")}<w:sectPr><w:pgSz w:w="11906"/><w:pgMar w:left="1134"/></w:sectPr></w:body></w:document>`,
    );
    const buf = await zip.generateAsync({ type: "uint8array" });
    const st = await extractResumeStyle(buf, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(st!.font).toMatch(/Calibri/);
    expect(st!.bodyPt).toBe(10.5);
    expect(st!.namePt).toBe(18);
    expect(st!.nameAlign).toBe("center");
    expect(st!.headings).toEqual(["EXPERIENCE", "EDUCATION"]);
    expect(st!.headingRule).toBe(true);
    expect(st!.page).toBe("A4");
    expect(st!.marginMm).toBe(20);
  });

  it("maps PDF font names to CSS stacks", () => {
    expect(fontStack("BAAAAA+LiberationSans-Bold")).toMatch(/^Arial/);
    expect(fontStack("ABCDEF+Calibri")).toMatch(/^Calibri/);
    expect(fontStack("EBGaramond-Regular")).toMatch(/Garamond/);
    expect(fontStack("SomeOddSerifFont")).toMatch(/serif$/);
  });

  it("draws the tailored resume in the user's style: their headings, right-hand dates, bullets, labels", () => {
    expect(splitDates("Test Engineer — Test Co, Noida | Aug 2025 – Present")).toEqual(["Test Engineer — Test Co, Noida", "Aug 2025 – Present"]);
    const html = resumeHtml(
      "TEST PERSON\ntest@example.com\n\nWork History\nTest Engineer — Test Co | Jan 2022 – Present\n- Built test things\nSkills: React, Node.js\n\nStudies\nTest Degree — Test University | 2021",
      "Test",
      {
        font: "'Times New Roman', serif",
        bodyPt: 10,
        lineHeight: 1.2,
        namePt: 20,
        nameAlign: "center",
        contactAlign: "center",
        headingPt: 12,
        headingBold: true,
        headingCaps: true,
        headingRule: true,
        entryBold: true,
        rightDates: true,
        labelBold: true,
        bullet: "▪",
        marginMm: 19,
        page: "Letter",
        headings: ["WORK HISTORY", "STUDIES"],
      },
    );
    expect(html).toContain("<h2>Work History</h2>");
    expect(html).toContain("<h2>Studies</h2>");
    expect(html).toContain('<span class="when">Jan 2022 – Present</span>');
    expect(html).toContain("<b>Skills:</b> React, Node.js");
    expect(html).toContain('content:"\\25aa"');
    expect(html).toContain("size:Letter;margin:19mm");
    expect(html).toContain("text-align:center");
    expect(html).toContain("font-family:'Times New Roman', serif;font-size:10pt;line-height:1.2");
  });
});

describe("tailored resume completeness", () => {
  it("flags a tailored resume that dropped the bullets or most of the text, and accepts a complete one", async () => {
    const { kitResumeShortfall, achievementLines } = await import("../src/services/kit.js");
    const roles = Array.from({ length: 3 }, (_, r) => [
      `Test Engineer ${r} — Test Co ${r}, Noida | Jan 202${r} – Dec 202${r}`,
      ...Array.from({ length: 4 }, (_, i) => `Built test feature ${r}.${i} for the test team, cutting test time by ${i + 1}0 percent.`),
    ]).flat();
    const original = ["TEST PERSON", "test@example.com", "", "SUMMARY", "Test developer who builds and ships test things.", "", "EXPERIENCE", ...roles].join("\n");
    expect(achievementLines(original)).toBe(12);
    const outline = original.split("\n").filter((l) => !l.startsWith("Built")).join("\n");
    expect(kitResumeShortfall(original, outline)).toMatch(/characters|bullets/);
    const reworded = original.replace(/^Built/gm, "- Delivered");
    expect(kitResumeShortfall(original, reworded)).toBeNull();
  });
});
