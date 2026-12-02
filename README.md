# Rhino Viewer

Share a Rhino model with a client through a link. They orbit the 3D model, jump between saved views and see renderings, all in the browser with nothing to install.

<img src="docs/images/hero.png" alt="Rhino Viewer showing a courtyard house model in 3D, with saved views in the left sidebar and two renderings in a strip below the model" width="100%">

## What it does

Architects and designers often need to show a Rhino model to clients who don't have Rhino. Rhino Viewer opens the `.3dm` file in the browser, lets you choose which layers, views and renderings to include, and publishes them as a link you send to your client. The client explores the model on their own screen, and you can see every revision you've sent and switch off any link at any time.

<!-- TODO live demo: after viewer.howtorhino.com is deployed with one published demo proposal
     (use the built-in "Courtyard House" example, never a client model), replace this comment with:
**[Open the live demo](https://viewer.howtorhino.com/s#DEMO_TOKEN)**
-->

## Features

- **Clients just open a link.** The proposal opens in a web browser, with mouse or touch controls. There is no app to install and no account to create.
- **Your Rhino file, read directly.** `.3dm` files open in the browser with their layers, named views and Rhino display colors. `.3ds` files are supported too. An import report lists anything the browser could not display.
- **Saved viewpoints.** Rhino's named views, perspective and orthographic, become one-click viewpoints. You pick, rename and order them before sharing.
- **Renderings next to the model.** Add JPG, PNG or WebP renderings and link each one to a viewpoint, so the client can jump from an image straight into the 3D model.
- **You choose what to share.** Select layers, views and images for each proposal. Excluded geometry is removed from the shared package, and the original `.3dm` file is never uploaded.
- **Revisions that never change.** Each publish creates a numbered revision that cannot be overwritten. A link always shows the revision it was created for.
- **Links you control.** Links can expire after 7 or 30 days or never, and you can revoke any link from the Projects page.
- **Runs on your own server.** One owner account and a PostgreSQL database, packaged with Docker Compose for any Docker host or Coolify.

## Screenshots

<img src="docs/images/demo.gif" alt="Animated walkthrough: a client orbits the model, opens two saved views, opens a rendering and jumps into its matching 3D view" width="100%">

What the client sees: orbiting the model, switching saved views, and opening a rendering that jumps to its matching view.

<img src="docs/images/publish-setup.png" alt="The Make it a proposal dialog with fields for title, description and starting view, and checklists of layers, saved views and renderings" width="100%">

Choosing the layers, saved views and renderings to include before publishing.

<img src="docs/images/share-link.png" alt="The publishing dialog after publishing, showing a preview of the proposal and the new share link with a Copy link button" width="100%">

After publishing: a preview of exactly what the client will see, and the new share link.

<img src="docs/images/owner-projects.png" alt="The Projects page with one project, two published revisions and two share links, one of them revoked" width="100%">

The owner's Projects page: published revisions and their share links, one active and one revoked.

All screenshots use the built-in "Courtyard House" example model and demo images made from it.

## How it works

The owner's browser does the Rhino work. It reads the `.3dm` file with `rhino3dm`, Rhino's open-source WebAssembly library, inside Web Workers, and Three.js draws the scene. On publish, the browser exports the selected geometry to a GLB file with a JSON manifest (views, layers, starting camera and rendering links) and uploads them together with the renderings.

The Fastify API stores the files in a private asset folder and the project, revision and link records in PostgreSQL. A share link carries a random token in the URL fragment. The client's browser sends that token with every request, and the API checks that the link is active and that each file belongs to that revision. Clients load only the GLB, the manifest and the images; they never download the Rhino runtime or the original file.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.png">
  <img src="docs/images/architecture-light.png" alt="Architecture: in the browser, the owner workspace reads the .3dm file with rhino3dm and publishes a GLB, a manifest and renderings to the Fastify API, which keeps records in PostgreSQL and files in an asset folder. The client viewer opens the link and loads the proposal from the API with its share token." width="100%">
</picture>

More detail: [docs/PLAN.md](docs/PLAN.md) (architecture and milestones), [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) (what imports correctly) and [DEPLOYMENT.md](DEPLOYMENT.md) (security and self-hosting).

## Tech stack

| Part         | Technology                                                                         |
| ------------ | ---------------------------------------------------------------------------------- |
| Viewer       | React 19, TypeScript, Vite, Three.js                                               |
| Rhino import | `rhino3dm` 8.32 (WebAssembly) in Web Workers, Three.js `3DMLoader` and `TDSLoader` |
| Server       | Node.js, Fastify 5, Zod                                                            |
| Data         | PostgreSQL 17 and a persistent asset folder                                        |
| Delivery     | Docker, Docker Compose, Coolify-compatible                                         |
| Tests        | Vitest, Playwright                                                                 |

Built with AI-assisted development (Claude). Architecture, review and testing by Dusan.

## Getting started

**Prerequisites:** Node.js 22.12 or newer and Docker Desktop (or Docker Engine with Compose). These steps were last run on a clean checkout with Node.js 23.8 and Docker 28.2 on Windows.

```sh
npm ci               # install dependencies; also copies the Rhino runtime into public/rhino
npm run setup:local  # write .env with random local credentials (keeps an existing .env)
npm run db:up        # start PostgreSQL in Docker on 127.0.0.1:55432
npm run dev:api      # start the API on port 5190
```

In a second terminal:

```sh
npm run dev          # start the web app on port 5188
```

Open <http://127.0.0.1:5188>. The workspace opens with the built-in example model. Use **Open model** to load your own `.3dm` or `.3ds` file, or drag it onto the page.

To publish, choose **Publish proposal** and sign in with `OWNER_EMAIL` and `OWNER_PASSWORD` from `.env`. Pick the layers, views and renderings, preview the result, then choose **Publish and create link**. **Projects** lists your revisions and links. Links created locally only work on your computer; deploy the app to a public HTTPS domain before sending them to anyone.

**Configuration.** `npm run setup:local` creates everything needed for local development. For a server, start from [`.env.example`](.env.example), which lists every variable with a comment, and follow [DEPLOYMENT.md](DEPLOYMENT.md).

**Model tips.** Save `.3dm` files with render meshes, because Rhino's Save Small can leave out the meshes the browser needs. Models are limited to 250 MB and rendering images to 25 MB.

**Production build.** `npm run build` writes the frontend to `dist/` and the API to `build/`, and `npm start` serves both when the environment variables are set. [DEPLOYMENT.md](DEPLOYMENT.md) covers Docker, Coolify, backups and cleanup.

## Tests

Start PostgreSQL first (`npm run db:up`). The browser tests start the API and the web app themselves if they are not already running.

```sh
npm test              # unit tests (Vitest)
npm run test:server   # API integration tests against PostgreSQL
npm run test:e2e      # browser tests (Playwright)
npm run build         # type checks and production build
npm run format:check  # Prettier
```

- **Unit tests** cover camera and frustum conversion, fit-to-screen on narrow and wide screens, layer handling, Rhino display colors, linework, 3DS import and the published package format.
- **Server tests** run in a temporary PostgreSQL schema. They cover owner isolation, origin checks, invalid, aborted and oversized uploads, immutable publishing, link expiry and revocation, access to files from other revisions, and data surviving an app restart.
- **Browser tests** generate their own small `.3dm` files and an image with `rhino3dm`, so no client models are needed. They cover importing, saved views, layers, display modes, edges and linework, and the full flow: publish, open the link in a fresh browser, then revoke it.

The browser tests use Microsoft Edge on Windows and Playwright's Chromium elsewhere. Set `PLAYWRIGHT_EXECUTABLE_PATH` to use another Chromium browser, or run `npx playwright install chromium`. Test screenshots are saved in the ignored `artifacts/` folder.

## Project structure

```
src/           React app: model workspace, viewer and publishing screens
  viewer/      Three.js scene, Rhino and 3DS import, cameras, display modes
  publishing/  publish dialog, Projects page, client proposal page
server/        Fastify API, database migrations, file storage, cleanup job
shared/        proposal manifest schema used by browser and server
scripts/       install, local setup and test fixture scripts
tests/         Playwright browser tests
public/        static files; the Rhino runtime is copied to public/rhino on install
docs/          plan, compatibility notes and images
```

## Status and roadmap

**Works today:** everything in the feature list above. It has been tested with generated Rhino files and the built-in example, and checked end to end on a live HTTPS deployment.

**Not yet validated:**

- A full comparison of a large real-world project against Rhino (blocks, complex materials, textures and cameras). So far real models have only been spot-checked. See [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).
- Performance on physical phones. The tests use a mobile-sized browser window only.
- Off-server backups for the reference deployment. The procedure is documented but not yet automated.

**Planned, not built:**

- optional passwords on shared proposals
- section cuts and measurements
- comments and approvals on proposals
- comparing revisions side by side
- walking through interiors
- multiple owners and teams
- object storage and multiple app servers

## License

MIT. See [LICENSE](LICENSE). Third-party components, including the `rhino3dm` runtime and the bundled fonts, are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

Built by Dusan Cvetković. I build websites and small apps for businesses. [Upwork profile](https://www.upwork.com/freelancers/~0179899f9004c4dd00)
