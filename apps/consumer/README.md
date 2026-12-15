# Hirelens AI Consumer

Public, theme-based landing site for Hirelens AI. Lives in the same monorepo as the user app
(`apps/web`) and shares its look through `packages/ui` (`@hirelens/ui`).

- `npm run dev -w @hirelens/consumer` → http://localhost:3001
- `npm run build -w @hirelens/consumer` → static export in `apps/consumer/out`

**Hard requirements (shared, not copied):** the app's wallpaper (`MoleculeBackdrop`) behind every
section, and the viewport ring (`ViewportRing`, `.hl-frame`) at the root layout.

**Themes:** Midnight (the app's tokens), Daylight, Focus (high contrast, motion held still). Saved
in `localStorage["hirelens.theme"]`; the system setting decides until the visitor picks one.

**Links into the app:** all in `lib/links.ts`, based on `NEXT_PUBLIC_APP_URL`.
`/?open=<panel>` and `/?tab=jobs` need a small handler in `apps/web` (not built yet).

**Live job count:** reads `GET /health/feed` on the API. Add the consumer site's origin to the
API's `WEB_ORIGINS` on Render, or the count stays hidden (it is never faked).

**Walkthrough:** real screenshots of the live app in `public/walkthrough/` (personal details
blurred); steps and marker positions in `lib/walkthrough.ts`.

**Hosting:** a free Render static site. Build command
`npm ci --include=dev && npm run build -w @hirelens/consumer`, publish directory `apps/consumer/out`.
