# ReviewGeniePro

AI review writer and customer feedback platform for local businesses (rebuild of the original PHP app).
Full requirements: `docs/master-build-prompt.md`. Running notes and decisions: `chat.md`. Task list: `roadmap.md`.

## What it does
- Customer page `/r/<6-digit id>`: star rating; AI review writer (customer picks services/items, optionally confirms who helped, adds own words, chooses language/style/length, edits and copies the draft); private feedback form for low ratings. Every customer always has the Google review link (no review gating). Nothing is ever posted automatically.
- Owner dashboard: feedback inbox, review drafts, business setup (with optional AI assistant and voice typing), QR posters.
- Admin dashboard: create/manage businesses, subscriptions and 7-day demos.
- Digital business card `/card/<id>`.

## Stack
TanStack Start (React 19, TypeScript, Vite), Tailwind CSS v4, shadcn/ui, Lovable Cloud (Postgres, auth, RLS), Lovable AI.

## Development
```
bun install
bun run dev
bunx vitest run   # business-rule tests
```
Database changes live in `drizzle/migrations/`. See `.env.example` for environment variables.
