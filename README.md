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
| `GROQ_API_KEY` | No | Server-only Groq API key; first choice for AI requests |
| `OPENROUTER_API_KEY` | No | Server-only OpenRouter API key; second choice for AI requests |
| `GEMINI_API_KEY` | No | Server-only Google Gemini API key; final AI fallback |
| `OPENROUTER_SITE_URL` | No | Public site URL sent for OpenRouter app attribution |
| `AI_DAILY_LIMIT`    | No       | Authenticated user's shared daily AI request limit (default 100)     |
| `SUPABASE_URL` | No | Supabase project URL for server-side admin operations |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Server-only key for legacy account upgrades, username login lookup, signed PDF uploads, storage cleanup, and Auth account deletion |
| `LEGACY_UPGRADE_SECRET` | No | Optional dedicated signing secret for short-lived legacy upgrade tokens; falls back to the service-role key |
| `NEXT_PUBLIC_SUPABASE_URL` | No | Supabase project URL for the SSR browser/server clients |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | No | Public Supabase publishable key for the SSR browser/server clients |
| `NEXT_PUBLIC_SITE_URL` | No | Deployment reference for the Supabase Auth dashboard Site URL and fallback public origin when proxy host headers are unavailable |

Admin access uses Supabase Auth and the `public.profiles.role` value. Configure the Supabase public URL and publishable key before signing in to the admin console.

### Study-material PDF storage

To enable Admin → Study materials, create a **public** Supabase Storage bucket named `study-materials` and configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment. The service-role key is used only by server routes for legacy account upgrades, username lookup, signed uploads, storage cleanup, and Supabase Auth account deletion; it must never be exposed as a `NEXT_PUBLIC_` variable. PDF file data is uploaded from the browser directly to Supabase Storage using those short-lived signed URLs.

The Supabase SSR utilities are available from `utils/supabase/client.ts` and `utils/supabase/server.ts`. Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` locally in `.env.local` and in the deployment environment. Middleware refreshes Supabase auth cookies when these values are set; until then, Supabase session refresh is skipped and logged once.

### Supabase authentication with MongoDB app data

Courses, question banks, mocks, study chats, and other application records remain in MongoDB. Supabase Auth provides email/Google identity, and each authenticated student maps to a MongoDB `users` record through its unique `supabaseUserId` field. No course or study-data collections need to be migrated to Supabase.

Existing MongoDB username/password accounts can sign in at `/login` with their username or email and current password. If they have a stored email, the server creates and links a Supabase Auth identity automatically; otherwise the sign-in flow asks them to add an email. New email signups and Google onboarding can claim an unlinked legacy record by entering its old password. The migration links the existing MongoDB user document, preserving its courses, mock history, saved courses, and leaderboard data. Matching profile fields alone never authorize a link. `/legacy-login` remains available for legacy-only sessions.

To enable this path:

1. Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Set the Supabase Auth dashboard Site URL to the deployed origin; `NEXT_PUBLIC_SITE_URL` is only a deployment reference.
2. Run [`supabase/auth-schema.sql`](./supabase/auth-schema.sql) in the Supabase SQL editor. It creates the private per-user `profiles` table, unique profile indexes, RLS policies, the auth-user trigger, and the profile availability RPC used by signup.
3. In Supabase Auth, enable Google if desired and allow the callback URL `https://your-site.example/auth/callback` (plus `http://localhost:3000/auth/callback` for local development). Set the project Site URL to the deployed origin.
4. For password recovery, allow `https://your-site.example/auth/callback?next=%2Freset-password` and the local equivalent in Auth redirect URLs. Keep the Supabase reset email's default `{{ .ConfirmationURL }}` link.
5. Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment for username sign-in, legacy account upgrades/claims, and permanent Auth account deletion. Never expose the service-role key to the browser. `LEGACY_UPGRADE_SECRET` is optional; when set, use a long random value.

Existing students can continue using `/legacy-login` while linking accounts. The public `/courses` catalogue reads the existing MongoDB course catalogue; no duplicate Supabase `courses` table is required.

The SQL and dashboard changes are external setup steps and must be completed before testing the Supabase sign-in and migration flows. Supabase auth credentials are not required for `/legacy-login` or public course browsing.

### Supabase admin roles

Run [`supabase/auth-schema.sql`](./supabase/auth-schema.sql) in the Supabase SQL editor. It adds `role` with the allowed values `student`, `content_admin`, and `super_admin`, and grants authenticated users profile-column updates only for `username`, `matric_number`, and `phone`. Role changes must be made from the Supabase SQL editor or a trusted service-role operation.

After creating and confirming your Supabase Auth account, promote it by replacing the UUID below with the account's Auth user ID:

```sql
update public.profiles
set role = 'super_admin'
where id = '<your-auth-user-uuid>'::uuid;
```

To grant a helper content-admin access, use the same statement with `content_admin`. Those Supabase roles are used for student-facing profile behavior; the separate `/admin` console uses `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_SESSION_SECRET`.

## Deploying to Render

1. Create a MongoDB Atlas cluster and database user. Copy the connection string and allow your Render service to connect in Atlas Network Access.
2. Create a Web Service from your GitHub repo:
   - **Build command:** `npm install && npm run build`
   - **Start command:** `npm start`
   - This is a full-stack Next.js Node service. `npm run build` creates `.next`, and `npm start` runs `next start`; do not configure a static publish directory such as `dist`.
3. Add environment variables in **Render → Your service → Environment**:
   - `MONGODB_URI` (the MongoDB connection string)
   - `MONGODB_DB` (the database containing NounStudyHub collections; required when the URI has no database path)
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (student authentication)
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

The authenticated, server-only AI routes are `/api/ai/explain`, `/api/ai/chat`, `/api/ai/performance`, and `/api/ai/practice`. They share an atomic per-user UTC-day limit stored in MongoDB; unauthenticated requests are rejected before usage is read or incremented. AI requests use Groq first, then OpenRouter, then Gemini. Configure one or more provider keys in the server environment only. `OPENROUTER_SITE_URL` optionally sets the public site URL for OpenRouter attribution. Chat accepts JPEG, PNG, WebP, or GIF images up to 3 MB. Practice suggestions are returned to the caller and are not written to the CBT question bank or mock attempts. Admins can submit a PDF to `/api/admin/convert-pdf` as multipart form data in the `file` field; extracted text is processed in 6,000-character chunks.

## Scripts

- `npm run dev` — start the development server
- `npm run build` — create an optimized production build
- `npm run start` — run the production build
- `npm run typecheck` — run the TypeScript type checker
- `npm run lint` — run ESLint

## Admin console

The admin console lives at `/admin` and is separate from Supabase student authentication. Set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and a long random `ADMIN_SESSION_SECRET` in `.env.local` for local development and in Render's Environment settings for production. Sign in at `/admin/login`; the signed admin cookie expires after eight hours. Student routes continue to use their existing authentication flow.
