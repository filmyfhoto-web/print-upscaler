# CLAUDE.md — NATTA AI DESIGN STUDIO

Notes for anyone (person or AI) working on this folder. Read the "Rules" section before changing code.

## What this is
A Thai print-design program for the shop นัฐภรณ์ / NATTA GROUP: banners, vinyl, memorial photos, wreath signs, business cards and similar.
The workflow is modelled on SB-AIDESIGN, but the UI and brand are new.
Colours: Navy `#102A43`, Blue `#3F82C4`, White `#FFFFFF`, Ivory `#FAF9F6`. The UI is in Thai.

## Rules (from the owner — must always be followed)
1. **Do not affect the existing NATTA GROUP / print-upscaler system.**
   - Everything lives in `natta-studio/`.
   - The database uses its own schema (`DB_SCHEMA`, default `natta_studio`).
   - Do not edit files outside this folder, except `render.yaml` and `.github/workflows/natta-studio.yml`, which belong to this project.
2. **API keys live only in the backend** (`apps/server`, through env vars). Never put a key in the frontend or in any `VITE_*` variable.
3. **Do not send customer data to AI unless necessary.**
   - Customer photos are sent only when the user ticks "ส่งรูปให้ AI" (`sendPhotosToAi`, default false).
   - Customer names and job numbers are never sent.
4. **AI spending is capped.**
   - Every call goes through `ctx.budget.assertWithin()`: daily, monthly and per-user limits.
   - Every call is recorded in `ai_usage`, including failures.
5. **No false claims about CMYK or vector.** State only what really works (see the status table in README).
6. **If something doesn't work yet, say so honestly.** No fake APIs or mock data in real features. Test doubles are allowed only inside test files.
7. **Text is never baked into AI images.** Text is always a real text layer, and customer text must keep every character exactly (`aiVariantToDocument` / `applyAiEdits` in shared always restore the customer text).
8. **Never regenerate a real person's face.** For images with `preserveOriginal`, AI inpaint is refused. Outpaint pastes the original pixels back on top.

## Structure (npm workspaces)
```
packages/shared   zod schemas: document (unit mm, font pt), AI layout JSON, project file, print maths, templates, Thai helpers
packages/engine   sharp/libvips: tile stitching, PNG/JPG/TIFF encoding + DPI, CMYK via ICC (lcms), raster PDF (pdf-lib), image ops, file validation
apps/server       Express 5 + PostgreSQL: auth (admin/employee), assets (stored as BYTEA), projects + revisions + job numbers, templates, AI (Claude + image provider), server-side export
apps/desktop      React 19 + Fabric.js 7 + zustand; runs as an Electron app (Windows/macOS/Linux) and as a web app
```

### Important ideas
- **Document model:** `DesignDocument` in shared.
  - Layers: text / image / shape / group.
  - Images point to `asset:<id>`. `local_*` IDs are local files that haven't been uploaded yet.
  - Fabric only renders and edits. Converting back and forth goes through `apps/desktop/src/editor/convert.ts`.
- **Canvas:** 1 Fabric unit = 1 mm. `SCREEN_PX_PER_MM = 96/25.4`, so zoom 100% = real physical size.
- **Export:**
  - Tiles of 4096 px are rendered from the document, not taken from the on-screen canvas.
  - Stitching happens in the engine: Electron main in the desktop app, or the server in web mode. The browser stitches only when the image is ≤16384 px per side and ≤200 MP.
- **Electron security:**
  - `contextIsolation`, `sandbox`, no `nodeIntegration`; the preload exposes only `window.natta`.
  - The main process reads/writes only files and folders the user chose through a system dialog, or opened from a .natta file (`grantFile`/`grantedFolders` in `electron/main.ts`).
- **AI:**
  - The layout AI (GPT via `openai-design.ts` or Claude via `claude.ts`, chosen by `LAYOUT_PROVIDER` in `design-ai.ts`) returns JSON per the `AiLayoutResponse` schema (structured output). Both share one system prompt and one schema.
  - The server validates it, then turns it into real layers (`aiVariantToDocument`).
  - Generated backgrounds are ordered with "no text" in the prompt.

## Commands (run in `natta-studio/`)
```bash
npm install
npm run typecheck          # every workspace
npm test                   # vitest: shared, engine, desktop, server (server needs PostgreSQL: TEST_DATABASE_URL)
npm run dev:server         # backend http://localhost:8787 (needs apps/server/.env)
npm run dev:web            # frontend http://localhost:5173
npm run dev:desktop        # Electron (run dev:web first)
npm run dist:win | dist:mac | dist:linux   # build installers (apps/desktop/release/)
```
- Server test DB: `postgresql://natta:natta@localhost:5432/natta_test`. The tests drop and recreate the `natta_studio_test` schema themselves.
- In dev mode the store is available as `window.__nattaApp` for debugging.

## Conventions
- UI text and user-facing error messages are in Thai. Code comments may be Thai or English.
- New features need tests in the matching workspace. A real bug fix needs a regression test.
- Do not use React StrictMode: the Fabric canvas must mount exactly once.
- Electron must be pinned to an exact version (electron-builder requires it).
- `sharp` is the only runtime dependency of the desktop app. Everything else is bundled by Vite/esbuild.
