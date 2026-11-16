# Gravity Contractors CRM

Internal CRM for Gravity Contractors Ltd. It covers customers, leads, quotes, jobs, a calendar, invoices with HST and payments, expenses, marketing campaigns and reports.

The same code runs in two places:

| | Where | Database | Started by |
|---|---|---|---|
| **Online** | Cloudflare Workers (free plan) | Cloudflare D1 | `npm run deploy` |
| **Local** | This computer | `data/gravity.db` (SQLite file) | `npm start` |

All the logic lives in `src/core.js`. `worker.js` (Cloudflare) and `server.js` (local) are thin adapters around it.

## Online (Cloudflare)

Anyone can reach the site, but **nothing opens without signing in**. The only exception is client quote links: each one contains a long random code and shows that single quote.

### First-time setup (done once)

```bash
npx wrangler login                       # approve in the browser
npx wrangler d1 create gravity-crm       # copy the database_id it prints into wrangler.toml
npx wrangler secret put SETUP_CODE       # type a code you choose, e.g. a few random words
npm run deploy                           # prints the address, e.g. https://gravity-crm.<you>.workers.dev
```

Open the address. The first screen asks for the **setup code**, then creates the owner account. Without the code, nobody else can claim the site.

### Updating after changes

```bash
npm test && npm run test:cloud && npm run deploy
```

### Security built in

- **Sign-in lockout:** 8 wrong passwords for one email, or 25 from one connection, pauses sign-in for 15 minutes.
- **Sessions:** cookies are HttpOnly, Secure and SameSite. Changing a password signs out every other device. An admin can reset a team member's password, which signs that person out everywhere.
- **Security headers:** strict content-security policy, no framing, no MIME sniffing, HSTS. HTTPS is automatic on Cloudflare.
- **Staff permissions:** staff can't change company settings, manage users or download backups.
- **Passwords:** stored as PBKDF2-SHA256 hashes and never kept in readable form.

### Backups (online)

- **Automatic:** Cloudflare D1 keeps 30 days of history (Time Travel). To roll back to a moment:
  `npx wrangler d1 time-travel restore gravity-crm --timestamp=2026-11-14T09:00:00-05:00`
- **Manual:** an admin can use **Settings → Backup → Download backup** to save one file with all data. Keep a copy somewhere safe now and then.
- **Restoring a downloaded file online:**
  `npm run restore -- backup.json --sql restore.sql`, then `npx wrangler d1 execute gravity-crm --remote --file restore.sql`

## Local (this computer)

```bash
npm start            # http://localhost:3000 (only this computer can connect)
```

- **Auto-start:** `start-crm.vbs` runs the CRM silently at Windows login, using a shortcut in the Startup folder. To remove it, press Win+R, type `shell:startup`, and delete "Gravity CRM". Output goes to `data/server.log`.
- **Daily backups:** saved to `OneDrive\Gravity CRM Backups` (last 30 kept).
- **Restore a downloaded backup:** `npm run restore -- backup.json`. This replaces the local data.
- **Sample data to try things out:** `npm run seed`. To start fresh, stop the CRM and delete `data/`.

The online and local copies have **separate data**. To move local data online: download a backup locally, then restore it online as shown above.

## Testing

```bash
npm test             # the local version
npm run test:cloud   # the Cloudflare version, in Cloudflare's local simulator
```

Each run has 34 automated checks on a throwaway database, so real data is never touched:

- **`tests/api.test.mjs`** covers every feature with hand-worked figures. That includes HST, invoice numbering, payments, the quote cycle and every dashboard number to the cent.
- **`tests/security.test.mjs`** covers the setup code, lockout, security headers, password resets, and backup with a full restore round trip.
- **`tests/ui.test.mjs`** drives the real screens in headless Chrome, from sign-up through to a paid invoice and an accepted quote, and checks every page at phone size.

## How the numbers work

- **Generated revenue:** final price on completed jobs.
- **Expected revenue:** quoted price on jobs that are booked or in progress.
- **Collected:** payments received, by payment date.
- **Invoiced:** invoice totals including tax, by issue date. Void invoices are excluded.
- **Profit:** collected minus expenses.
- **Conversion rate:** leads created in the period that are now *Won*.
- **Follow-ups due:** open leads whose follow-up date is today or earlier.

All dates use Ontario time (America/Toronto), even though Cloudflare's servers run on UTC.

## Workflow

1. **Lead comes in.** Add it under Leads with a source and, optionally, a campaign. Set a follow-up date.
2. **Quote.** Click *Quote* on the lead. Fill in the scope, line items and deposit, then click *Send to client*. The client opens a branded page, downloads the PDF, and **accepts or declines** it. Then click *Book job from this quote*.
3. **Or convert directly** if you didn't quote. This creates the customer and can book the first job in the same step.
4. **Job day.** Use *Get Directions*, then *Start job* and *Mark completed* (enter the final price).
5. **Invoice** from the job. HST is filled in for you. Print/PDF or email it.
6. **Record payment.** The invoice moves to Paid automatically.
7. Log **expenses**, either linked to a job (to see job profit) or as general overhead.
