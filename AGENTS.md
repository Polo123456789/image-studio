# AGENTS.md

## Workflow

- Use Bun. Verified repo scripts: `bun install`, `bun run dev`, `bun run build`, `bun run preview`, `bun run db:generate`, `bun run db:migrate`, `bun run db:studio`.
- Configured checks are `bun test --timeout 30000`, `bun run build`, and `bun run typecheck`; run all three for full verification.
- In this Codex container, first run `source /workspace/.cloud-tools/sqlite3/activate.sh` in each fresh shell. This adds Bun 1.3.14 and a genuine isolated Debian SQLite CLI to PATH, with its matching isolated library. Do not replace sqlite3 with a test stub or wrapper.
- The current-installation tests require the real sqlite3 CLI. Legacy upgrade/conversion commands and their exclusive tests were retired on the bold branch; fresh installation uses `bun run db:migrate` to initialize the canonical document workspace. Older normalized backup formats are deliberately unsupported on this experimental branch. CLI provenance is documented in `docs/code-reduction/ROUND-12.md`.
- There is no `lint` script, CI workflow, pre-commit config, or repo-local `opencode.json`.
- `.nuxt/` and `.output/` are generated artifacts; do not edit them directly.

## App Shape

- This is a single Nuxt 4 app, not a monorepo.
- UI lives in `app/`, Nitro handlers in `server/api/`, shared contracts in `shared/types/`.
- `/` immediately redirects to `/studio` (`app/pages/index.vue`). The main product surfaces wired into the default layout are `/studio`, `/library`, `/assets`, `/styles`, `/brands`, and `/settings`.
- Client-side studio state is centralized in `app/composables/useStudioSession.ts`.
- Route handlers are intentionally thin; most business logic lives in `server/utils/*`.

## Database And Files

- SQLite lives at `server/db/local.db`.
- Drizzle schema source is `server/db/schema.ts`; generated migrations go in `server/db/migrations/`.
- Open the database through `server/db/client.ts`.
- When changing the schema, keep `server/db/schema.ts` and `server/db/migrations/` in sync by running `bun run db:generate` then `bun run db:migrate`.
- Projects, briefs, concepts and history are stored in `project_documents`; `document_format_order` and `document_variant_order` preserve identity lifetime and global ordering. The five catalog tables share this same connection. Normalized code under tests/fixtures is an independent test oracle only.
- Uploaded asset files live in `public/uploads/assets`; the DB stores the public URL (`/uploads/assets/...`) in `assets.file_path`.

## Gemini And Settings

- Gemini configuration is read from the single `app_settings` row with `id = 1` in `server/utils/settings.ts`.
- Server code falls back to `process.env.GEMINI_API_KEY` only if the DB setting is empty.
- Missing Gemini credentials is an expected setup error path: studio generation and AI asset description rely on it.
- `server/api/studio/concepts.post.ts` updates the stored brief before generation, then persists results via `saveStudioConcepts()` in `server/utils/studio-projects.ts`.

## Frontend Styling

- Theme tokens live in `app/assets/css/main.css`; dark mode is default and light mode is enabled by adding `.light` to `<html>`.
- Tailwind maps those tokens in `tailwind.config.ts`; prefer token-backed classes like `bg-surface`, `text-text`, `border-border`, and `text-accent` over hardcoded colors.
- Fonts are loaded globally in `nuxt.config.ts` (`Fraunces`, `DM Sans`, `JetBrains Mono`).

## Product Copy

- Existing UI copy, prompts, and error messages are mostly Spanish. Keep new product-facing copy in Spanish unless the task clearly calls for another language.
