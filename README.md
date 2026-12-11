# Trippy

A small trip planner for you and your tripmates: lists and day-by-day plans, a map, bookings, a budget, and sharing by link. Works on phones and desktops.

## Run it on your computer

Needs Node 26. The version is pinned in `.nvmrc`, so with [nvm](https://github.com/nvm-sh/nvm):

```bash
nvm install   # first time only: installs the version named in .nvmrc
nvm use       # in each new terminal
npm install
npm run dev
```

Open http://localhost:3000. With no configuration at all you get:

- an embedded database stored in `./data/pglite` (created and migrated on first start),
- a local test sign-in (name and email, no password),
- a set of sample places in Tokyo instead of Google Places, and a sketch in place of the map,
- attachments stored in `./data/uploads`.

Delete the `data` folder to start again from empty.

## What it does

| Area | Features |
| --- | --- |
| Plan | Trips with trash and restore, lists and day sections, places with notes and visit times, rich-text notes, checklists, drag-and-drop between sections, undo and redo |
| Map | Numbered pins coloured by section, place search, place details and photos, travel time and distance between stops, route lines, "optimise stop order", closed-on-this-day warnings |
| Bookings | Flights (with airport search), lodging, rental cars, trains, buses, ferries, cruises, each with attached files |
| Budget | Expenses by category, a trip budget, any currency converted to the trip's currency |
| People | Sign in with Google, invite by link (edit, suggest or view), a read-only link that needs no account |
| Import | From an AI chat (copy a prompt, paste the reply) and from Wanderlog (share link or saved page) |

## Configuration

Copy `.env.example` to `.env.local` and fill in what you need. Every setting is optional locally.

| Setting | What it turns on |
| --- | --- |
| `DATABASE_URL` | A hosted Postgres database instead of the embedded one |
| `APP_URL` | The public address of the deployed app, used for sign-in redirects |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google |
| `GOOGLE_MAPS_SERVER_KEY` | Real place search, details, photos, routes (Places API (New) and Routes API) |
| `NEXT_PUBLIC_GOOGLE_MAPS_KEY` | The real map in the browser (Maps JavaScript API) |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` | Optional custom map style |
| `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN` | Attachments in a private Vercel Blob store instead of the local folder |

Keys go in `.env.local` (never committed) and in the host's environment settings.

### Google setup

1. Create a Google Cloud project and attach a billing account (a card is required even though personal use normally stays inside the free monthly allowance).
2. Enable **Maps JavaScript API**, **Places API (New)** and **Routes API**.
3. Create two API keys:
   - a browser key restricted to Maps JavaScript API and to your site's address (HTTP referrer),
   - a server key restricted to Places API (New) and Routes API.
4. Create an OAuth client (type "Web application") with the redirect address `<APP_URL>/api/auth/google/callback`.
5. Set a low daily quota on each API and a budget alert, so a mistake can never turn into a bill.

Place details are cached in the database for 25 days and routes for 30 days, which keeps the number of paid calls low. "Optimise stop order" is limited to 20 stops per day.

## Deploying (free tier, no domain needed)

1. Put the project on GitHub and import it into Vercel. The address will be `<name>.vercel.app`.
2. Create a Postgres database with any provider and copy its connection string into `DATABASE_URL` on Vercel.
3. Create the tables once from your computer:
   ```bash
   DATABASE_URL="postgres://..." npm run db:migrate
   ```
   Run it again after pulling a change that adds a file under `drizzle/`.
4. Add a private Blob store in Vercel (Storage tab) and connect it to the project. It sets `BLOB_STORE_ID` for you.
5. Add the Google settings and `APP_URL`, then redeploy.

The local test sign-in is switched off automatically in production.

## Swapping parts

Each outside service sits behind one small file, so changing provider does not touch the rest of the app.

| Part | File | To change it |
| --- | --- | --- |
| Database | `src/server/db/index.ts` | Any Postgres works by changing `DATABASE_URL` only (Neon, Supabase, Prisma Postgres, Railway, Render, self-hosted). A non-Postgres database would mean changing the schema file's dialect too. |
| Maps and places | `src/server/places/` | Implement the `MapsProvider` interface in `types.ts` and return it from `index.ts`. |
| File storage | `src/server/storage.ts` | Implement the `FileStore` interface (put, get, remove). |
| Sign-in | `src/server/auth.ts`, `src/app/api/auth/` | Sessions are a plain table; add another provider next to the Google routes. |
| Exchange rates | `src/server/fx.ts` | One function that returns rates for a base currency. |

When you change the schema in `src/server/db/schema.ts`, run `npm run db:generate` to create the migration file.

## How it is built

- Next.js (App Router) with React, TypeScript and Tailwind; shadcn/ui components on Base UI.
- Drizzle ORM on Postgres. Local development uses PGlite, which is Postgres compiled to run in-process.
- Every edit is a small operation (`src/lib/trip/ops.ts`). The browser applies it at once, sends it to the server, and keeps its inverse for undo. Other people's changes arrive by checking the trip's version every few seconds.
- Attachments are only ever served to signed-in trip members, never through the read-only link.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Start locally |
| `npm run build` / `npm start` | Production build and run |
| `npm test` | Unit tests |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run db:generate` | Create a migration from schema changes |
| `npm run db:migrate` | Apply migrations to the database in `DATABASE_URL` (read from the environment, or from `.env.local` if present) |

To move to another Node version later, change the number in `.nvmrc` and in `engines.node` in `package.json`, then run `nvm install && npm install`. Vercel picks its Node version from `engines.node`.

## Not built yet

- Anything that needs an AI model: auto-filling a day, importing bookings from forwarded email or Gmail.
- Wanderlog import brings over hotels, trains, buses and ferries, but not flights, rental cars or cruises.
- Live cursors and instant updates; changes from others appear within a few seconds.
