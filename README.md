# Brayden & Cate — wedding website

The wedding website sends RSVPs to a Node.js 24 API. Local development uses SQLite by default. Production can use Neon PostgreSQL via the official Neon serverless driver, so Render can host the application on its free web service without a persistent disk.

## Local setup

1. Copy `.env.example` to `.env`.
2. Generate a unique admin password with `node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"` and set `RSVP_ADMIN_PASSWORD` in `.env`. Do not commit the file.
3. Run `npm ci`, `npm test`, then `npm start`.
4. Open http://localhost:3000/ and submit a sample RSVP.
5. Visit http://localhost:3000/rsvpinfo and enter the admin username (default `admin`) and password. The dashboard shows responses, yes/no counts and total guests (including the responding guest).

## Party size and meal choices

Guests who accept select their party size (including themselves), then enter the name and entrée for each attendee. Guest 1 uses the responding person's name. Declines skip all party and meal fields. The menu is configured in `menu.json` and validated by the server: Chicken Cordon Blu and New York Strip. The dashboard counts meals by entrée and shows each guest's name and selection. Older RSVPs remain intact and are marked as missing meals rather than assigned a meal automatically.

The local database is `data/rsvps.sqlite` by default. The dashboard and list API both require authentication. The public form saves only after successful validation. Declines always count as zero guests. Retry protection prevents repeat submissions with the same request ID within the current page session. The RSVP remains an open form: guests can submit again on another visit, and the dashboard does not enforce an invitation list, plus-one entitlement or one response per household. Review repeat or suspicious entries manually.

## Free deployment: Render + Neon

1. In [Neon Console](https://console.neon.tech/), create a Free PostgreSQL project named `wedding`. Select a region near your Render service (e.g. US East). Open Connect and copy the database connection string. It contains a secret password: never commit it, publish it or paste it in a chat.
2. In [Render](https://dashboard.render.com/), create a **Web Service** from this GitHub repository. Select the branch containing this code (typically `master` after merging the pull request) and use the Node runtime, Free instance, build command `npm ci --omit=dev`, start command `npm start`, health check path `/health`.
3. Add the following environment variables through the Render dashboard:

   | Variable | Value |
   | --- | --- |
   | `NODE_VERSION` | `24.24.0` |
   | `DATABASE_URL` | Neon connection string (secret) |
   | `REQUIRE_CLOUD_DATABASE` | `true` |
   | `RSVP_ADMIN_USER` | `admin` or your preferred username |
   | `RSVP_ADMIN_PASSWORD` | Strong unique password, at least 16 characters (secret) |

   Render supplies `PORT`. Do not add `DB_PATH` or mount a disk for this deployment. The database schema is created automatically on startup. The server refuses to start on Render without `DATABASE_URL` instead of silently saving data in ephemeral storage.
4. Deploy and open the HTTPS URL. Test accepted and declined RSVPs, confirm the dashboard requires valid credentials at `/rsvpinfo`, and redeploy once to verify responses and meal counts persist. Remove only known test RSVPs from the production database before sending invitations.
5. If you want a custom domain, add it in Render after the verification above.

Render's free service can sleep and take time to wake. Neon has free-tier compute and storage limits: monitor usage and back up the data privately (e.g., via PostgreSQL's `pg_dump` utility or Neon's supported backup workflows). Do not expose the database credentials or backup publicly. HTTP Basic authentication must only be used over HTTPS in production.

Local SQLite and Neon are separate databases; any test responses already collected locally are not copied automatically. Keep the existing local file intact. If it contains real guest RSVPs that need to be imported, migrate them separately before sending invitations.

The public RSVP endpoint has a basic per-connection-IP submission limit. A reverse proxy can group guests under one IP; monitor rate limits and configure additional abuse protections at the host if needed. For invite-only lookup, implement invitation tokens before launch.

### Alternative paid SQLite hosting

If using SQLite on a non-Render host, mount a persistent volume and set `DB_PATH` to a filename inside the mount (e.g. `/app/data/rsvps.sqlite` for the included Dockerfile). Use one app instance, a consistent backup mechanism and HTTPS. Never use an ephemeral filesystem to store real RSVPs.

## Wedding content to verify before launch

The existing July 24, 2027 date and May 1 RSVP deadline are preserved (the deadline is displayed, not enforced by code). The details section still contains generic venue names and Anderson, SC, although the location section names Glassy Mountain Chapel and The Westin in Greenville. Confirm exact addresses, schedule and travel time, hotel rates and links, and the placeholder Amazon and Target registry links before publishing. Confirm whether the open RSVP form and 1–10 guest limit match your actual invitation policy.
