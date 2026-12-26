# Next.js store with a database

A shop whose catalogue lives in a SQLite database (`lib/db.ts`), using Node's built-in
`node:sqlite`, so there's nothing to install or connect.

- The shop page (`app/page.tsx`) is rendered on every request: search, category and order are SQL.
- Each product page is built from the database once, when the site is built.
- `GET /api/products?q=boot&c=Shoes` answers the same query as JSON.

The database is made in memory from `data/products.json` when a server function starts. To keep
data that changes (orders, accounts), point `lib/db.ts` at a hosted database such as Postgres and
put its address in the project's env vars as `DATABASE_URL`.

Run it here with `npm install` and `npm run dev` (Node 22.13 or later).
