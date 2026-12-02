# Self-hosting Rhino Viewer

Rhino Viewer runs as two containers defined in `compose.yaml`:

- **app**: the built frontend and the Fastify API on port 5190, served from one origin. It runs as a non-root user and stores model and image files in `/data/assets`.
- **postgres**: PostgreSQL 17.11. It has no host port in this configuration.

The Node and PostgreSQL images are pinned by digest. Two named volumes hold the data: `proposal_assets` (uploaded files) and `proposal_database` (PostgreSQL). On startup the app runs database migrations in a transaction under a PostgreSQL advisory lock. It then creates the owner account from `OWNER_EMAIL` and `OWNER_PASSWORD`, but only if no owner exists yet. Changing those variables later does not overwrite existing credentials.

`/api/health` is the readiness check. It confirms that the database answers and that the asset directory exists. Both the Dockerfile and `compose.yaml` use it as the container health check.

This guide covers three setups:

1. [Try the production image locally](#1-try-the-production-image-locally)
2. [Deploy on any Docker host](#2-deploy-on-any-docker-host)
3. [Deploy with Coolify](#3-deploy-with-coolify)

For day-to-day development, use the steps in the [README](README.md#getting-started) instead.

## 1. Try the production image locally

Production mode requires an HTTPS origin. To try the real image on your own machine over plain HTTP, add a small override file that switches the app to development mode and publishes its port on `127.0.0.1` only.

1. Create a `.env` with random local credentials. This needs Node.js but no installed dependencies:

   ```sh
   npm run setup:local
   ```

2. Save this as `compose.local.yaml` next to `compose.yaml`:

   ```yaml
   # Local trial of the production image over plain HTTP. Not for real deployments.
   services:
     app:
       environment:
         NODE_ENV: development
         APP_ORIGIN: http://127.0.0.1:5192
       ports:
         - '127.0.0.1:5192:5190'
   ```

3. Build and start both containers, waiting until they are healthy:

   ```sh
   docker compose -f compose.yaml -f compose.local.yaml up -d --build --wait
   ```

4. Open `http://127.0.0.1:5192` and sign in with `OWNER_EMAIL` and `OWNER_PASSWORD` from `.env`.

5. Stop it with `docker compose -f compose.yaml -f compose.local.yaml down`. Add `-v` to delete the trial data as well.

## 2. Deploy on any Docker host

You need:

- a Linux server with Docker Engine and the Compose plugin
- a domain such as `viewer.example.com` whose DNS points to the server
- a reverse proxy that terminates HTTPS, such as Caddy, Traefik or nginx

Steps:

1. Clone the repository on the server.

2. Create the configuration and keep it private:

   ```sh
   cp .env.example .env
   chmod 600 .env
   ```

   `compose.yaml` reads five values from `.env` and sets the rest itself:

   | Variable            | Value                                                                                   |
   | ------------------- | --------------------------------------------------------------------------------------- |
   | `APP_ORIGIN`        | Public HTTPS origin, such as `https://viewer.example.com`, with no path or port         |
   | `POSTGRES_PASSWORD` | A random hex string, for example from `openssl rand -hex 24`. Hex needs no URL escaping |
   | `SESSION_SECRET`    | At least 32 random characters, generated separately, for example `openssl rand -hex 48` |
   | `OWNER_EMAIL`       | Email for the owner account                                                             |
   | `OWNER_PASSWORD`    | Initial owner password, 12 to 1024 characters                                           |

3. Publish the app port to the server itself, so that only the reverse proxy can reach it. Docker Compose loads a file named `compose.override.yaml` automatically:

   ```yaml
   services:
     app:
       ports:
         - '127.0.0.1:5190:5190'
   ```

4. Point the reverse proxy at `127.0.0.1:5190`. Whichever proxy you use, it must terminate HTTPS, forward the `X-Forwarded-Proto` header, and allow at least 250 MB per request and up to 15 minutes per upload. With Caddy, which obtains certificates and forwards that header by default, the site block is:

   ```
   viewer.example.com {
   	reverse_proxy 127.0.0.1:5190
   }
   ```

5. Start the stack:

   ```sh
   docker compose up -d --build --wait
   ```

6. Verify the deployment (see [Check a deployment](#check-a-deployment)) and schedule the [cleanup command](#remove-failed-uploads).

To update, pull the new code and run step 5 again. Never remove the volumes during normal updates.

## 3. Deploy with Coolify

[Coolify](https://coolify.io) can build and run `compose.yaml` directly.

1. Add the repository as a **Docker Compose** application, using `compose.yaml` and the branch you deploy from. For a private fork, give Coolify read access, for example with a read-only deploy key.
2. Set the five environment variables from the table above.
3. For `POSTGRES_PASSWORD`, `SESSION_SECRET` and `OWNER_PASSWORD`, turn off **Available at Buildtime** and keep **Available at Runtime** on. Coolify parses the Compose file twice with separate environments. `compose.yaml` therefore lets those values be empty while it builds, and PostgreSQL and the app check them when they start. The image does not need the secrets to build.
4. Give the **app** service the domain `https://viewer.example.com:5190` in Coolify's domain field. The `:5190` suffix tells Coolify which container port to route to. The public origin is still `https://viewer.example.com`, and `APP_ORIGIN` must not include the port. Point the domain's DNS to the server and let Coolify issue the certificate. See Coolify's guides to [domains](https://coolify.io/docs/knowledge-base/domains) and [Docker Compose](https://coolify.io/docs/knowledge-base/docker/compose).
5. Deploy, then [check the deployment](#check-a-deployment).
6. Add a scheduled task on the app container that runs `node build/server/cleanup.js` once a day (see [Remove failed uploads](#remove-failed-uploads)).

## Check a deployment

1. Sign in and publish a proposal made from a test model, such as the built-in example.
2. Open its share link in a separate browser profile and check the saved views, layer controls and images.
3. Revoke the link from **Projects** and confirm that the proposal no longer opens on reload.
4. Redeploy and confirm that the project and its files are still there.

## Scaling and storage

Run one app replica. Files are stored on the local volume through the local storage adapter in `server/storage.ts`, so running several app servers would first need an adapter for shared or object storage.

## Content Security Policy

Rhino's pinned runtime uses Embind, which generates JavaScript at runtime. Only `/rhino-metadata.worker.js` and `/rhino/geometry.worker.js` get the CSP permission `unsafe-eval`. The main app and the recipient pages run without it. The install script extracts the geometry worker from the pinned Three.js loader into a static file and keeps its license and decoding behavior.

## Upload and access behavior

- Limits: models up to 250 MB (GLB), images up to 25 MB, and up to 50 images, 100 saved views and 5,000 layers per proposal. The original `.3dm` file is never uploaded.
- Uploads stream to private temporary files. The server checks file signatures and the GLB container and its resource references before accepting a file. Only self-contained GLB files are accepted; external resource URLs are rejected.
- The browser shows upload progress and can retry a failed upload while the publishing dialog stays open. Resuming after the dialog is closed or the page is reloaded is not implemented.
- Publishing locks the revision and checks that every referenced file exists and is complete. A published revision cannot be overwritten; publish a new revision to change a proposal.
- Session cookies are HTTP-only, SameSite Strict, and marked secure in production. Sessions are stored in PostgreSQL, and signing in issues a new session ID. Requests that change data must come from the configured origin and carry an application header. No cross-origin API access is enabled. Sign-in and API requests are rate limited.
- Share tokens are random and stored only as hashes. They travel in the URL fragment, so browsers do not send them in request URLs or referrers. The recipient's browser sends the token in an `Authorization` header with every manifest, model and image request. Protected responses use `Cache-Control: private, no-store`, and routine request logging is off. Configure any proxy or monitoring in front of the app to redact cookies and `Authorization` headers too.
- Revoking a link or letting it expire blocks new requests. It cannot remove files a recipient has already downloaded or a model already open in a browser tab.

## Remove failed uploads

Run this once a day inside the app container:

```sh
node build/server/cleanup.js
```

On a plain Docker host, a cron entry such as this one works (adjust the path):

```
15 3 * * * cd /srv/rhino-viewer && docker compose exec -T app node build/server/cleanup.js
```

It removes unfinished drafts older than 24 hours along with their files, and temporary or orphaned files older than 24 hours. Published revisions are never touched. The app also deletes expired sessions every hour. Outside Docker, `npm run cleanup` runs the same command when the production environment variables are set.

## Back up and restore

Back up **both** PostgreSQL and the asset volume, together, to a separate server or storage service. The database contains password hashes and session records, so encrypt the backups and restrict access to them. A backup of the hosting panel itself (for example a Coolify instance backup) does not include this application data.

To get a matching pair, stop the app briefly so nothing is written during the backup. Keep PostgreSQL running. From the deployment's Compose project, on a Linux shell:

```sh
mkdir -p backups
docker compose stop app
docker compose exec -T postgres pg_dump -U rhino_viewer -d rhino_viewer -Fc > backups/database.dump
docker compose run --rm --no-deps --entrypoint tar app -C /data/assets -czf - . > backups/assets.tar.gz
docker compose start app
```

Check each command's exit status before trusting the backup, and restart the app even if a backup command fails. Keep several dated sets, and record the deployed Git commit and configuration alongside them. Do not pipe database dumps through Windows PowerShell text redirection, which can corrupt binary data. Use the server's shell or a tool that preserves bytes.

Restore into a **new, empty** Compose project with fresh volumes:

```sh
docker compose up -d postgres
docker compose exec -T postgres pg_restore -U rhino_viewer -d rhino_viewer --no-owner --no-privileges < backups/database.dump
docker compose run --rm --no-deps --entrypoint tar app -C /data/assets -xzf - < backups/assets.tar.gz
docker compose up -d app
```

Before sending traffic to the restored copy, check owner sign-in, an existing share link, its images and model navigation over HTTPS. A changed `APP_ORIGIN` only affects new links; existing links need the original domain routed to the restored app. Restoring an older database also restores older revocation state, so re-revoke any links that were revoked after the backup was taken.
