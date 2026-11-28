# DEVELOPMENT.md — Voice-First Bookkeeping Assistant (बोलो खाता)

## Completed Phases
- **Phase 1: Auth, Schema, RLS, Storage Bucket, Seed Script, and Project Foundation**
  - Scaffolded React + Vite + TypeScript + Tailwind CSS (v4) + ESLint + Vitest mobile-first app structure.
  - Created PostgreSQL schema migrations (`supabase/migrations/20261126000001_initial_schema.sql`), strict shop-level RLS & private storage bucket (`supabase/migrations/20261126000002_rls_and_storage.sql`), and atomic/idempotent financial RPCs (`supabase/migrations/20261126000003_rpc_functions.sql`).
  - Added demo seed script (`supabase/seed.sql`) with 1 demo user/shop, 10 kirana items, 5 customers (including two named `Ramesh` for ambiguity testing), and past bills/udhaar/expense entries via RPCs.
  - Implemented Email + Password and Phone OTP auth UI, shop onboarding screen, offline status banner, and Phase 1 authenticated home shell.
- **Phase 2: Whisper Edge Function + Recording Button**
  - Created Supabase Edge Function `supabase/functions/whisper-transcribe/index.ts` and `whisperHandler.ts` with JWT + shop ownership checks, catalog prompt injection (`model: whisper-1`, `language: "hi"`), private `voice-audio` bucket download support, and server-only `OPENAI_API_KEY`.
  - Built `src/features/voice/useAudioRecorder.ts`, `src/features/voice/whisperService.ts`, and `src/features/voice/VoiceRecordButton.tsx` integrated into `src/features/home/HomeShell.tsx`.
- **Phase 3: Claude Extraction Edge Function with Strict JSON Schema**
  - Created Supabase Edge Function `supabase/functions/extract-entry/index.ts` and `extractHandler.ts` with JWT + shop ownership checks, server-only `ANTHROPIC_API_KEY`, Hindi/Hinglish/Devanagari extraction prompt, `previous_extraction` correction context support, and strict `ExtractionResult` JSON validation with customer ambiguity detection.
  - Built `src/features/voice/extractService.ts` and `src/features/voice/ExtractionPreviewCard.tsx` wired into `VoiceRecordButton.tsx`.
- **Phase 4: Voice Inventory**
  - Added Hindi TTS helper (`src/lib/speech.ts`, `lang = "hi-IN"`), `src/features/inventory/inventoryService.ts`, `StockConfirmCard.tsx`, `StockQueryCard.tsx`, and `InventoryScreen.tsx` with low-stock alerts, alias matching, cost-price-change confirmation, automatic new item creation, and `confirm_purchase` RPC calls.
- **Phase 5: Normal Mode with Read-Back and Correction**
  - Built `src/features/sales/normalModeService.ts`, `NormalConfirmCard.tsx`, `ExpenseConfirmCard.tsx`, and `QuickTapItems.tsx`, plus mode switcher and today's sales snapshot in `HomeShell.tsx`.
- **Phase 6: Customer Ledger and Voice Queries**
  - Added `supabase/migrations/20261126000004_udhaar_given_rpc.sql` (`record_udhaar_given` RPC), `UdhaarConfirmCard.tsx`, `CustomersScreen.tsx`, `voiceQueryService.ts`, and `VoiceQueryCard.tsx` with running balances, End-of-Day summary, and SQL-backed Hindi voice queries.
- **Phase 7: Bulk Mode with Per-Product Confirmation**
  - Built `src/features/sales/bulkModeService.ts` and `BulkModePanel.tsx` with per-product confirm/edit, problem-line highlights, `staging_entries` drafts, and `confirm_bill` (`p_mode: 'bulk'`) for confirmed lines only.
- **Phase 8: Rush Mode, Staging Table, and Review Queue**
  - Built `src/features/rush/rushAudioStore.ts`, `rushService.ts`, `RushModePanel.tsx`, and `ReviewQueueScreen.tsx` with hold-speak-release raw audio capture, background transcription/extraction, confidence sorting, `Confirm All` for high-confidence entries, audio replay + edit for flagged entries, and separate pending verification tracking.
- **Phase 9: Analytics Dashboard**
  - Built `src/features/dashboard/dashboardService.ts` and `DashboardScreen.tsx` with 6 metric cards, 7-day sales chart, top items by profit, and per-item margins.
- **Phase 10: WhatsApp Reminder with UPI Link & Settings Screen**
  - Built `src/features/reminders/whatsappReminder.ts` and `src/features/settings/SettingsScreen.tsx`, integrated WhatsApp click-to-chat + UPI deep links into `CustomersScreen.tsx` (for confirmed positive balances only), and added Settings navigation to `HomeShell.tsx`.
- **Phase 11: Offline Queue and PWA Install**
  - Built IndexedDB offline audio queue (`src/features/offline/offlineQueueStore.ts`) and background sync engine (`src/features/offline/offlineSyncService.ts`) that syncs offline clips into `staging_entries` (`status: 'pending'`) + `voice-audio` + Whisper + Claude when connectivity returns, preserving owner confirmation before any financial mutation.
  - Enabled offline recording in both `VoiceRecordButton.tsx` and `RushModePanel` (`captureRushEntry`), auto-sync on reconnect, and manual `"सिंक करें"` controls in `HomeShell.tsx`.
  - Added PWA installability: `public/manifest.webmanifest`, `public/icon.svg`, offline shell Service Worker `public/sw.js` (bypassing Supabase API/auth/storage/function paths), `index.html` links, `src/main.tsx` SW registration, and `src/hooks/usePwaInstall.ts` install banner.

## Pending Phases
- None — all 11 phases in the build plan are complete!

## Database Changes
- Added `supabase/migrations/20261126000005_table_grants.sql`: Explicit `GRANT` privileges for `authenticated` (`SELECT/INSERT/UPDATE/DELETE` on `shops`, `items`, `customers`, `staging_entries`; `SELECT` only on `purchases`, `bills`, `sale_items`, `ledger_entries`, `rpc_idempotency`) and `REVOKE ALL` from `anon`, resolving `42501 permission denied for table shops` on hosted Supabase projects.
- Phase 6 Migration (`supabase/migrations/20261126000004_udhaar_given_rpc.sql`): `record_udhaar_given` RPC.
- Phase 1–5 schema (`20261126000001_initial_schema.sql`, `20261126000002_rls_and_storage.sql`, `20261126000003_rpc_functions.sql`): 9 RLS-protected tables, private `voice-audio` bucket, and `confirm_bill`, `confirm_purchase`, `record_udhaar_received`, `record_expense` RPCs.

## Environment Variables
- **Frontend (`.env`, safe for browser)**:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
- **Supabase Edge Function Secrets (server-only — NEVER prefix with `VITE_`)**:
  - `OPENAI_API_KEY` (used by `whisper-transcribe`, and as fallback by `extract-entry` via `gpt-4o-mini` when `ANTHROPIC_API_KEY` is not set)
  - `ANTHROPIC_API_KEY` (optional primary key for `extract-entry`)
  - `ANTHROPIC_MODEL` / `OPENAI_EXTRACT_MODEL` (optional model overrides)

## Known Issues
- Local Docker daemon is not running in this environment (`//./pipe/docker_engine` unavailable), so live `supabase start` / `supabase db reset` and `supabase functions serve` could not be executed against local containers during this session. Once Docker Desktop is started or a remote Supabase project is linked, run `npx supabase db reset` and set secrets via `npx supabase secrets set OPENAI_API_KEY=... ANTHROPIC_API_KEY=...`.

## Test Results
- `npm run typecheck` (`tsc -b --noEmit`): Passed (0 errors)
- `npm run lint` (`eslint .`): Passed (0 errors, 0 warnings)
- `npm test` (`vitest run`): Passed (28 test files, 74 tests total):
  - `src/test/schemaAndRls.test.ts` (5 tests)
  - `src/features/auth/authService.test.ts` (4 tests)
  - `src/features/auth/AuthScreen.test.tsx` (2 tests)
  - `src/App.test.tsx` (3 tests)
  - `src/features/voice/whisperHandler.test.ts` (5 tests)
  - `src/features/voice/whisperService.test.ts` (2 tests)
  - `src/features/voice/extractHandler.test.ts` (6 tests)
  - `src/features/voice/extractService.test.ts` (2 tests)
  - `src/features/voice/VoiceRecordButton.test.tsx` (3 tests — updated for offline IndexedDB recording)
  - `src/features/inventory/inventoryService.test.ts` (5 tests)
  - `src/features/inventory/StockConfirmCard.test.tsx` (1 test)
  - `src/features/inventory/InventoryScreen.test.tsx` (1 test)
  - `src/features/sales/normalModeService.test.ts` (4 tests)
  - `src/features/sales/NormalConfirmCard.test.tsx` (1 test)
  - `src/features/customers/customerService.test.ts` (3 tests)
  - `src/features/customers/CustomersScreen.test.tsx` (1 test)
  - `src/features/queries/voiceQueryService.test.ts` (3 tests)
  - `src/features/sales/bulkModeService.test.ts` (4 tests)
  - `src/features/sales/BulkModePanel.test.tsx` (1 test)
  - `src/features/rush/rushService.test.ts` (4 tests)
  - `src/features/rush/RushModePanel.test.tsx` (1 test)
  - `src/features/rush/ReviewQueueScreen.test.tsx` (1 test)
  - `src/features/dashboard/dashboardService.test.ts` (2 tests)
  - `src/features/dashboard/DashboardScreen.test.tsx` (1 test)
  - `src/features/reminders/whatsappReminder.test.ts` (4 tests)
  - `src/features/settings/SettingsScreen.test.tsx` (1 test)
  - `src/features/offline/offlineSyncService.test.ts` (2 tests): Offline queue enqueue/list, online sync into `staging_entries`, and retry retention on failure.
  - `src/features/offline/pwaAndManifest.test.ts` (2 tests): PWA manifest, icon, Service Worker route exclusions, and `main.tsx` registration.
- `npm run build` (`tsc -b && vite build`): Passed (`dist/index.html`, CSS, and JS bundles built cleanly).
