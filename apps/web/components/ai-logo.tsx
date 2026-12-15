/**
 * Official marks for the AI apps Hirelens AI connects to, from each company's own brand kit (OpenAI brand page, Anthropic
 * press kit), used unaltered and small, only to name the app the person applies with. They belong to their owners.
 */
const SRC = { openai: "/brands/openai-blossom-white.svg", anthropic: "/brands/claude-spark.svg" } as const;
export function AiLogo({ id, size = 16, className }: { id: keyof typeof SRC; size?: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- static SVG, no optimisation needed
  return <img src={SRC[id]} width={size} height={size} alt="" aria-hidden="true" className={className} />;
}
