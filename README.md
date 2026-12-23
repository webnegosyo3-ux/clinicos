# Operayt PH

A clean, minimal clinic management dashboard built with Next.js, TypeScript, Tailwind CSS, and Lucide React, backed by Supabase.

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Supabase setup

1. Create a project at https://supabase.com/dashboard.
2. Copy `.env.example` to `.env.local` and fill in the values from
   **Project Settings > API**:
   - `NEXT_PUBLIC_SUPABASE_URL`: the project URL.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the public anon key (safe for the browser).
   - `SUPABASE_SERVICE_ROLE_KEY`: server-only secret that bypasses RLS.
     Never reference it in client code.
3. Apply the database schema.

### Applying the database schema

Option A, Supabase Dashboard:

1. Open your project in the Supabase dashboard.
2. Go to **SQL Editor**.
3. Paste the full contents of `supabase/migrations/0001_clinic_os_init.sql`
   and run it.

Option B, Supabase CLI (against your cloud project):

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

The migrations in `supabase/migrations/` (schema, clinic profile, and
service activation flag) create the `clinics`, `services`, `customers`, and
`bookings`
tables with UUID primary keys, `created_at` / `updated_at` timestamps (kept
current by a trigger), and Row Level Security policies. Every service,
customer, and booking row belongs to a clinic through `clinic_id`, and
composite foreign keys on `bookings` prevent cross-clinic references.
Authenticated users can only read and write rows belonging to clinics they own.

### Verifying the connection

```bash
npm run check:supabase
```

The script checks that the environment variables are set, that the project's
REST endpoint answers, that the anon key is accepted, and that the migration
has been applied. It never prints full secrets.

## Authentication

Sign-in, sign-up, and password reset use Supabase Auth with secure cookies
(`@supabase/ssr`). Sessions persist across refreshes, unauthenticated visitors
are redirected to `/login`, and signed-in users are redirected away from the
auth pages. Row Level Security keeps every clinic row scoped to its owner.

Supabase dashboard configuration:

1. **Authentication > Sign In / Up > Email**: keep "Confirm email" off for
   instant sign-in, or on if you want verified addresses (sign-up then asks the
   user to confirm before signing in).
2. **Authentication > URL Configuration**: set the Site URL to
   `http://localhost:3000` and add `http://localhost:3000/login` (and your
   future production URL) to the redirect allow list, so confirmation and
   password reset links work.
3. Create your account at `/signup`, then complete the Clinic Profile.

## AI receptionist

Merchants enable and configure the assistant (name, personality) under
**AI Receptionist** in the dashboard. Visitors chat with it through a widget
on the public booking page.

The chat endpoint answers only from the clinic's own data: active services
with prices and durations, operating hours, address, contact details, and the
public booking URL. It never gives medical advice, never invents prices or
outcomes, and hands the conversation to the clinic team whenever it is unsure
(conversations are then marked "needs human follow-up" in the merchant
inbox).

No external AI provider is called in the current build; replies are generated
deterministically from the clinic context returned by the Supabase RPCs
`ai_log_visitor_message` and `ai_save_reply`. To plug in a server-side model
later, add the provider call inside `src/app/api/ai/chat/route.ts` at the
marked extension point, and keep the provider API key in a server-only
environment variable (never `NEXT_PUBLIC_`).

## Project layout

- `src/app/`: pages and layout (App Router).
- `src/components/`: sidebar and app shell.
- `src/lib/supabase/`: browser, server, and admin clients plus session middleware.
- `supabase/migrations/`: database schema files.
- `scripts/`: verification scripts.
