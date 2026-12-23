# Brayden & Cate — wedding website

The existing HTML/CSS website now sends RSVPs to a Node.js API backed by SQLite. No external npm packages or separate database service are required. Use Node.js 24.

## Local setup

1. Copy `.env.example` to `.env`.
2. Generate a unique admin password with `node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"` and set `RSVP_ADMIN_PASSWORD` in `.env`. Do not commit the file.
3. Run `npm test`, then `npm start`.
4. Open http://localhost:3000/ and submit a sample RSVP.
5. Visit http://localhost:3000/rsvpinfo and enter the admin username (default `admin`) and password. The dashboard shows responses, yes/no counts and total guests (including the responding guest).

## Party size and meal choices

Guests who accept select their party size (including themselves), then enter the name and entrée for each attendee. Guest 1 uses the responding person's name. Declines skip all party and meal fields. The menu is configured in `menu.json` and validated by the server: Chicken Cordon Blu and New York Strip. The dashboard counts meals by entrée and shows each guest's name and selection. Older RSVPs remain intact and are marked as missing meals rather than assigned a meal automatically.

The local database is `data/rsvps.sqlite` by default. The dashboard and list API both require authentication. The public form saves only after successful validation. Declines always count as zero guests. Retry protection prevents repeat submissions with the same request ID within the current page session. The RSVP remains an open form: guests can submit again on another visit, and the dashboard does not enforce an invitation list, plus-one entitlement or one response per household. Review repeat or suspicious entries manually.

## Deployment

Use a host that runs a continuously available Node.js 24 web service or the included Dockerfile. Static-only hosting will not run the API. A persistent disk or volume is required: an ephemeral container filesystem can lose all RSVPs on restart or redeployment.

- Build: no npm install required; if the host requires a build command, use `npm test`.
- Start: `npm start`, or build/run the Dockerfile. Use the host-provided `PORT`.
- Configure `RSVP_ADMIN_PASSWORD` as a host secret and optionally `RSVP_ADMIN_USER`.
- Mount a persistent volume and set `DB_PATH` to an absolute filename in that volume (for Docker, mount at `/app/data` and ensure it is writable by the container's node user).
- Run **one application instance** with its persistent disk; configure the host to use HTTPS and redirect HTTP. HTTP Basic authentication must only be used over HTTPS in production.
- Health check: GET `/health`.
- Do not expose SQLite files, backups or credentials publicly. The application only serves explicitly allowed public files.
- Back up SQLite with its online backup mechanism or a consistent snapshot of the database and WAL; do not copy a live database file alone. Test restoring a backup. Remove test responses before sharing the link (use a fresh production database).
- Verify a real submission, a decline, dashboard sign-in, unauthorized access denial, and a restart/redeploy that retains both RSVPs. Remove test entries before launch.
- The public RSVP endpoint has a basic per-connection-IP submission limit. A reverse proxy can group guests under one IP; monitor rate limits and configure additional abuse protections at the host if needed. For invite-only lookup, implement invitation tokens before launch.

## Wedding content to verify before launch

The existing July 24, 2027 date and May 1 RSVP deadline are preserved (the deadline is displayed, not enforced by code). The details section still contains generic venue names and Anderson, SC, although the location section names Glassy Mountain Chapel and The Westin in Greenville. Confirm exact addresses, schedule and travel time, hotel rates and links, and the placeholder Amazon and Target registry links before publishing. Confirm whether the open RSVP form and 1–10 guest limit match your actual invitation policy.
