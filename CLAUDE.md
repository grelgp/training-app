# Training tracker: notes for Claude

Vite + TypeScript PWA (plain DOM, no framework) that logs workouts and syncs each session as a
JSON file to the user's private `training-data` repo through the GitHub REST API. Read
README.md first.

## Layout

- `src/core/`: pure logic, ported from the prototype: dates, formatting, coach.json parsing,
  workout drafts, saving, progress, `session.ts` (the exact file layout), `theme.ts` (the
  colour, from coach.json's `theme` or a setup link `?theme=purple&repo=…`) and `i18n.ts`
  (the language: `tr(en, fr)`, `pl()` for plurals, `dec()` for the decimal comma), `watch.ts`
  (what the watch recorded for an imported run, checked).
- `src/data/`: `store.ts` (IndexedDB mirrored in memory: sessions, outbox, kv),
  `github.ts` (REST client), `sync.ts` (push the outbox, then pull the tree and coach.json),
  `importer.ts` ("Import from Garmin": start the training-data repo's Import runs workflow,
  wait for its run, then sync).
- `src/ui/`: `views.ts` (screens as HTML strings), `nav.ts` (Android back),
  `state.ts`, `theme.ts` (applies the colour), `sort.ts` (reordering exercises: hold a title, then
  drag; during the drag the cards are only folded by CSS, since removing the element a finger
  touched loses the touch); `src/main.ts` wires events and actions.
- `tests/unit/` (Vitest), `tests/e2e/` (Playwright), `tests/support/fake-github.ts`
  (in-memory GitHub with real sha rules), `tests/fixtures/` (invented data).
- Git-ignored and local only: `BUILD_BRIEF.md`, `PLAN.md`, `reference/current-app.html`
  (the prototype), `data-repo/` (the real seed data), `.private-markers`.

## Rules

- The session schema is in the `training-data` README. `serializeSession` must reproduce the
  existing files byte for byte (a local-only test checks the real ones). Unknown fields
  survive edits.
- Never rename or move a session file: an edited date keeps the first path.
- The token is never logged, never put in a URL, never committed. Only `Authorization` headers.
- No personal data in this public repo: fixtures are invented. `npm run check:secrets` fails
  on tokens, the git email, and text from `data-repo/`.
- Wording follows the prototype. Tap targets are at least 44 × 44 px.
- The app is in French by default, English in Settings (kv `lang`). Every visible text goes
  through `tr('English', 'Français')` (French: tutoiement, ’ for apostrophes; `tr` adds the
  non-breaking spaces before `:;?!`). Only the display changes: session files, commit messages
  and stored values (`tpl`, run types, units) stay in English, and coach.json text shows as
  written. Unit tests set English in `beforeAll`; the e2e tests run in French.
- An app update never interrupts a workout: Reload is offered only on Today and Settings.
- It runs on Android (Chrome) and iPhone (Safari, from the Home Screen): no vibration on iPhone,
  and every screen needs a visible way back, since iPhones have no Back button.

## Checks before pushing

`npm run typecheck && npm test && npm run test:e2e && npm run check:mobile && npm run check:secrets`
(CI runs the same on pull requests into `main` and on pushes to it; only pushes to `main`
deploy to Pages.)

## Cloud sessions (from the phone)

- Work on `main` and push to `main` (the owner's standing choice): the push deploys to Pages, so
  the owner tests each feature on the phone at once and asks for a revert if needed. Run every
  check before pushing. A revert is `git revert <commit>` pushed to `main`, never a force-push. No branch or pull
  request unless asked.
- Without a system Chromium (`/usr/bin/chromium`), run `npx playwright install chromium` before
  `test:e2e` and `check:mobile`. If the download is blocked, point `PLAYWRIGHT_BROWSERS_PATH` at a folder
  of symlinks to `/opt/pw-browsers/*` named after the version Playwright asks for; if that fails
  too, say so before pushing.
- The git-ignored local files are missing, so the real-data round trip skips and
  `check:secrets` only checks tokens and the git email. Fixtures stay invented all the same.
