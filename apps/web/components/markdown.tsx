import { Fragment, type ReactNode } from "react";

/**
 * Small Markdown renderer for our own docs (headings, paragraphs, lists, tables, code, links, bold).
 * Input is trusted (files we ship in /public/docs); no HTML is passed through.
 */
function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = key;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={i++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={i++} className="rounded bg-white/10 px-1 py-0.5 text-[0.9em]">{t.slice(1, -1)}</code>);
    else {
      const [, label, href] = /\[([^\]]+)\]\(([^)]+)\)/.exec(t)!;
      const external = /^https?:/.test(href!);
      out.push(
        <a key={i++} href={href} className="underline underline-offset-2 hover:text-white" {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
          {label}
        </a>,
      );
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function Markdown({ source, skipTitle = false }: { source: string; skipTitle?: boolean }) {
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim() || line.trim() === "---") {
      i++;
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const text = h[2]!;
      if (level === 1) {
        if (!skipTitle) blocks.push(<h1 key={k++} className="text-2xl font-bold tracking-tight">{text}</h1>);
      } else if (level === 2) blocks.push(<h2 key={k++} id={slug(text)} className="pt-3 text-lg font-semibold">{inline(text)}</h2>);
      else blocks.push(<h3 key={k++} className="pt-2 font-semibold">{inline(text)}</h3>);
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) {
        const cells = lines[i]!.split("|").slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={k++} className="overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full text-left text-sm">
            <thead className="bg-white/5">
              <tr>{head!.map((c, j) => <th key={j} className="px-3 py-2 font-medium">{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri} className="border-t border-white/10">
                  {r.map((c, j) => <td key={j} className="px-3 py-2 align-top text-zinc-300">{inline(c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*(-|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: { text: string; sub: string[] }[] = [];
      while (i < lines.length && /^\s*(-|\d+\.)\s+/.test(lines[i]!)) {
        const l = lines[i]!;
        const text = l.replace(/^\s*(-|\d+\.)\s+/, "");
        if (/^\s{2,}/.test(l) && items.length) items[items.length - 1]!.sub.push(text);
        else items.push({ text, sub: [] });
        i++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={k++} className={`space-y-1.5 pl-5 text-zinc-300 ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((it, j) => (
            <li key={j}>
              {inline(it.text)}
              {it.sub.length > 0 && (
                <ul className="mt-1 list-[circle] space-y-1 pl-5">
                  {it.sub.map((s, si) => <li key={si}>{inline(s)}</li>)}
                </ul>
              )}
            </li>
          ))}
        </List>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#|\||\s*-\s|\s*\d+\.\s)/.test(lines[i]!)) para.push(lines[i++]!);
    blocks.push(<p key={k++} className="leading-relaxed text-zinc-300">{inline(para.join(" "))}</p>);
  }
  return <div className="space-y-3">{blocks.map((b, j) => <Fragment key={j}>{b}</Fragment>)}</div>;
}
