/**
 * The viewport ring: a thin spectrum border running around the screen edges with a soft glow
 * spilling inward. Mount once at the root layout. Never takes clicks; hidden from screen readers.
 * Styles live in motion.css (.hl-frame / .hl-frame-glow).
 */
export function ViewportRing() {
  return (
    <>
      <div className="hl-frame-glow" aria-hidden="true" />
      <div className="hl-frame" aria-hidden="true" />
    </>
  );
}
