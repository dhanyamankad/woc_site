# Winter of Code integration

The V2.9 integrated HTML is delivered separately; place `woc_2.9_integrated.html` in the repository root. The 3D world is preserved. The frontend calls the same-origin Express API and sends `{name, preferences}` with the exact domain slugs `python`, `ai-ml`, `backend`, `system-design`. Do not commit .env or credentials. Verify asset licenses before publishing the HTML in this public repository.

## Local development

From backend/, install with `npm ci`, configure `.env` from `.env.example`, set `FRONTEND_HTML_PATH=../woc_2.9_integrated.html`, `APP_ORIGIN=http://localhost:3000`, and `ALLOWED_EMAIL_DOMAINS=dau.ac.in`. Configure real Supabase credentials and the same Google Web client ID in Supabase Auth and the backend. Set localhost as an authorized JavaScript origin. Run `npm test` and `npm run dev`. Visit `http://localhost:3000/` (not file://).

## Smoke test

1. GET /api/health and GET /api/config; ensure the configured client ID is nonempty.
2. Sign in using a DAU Google account. Verify email autofill and GET /api/session.
3. With registration closed, submit four unique preferences and expect 403 REGISTRATION_CLOSED, with no participant row inserted.
4. Perform successful registration and duplicate prevention testing in a staging Supabase project with registration enabled. Verify one participant and four preference rows. Do not open production registration solely to test.
5. Sign out and confirm the session is cleared. Test a non-DAU account rejection.

Migration `supabase/migrations/202612130001_registration.sql` must be applied once. Registration defaults to closed. Frontend source is not committed by this documentation change; live OAuth, backend tests and database integration remain unverified.
