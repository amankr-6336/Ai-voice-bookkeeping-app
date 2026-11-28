# बोलो खाता — Voice-First Bookkeeping Assistant

Mobile-first Hindi/Hinglish voice bookkeeping PWA for small Indian shopkeepers (React + Vite + TypeScript + Tailwind + Supabase + OpenAI Whisper + Claude API).

## Quick Start with Docker (1 Command)

No `.env` setup is required to evaluate the hosted demo backend — public Supabase client defaults are preconfigured in `docker-compose.yml` (overrideable via `.env` if you want to point to your own Supabase project):

1. Start the app:
   ```bash
   docker compose up --build
   ```
2. Open **http://localhost:5173** in your browser and use **डेमो दुकान से लॉगिन करें (Demo Login)** (if `supabase/seed.sql` was run) or sign up with your own email/phone.

> If `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` is not configured or out of credits on Supabase, recording still works and displays the exact missing-key notice along with a manual Hindi transcript fallback and Quick-Tap Top 8 items grid.
>
> For hot-reload development inside Docker:
> ```bash
> docker compose --profile dev up
> ```

## Backend Setup (Supabase)

The Docker container serves the PWA and reads `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from `.env` at startup. Your Supabase backend (Postgres, Auth, Storage, Edge Functions) can be either **hosted Supabase** or **local Supabase CLI**:

### Option A: Hosted Supabase Project
1. Apply all migrations in `supabase/migrations/` (via `npx supabase link --project-ref <ref> && npx supabase db push` or by running the `.sql` files in order in the Supabase SQL Editor).
2. *(Optional demo data)* Run `supabase/seed.sql` in the SQL Editor (creates `demo@bolokhata.in` / `DemoUser123!`).
3. Upload Edge Function secrets (never put these in `VITE_*` frontend variables — `extract-entry` uses `ANTHROPIC_API_KEY` when set, or falls back to `OPENAI_API_KEY`):
   ```bash
   npx supabase secrets set OPENAI_API_KEY=sk-...
   ```
4. Deploy Edge Functions:
   ```bash
   npx supabase functions deploy whisper-transcribe
   npx supabase functions deploy extract-entry
   ```

### Option B: Local Supabase (Docker Desktop)
```bash
npx supabase start
npx supabase db reset
npx supabase functions serve --env-file .env
```

## Local Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run build
```
