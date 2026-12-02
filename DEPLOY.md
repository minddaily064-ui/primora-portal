# Primora Research Portal: free deployment guide

Everything here runs on free tiers. No credit card is needed for Supabase, Cloudflare Pages, GitHub or Groq.
Setup takes about 45 minutes the first time.

| Piece | Service (free tier) | What it does |
|---|---|---|
| Website | Cloudflare Pages | Serves the `web/` folder. Commercial use allowed. |
| Logins, database, file storage | Supabase | Auth, Postgres (500 MB), Storage (1 GB), Edge Functions |
| Keep-alive | GitHub Actions (or cron-job.org) | Pings the database every 3 days so Supabase never pauses |
| Compass AI | Groq (free key) with Google Gemini (free key) as fallback | The research coach |

## 1. Create the Supabase project
1. Sign up at supabase.com, then click **New project**. Pick the region closest to India (Mumbai, `ap-south-1`) and save the database password somewhere safe.
2. Go to **Authentication > Sign In / Providers > Email**:
   - turn **OFF** "Allow new users to sign up" (only admins create accounts)
   - turn **OFF** "Confirm email"
3. Open **SQL Editor > New query**. Paste and run these files in this order:
   1. `db/schema.sql`
   2. `db/storage.sql`
   3. `db/seed_content.sql` (all Constellation and North Star modules)
4. Create your own admin login:
   - Go to **Authentication > Users > Add user > Create new user**.
   - Email: `yourname@users.primora.app` (the part before @ is your username; the domain just has to match `LOGIN_EMAIL_DOMAIN`, and no email is ever sent).
   - Choose a strong password and tick **Auto Confirm User**.
   - Edit `db/bootstrap_admin.sql` to use your username and name, then run it in the SQL editor.
   - From now on, create everyone else from the portal itself (People > Add person).

## 2. Deploy the two Edge Functions
You need the free Supabase CLI. If you have Node: `npx supabase@latest --help` works without installing anything permanently.
```
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase secrets set LOGIN_EMAIL_DOMAIN=users.primora.app GROQ_API_KEY=gsk_... GEMINI_API_KEY=AIza...
npx supabase functions deploy admin-users
npx supabase functions deploy copilot
```
- Groq key: console.groq.com > API Keys (free, no card).
- Gemini key: aistudio.google.com > Get API key (free tier). Google may use free-tier prompts to improve its products. If you would rather not use it, leave `GEMINI_API_KEY` out and Compass will use Groq only.
- Optional: `GROQ_MODELS=openai/gpt-oss-120b,openai/gpt-oss-20b` (the default) and `GEMINI_MODEL=gemini-flash-latest`. Check console.groq.com/docs/models occasionally, because Groq retires models.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY` are provided to functions automatically.

Compass cost guard: each student gets at most `copilot_daily_limit` questions a day (default 30; change it in Admin > Settings). When both free AI quotas run out, Compass shows "busy, try again later". It never bills anyone, because neither key has a card attached.

## 3. Put the website online (Cloudflare Pages)
1. Copy `web/config.example.js` to `web/config.js` and fill in your **Project URL** and **anon public key** (Supabase > Project Settings > API). The anon key is designed to be public: the database only answers through role-checked functions.
2. Push this folder to a GitHub repository (private is fine).
3. In Cloudflare go to **Workers & Pages > Create > Pages > Connect to Git**, then choose the repo.
   - Build command: *(leave empty)*
   - Build output directory: `web`
4. Deploy. You get a free `*.pages.dev` address; you can add your own domain (for example `portal.primorasearch.in`) under **Custom domains**.
5. `web/_headers` adds security headers (CSP, no framing) automatically on Cloudflare Pages.

Netlify (publish directory `web`) also works on its free plan. Avoid Vercel's free Hobby plan if you will charge students, because it is for non-commercial use only.

## 4. Stop Supabase from pausing (free keep-alive)
Free Supabase projects pause after 7 days without activity. `.github/workflows/keepalive.yml` pings the database every 3 days.
- In your GitHub repo go to **Settings > Secrets and variables > Actions** and add `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
- Run it once by hand: **Actions > Keep Supabase awake > Run workflow**.
- GitHub turns off scheduled workflows in repos with no commits for 60 days. As a second safety net, create a free job at cron-job.org:
  - URL: `POST https://YOUR-REF.supabase.co/rest/v1/rpc/ping`
  - Headers: `apikey: <anon key>`, `Authorization: Bearer <anon key>`, `Content-Type: application/json`
  - Body: `{"p":{}}`
  - Schedule: every 2 days

## 5. Day-to-day use
- **Add people:** People > Add person (or Bulk add from CSV). Copy the credentials message and send it to the student or parent. Students must choose their own password at first sign-in.
- **Forgot password:** the student clicks "Forgot password?" and the request appears on the admin Overview. Click **Reset password** and send them the new temporary password.
- **Promote a student:** People > Edit > change tier (for example Constellation to North Star). Their earlier progress is kept.
- **Add new tiers later (Stardust, Drift):** Curriculum > Add tier, then add modules (Markdown editor with preview, rubric editor). No code changes or redeploy needed.
- **Update module content in bulk:** edit the Markdown module files, run `python3 scripts/import_content.py <folder>`, and run the new `db/seed_content.sql` in the SQL editor. It updates content without touching student progress.
- **Re-brand:** replace `web/assets/logo.svg` and edit the colours in `web/css/theme.css`. Every screen follows.

## 6. YouTube videos and the law
The portal never embeds YouTube players. Videos appear as "Watch on YouTube" link cards that open on youtube.com. YouTube's API policies forbid charging users to watch content in an embedded YouTube player, so linking keeps you safe even if the program becomes paid. Re-check links at the start of each batch.

## 7. Free-tier limits to watch
- Supabase: 500 MB database, 1 GB file storage, 50,000 monthly active users, 500,000 Edge Function calls a month. Uploads are capped at 10 MB each. For about 100 students this is plenty.
- Groq free tier: per-minute and per-day request limits per model. The daily Compass cap per student keeps you inside them; Gemini takes over when Groq is busy.
- Check usage in the Supabase dashboard > Usage once a month.

## 8. Local testing (for developers)
Requires Postgres 16 and Node 20+ only (no npm packages).
```
PGDATABASE=portal ./dev/reset_db.sh        # fresh DB with content + admin/admin-pass-123
node dev/server.mjs                         # http://localhost:8787 (Compass in mock mode)
PORT=8787 python3 tests/student_test.py     # Playwright tests: student, reviewer, admin, e2e_journey, security
```
`dev/` is a local stand-in for Supabase used only for testing. Never deploy it.
