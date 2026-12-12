# MSTC Winter of Code 9.0 — Backend

Express + TypeScript + Supabase backend serving the unmodified [woc_2.4.html](../woc_2.4.html) frontend on the same origin.

## Setup

1. Copy `.env.example` to `.env` and populate your Supabase and Google OAuth credentials:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Run tests:
   ```bash
   npm test
   ```

## Important Configuration

- `ALLOWED_EMAIL_DOMAINS`: Comma-separated list of allowed Google account domains (e.g., `gmail.com` or `dau.ac.in`).
- `GOOGLE_CLIENT_ID`: Google OAuth 2.0 Web Client ID shared between Google Identity Services in `woc_2.4.html` and Supabase Auth.
- `SUPABASE_SERVICE_ROLE_KEY`: Server-only secret; never exposed to the frontend.
