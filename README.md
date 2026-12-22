# nounstudyhub

NounStudyHub — course summaries, mock CBT practice and progress tracking for NOUN students.

## Quick start (local)

```bash
npm install
# 1. Configure MongoDB, then create indexes and seed sample data:
npm run db:setup
# 2. Run the dev server:
npm run dev
```

Set `MONGODB_URI` in a `.env` file (see `.env.example`). For local development, use `mongodb://127.0.0.1:27017/nounstudyhub`; MongoDB Atlas connection strings use the `mongodb+srv://` format. If your URI has no database path, MongoDB's default database is `test`; set `MONGODB_DB` to select a different database explicitly.

Switching from PostgreSQL does not copy existing records. Export/import any data you need before changing database providers; `npm run db:seed` only inserts the documented demo dataset.

## Environment variables

| Variable            | Required | Purpose                                                              |
| ------------------- | -------- | -------------------------------------------------------------------- |
| `MONGODB_URI`       | Yes      | MongoDB connection string                                             |
| `MONGODB_DB`        | No       | Database override when the URI omits `/database` (default `test`)    |
| `GROQ_API_KEY` | No | Server-only key; first provider for admin and student AI |
| `OPENROUTER_API_KEY` | No | Server-only key; second provider for admin and student AI |
| `GEMINI_API_KEY` | No | Server-only key; final fallback and direct scanned-PDF/image provider |
| `GROQ_MODEL` | No | Groq model override (default `llama-3.3-70b-versatile`) |
| `OPENROUTER_MODEL` | No | OpenRouter model override; `:free` is enforced |
| `GEMINI_MODEL` | No | Gemini model override (default `gemini-3.5-flash-lite`) |
| `OPENROUTER_SITE_URL` | No | Public site URL sent for OpenRouter app attribution |
| `AI_DAILY_LIMIT`    | No       | Authenticated user's shared daily AI request limit (default 100)     |
| `SUPABASE_URL` | No | Supabase project URL for server-side admin operations |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Server-only key for signed storage operations and account deletion |
| `PENDING_IDENTITY_SECRET` | Yes for Google/email linking | Long random HMAC key (at least 32 characters) for short-lived identity-verification cookies |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes for Google/email verification | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes for Google/email verification | Public Supabase publishable key |
| `NEXT_PUBLIC_SITE_URL` | No | Deployment reference for the Supabase Auth dashboard Site URL and fallback public origin when proxy host headers are unavailable |

Student usernames, passwords, profiles, and study data are stored in MongoDB. Supabase is used only to verify Google/email identities and provide storage. Admin login remains separate and uses the configured admin environment variables.

### Study-material PDF storage

To enable Admin → Study materials, create a **private** Supabase Storage bucket named `study-materials` and configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment. The service-role key is used only by server routes to authorize and create short-lived signed upload/download URLs and must never be exposed as a `NEXT_PUBLIC_` variable. Public course APIs expose PDF availability only, never storage URLs. Student PDF downloads require a MongoDB app session; unauthenticated download requests receive HTTP 401.

Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env.local` and Render to enable Google sign-in and email verification. Student middleware does not call Supabase or read the `profiles` table.

### MongoDB-first student authentication

MongoDB is the source of truth for student accounts, passwords, profiles, and study data. Student app sessions use the `nounstudyhub_session` cookie backed by MongoDB `sessions`. Existing user records and their history remain in place; no user data is migrated or deleted by the Google/email linking flows.

Username/email and password login is checked against MongoDB. Manual signup creates a MongoDB user without `supabase.auth.signUp`. Google sign-in verifies identity on the server, links by Supabase user ID or verified email, and sends new users to onboarding; if the matriculation number already belongs to a legacy account, its existing password is required before linking. Email linking for a logged-in user requires opening a Supabase verification link before MongoDB is updated. Existing passwords and study history are preserved.

To enable Google sign-in and email verification:

1. Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `PENDING_IDENTITY_SECRET` (at least 32 random characters).
2. In Supabase Auth, enable Google if desired and allow `https://your-site.example/auth/callback` (plus `http://localhost:3000/auth/callback` locally). Set the project Site URL to the deployed origin.

The public `/courses` catalogue reads the existing MongoDB course catalogue; no Supabase `profiles` table or duplicate course table is needed for student authentication.

### Supabase admin roles

Run [`supabase/auth-schema.sql`](./supabase/auth-schema.sql) in the Supabase SQL editor. It adds `role` with the allowed values `student`, `content_admin`, and `super_admin`, and grants authenticated users profile-column updates only for `username`, `matric_number`, and `phone`. Role changes must be made from the Supabase SQL editor or a trusted service-role operation.

After creating and confirming your Supabase Auth account, promote it by replacing the UUID below with the account's Auth user ID:

```sql
update public.profiles
set role = 'super_admin'
where id = '<your-auth-user-uuid>'::uuid;
```

To grant a helper content-admin access, use the same statement with `content_admin`. This role is only used by the existing admin authorization fallback; admin credentials remain environment-based, and student login/profile data remains in MongoDB.

## Deploying to Render

1. Create a MongoDB Atlas cluster and database user. Copy the connection string and allow your Render service to connect in Atlas Network Access.
2. Create a Web Service from your GitHub repo:
   - **Build command:** `npm install && npm run build`
   - **Start command:** `npm start`
   - This is a full-stack Next.js Node service. `npm run build` creates `.next`, and `npm start` runs `next start`; do not configure a static publish directory such as `dist`.
3. Add environment variables in **Render → Your service → Environment**:
   - `MONGODB_URI` (the MongoDB connection string)
   - `MONGODB_DB` (the database containing NounStudyHub collections; required when the URI has no database path)
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `PENDING_IDENTITY_SECRET` (Google sign-in/email verification)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server-side signed storage operations)
   - `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` (required for the separate `/admin` console)
   - `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_SITE_URL`, `AI_DAILY_LIMIT` (optional)
4. Run `npm run db:create` with the Render MongoDB environment values to create the required indexes. Mongoose creates collections when records are first written; no table migration step is required.
5. (Optional) To load demo courses and questions, run `npm run db:setup` with `MONGODB_URI` set for the target cluster.

Student legacy sessions remain database-backed; the separate admin console uses a signed, eight-hour `nounstudyhub_admin_session` cookie. Keep all configured credentials in Render's environment settings; do not commit `.env.local` or other populated environment files.

## Database setup commands

- `npm run db:create` — create/ensure MongoDB indexes (idempotent)
- `npm run db:seed` — load demo courses, question banks, questions and students
- `npm run db:setup` — ensure indexes, then seed

## AI API foundations

The authenticated, server-only AI routes are `/api/ai/explain`, `/api/ai/chat`, `/api/ai/performance`, and `/api/ai/practice`. They share an atomic per-user UTC-day limit stored in MongoDB; unauthenticated requests are rejected before usage is read or incremented. Admin and student text generation use the same fixed Groq → OpenRouter → Gemini waterfall, skipping providers with missing keys and falling through on errors. OpenRouter model IDs are forced to use the `:free` variant. Raw PDFs and images are routed directly to Gemini; admin PDF text extraction sends extracted text through the waterfall in chunks under 15,000 characters. Gemini uses `gemini-3.5-flash-lite` by default, retries HTTP 429/503 with 1s, 2s, and 4s exponential delays, then falls back to `gemini-3.8-flash`. Exhausted text-generation failures are reported as `Groq: ... | OpenRouter: ... | Gemini: ...` and create a throttled admin notification. Set one or more provider keys in the server environment only. Providers use a 25-second request timeout. Model IDs can be overridden with the provider-specific model variables above. `OPENROUTER_SITE_URL` optionally sets the public URL for OpenRouter attribution. Gemini requests use the official `@google/genai` SDK; media over 20 MB is uploaded through the Gemini Files API. Chat accepts JPEG, PNG, WebP, or GIF images up to 3 MB. AI practice attempt records include provider attribution and safe provider-attempt metadata. Admin-only provider diagnostics are available through `/api/admin/ai-health`. Admins can submit a PDF to `/api/admin/convert-pdf` as multipart form data in the `file` field; extracted text is processed in 6,000-character chunks.

## Scripts

- `npm run dev` — start the development server
- `npm run build` — create an optimized production build
- `npm run start` — run the production build
- `npm run typecheck` — run the TypeScript type checker
- `npm run lint` — run ESLint

## Admin console

The admin console lives at `/admin` and is separate from Supabase student authentication. Set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and a long random `ADMIN_SESSION_SECRET` in `.env.local` for local development and in Render's Environment settings for production. Sign in at `/admin/login`; the signed admin cookie expires after eight hours. Student routes continue to use their existing authentication flow.
