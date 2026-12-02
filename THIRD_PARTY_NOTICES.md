# Third-party notices

Rhino Viewer is MIT licensed (see [LICENSE](LICENSE)). It ships or serves the following third-party code and fonts. Their licenses apply to those parts. After `npm ci`, each package's license text is in its folder under `node_modules/`. The one exception is `rhino3dm` (copyright Robert McNeel & Associates and contributors), whose npm package declares the MIT license in its `package.json`; the full text is in the [rhino3dm repository](https://github.com/mcneel/rhino3dm).

## Served to the browser as static files

| Component                                          | Version                       | License     | Where it ships                                                                                                                                                            |
| -------------------------------------------------- | ----------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [rhino3dm](https://github.com/mcneel/rhino3dm)     | 8.32.2                        | MIT         | `public/rhino/rhino3dm.js` and `rhino3dm.wasm`, copied from the npm package by `scripts/prepare-rhino.mjs` at install time                                                |
| [Three.js](https://github.com/mrdoob/three.js)     | 0.185.1                       | MIT         | Bundled into the frontend. `public/rhino/geometry.worker.js` is generated from Three.js's `3DMLoader` at install time and carries the Three.js license text in its header |
| [DM Sans](https://github.com/googlefonts/dm-fonts) | 5.3.0 (`@fontsource/dm-sans`) | SIL OFL 1.1 | Font files bundled into the frontend build                                                                                                                                |
| [Manrope](https://github.com/sharanda/manrope)     | 5.3.0 (`@fontsource/manrope`) | SIL OFL 1.1 | Font files bundled into the frontend build                                                                                                                                |

`public/rhino/` is generated and ignored by Git, so the files above are not stored in this repository.

## Other runtime dependencies

| Package                                                                         | Version                        | License |
| ------------------------------------------------------------------------------- | ------------------------------ | ------- |
| [React](https://github.com/facebook/react) and React DOM                        | 19.2.8                         | MIT     |
| [Lucide React](https://github.com/lucide-icons/lucide) (icons)                  | 1.41.0                         | ISC     |
| [Fastify](https://github.com/fastify/fastify)                                   | 5.12.3                         | MIT     |
| `@fastify/cookie`, `@fastify/session`, `@fastify/rate-limit`, `@fastify/static` | 11.1.2, 11.1.2, 11.2.0, 10.1.3 | MIT     |
| [node-postgres](https://github.com/brianc/node-postgres) (`pg`)                 | 8.23.0                         | MIT     |
| [Zod](https://github.com/colinhacks/zod)                                        | 4.5.4                          | MIT     |

Development-only tools (TypeScript, Vite, Vitest, Playwright, Prettier, tsx and type packages) are not shipped in the production image. `npm prune --omit=dev` removes them during the Docker build.

## Documentation images

The architecture diagram (`docs/diagrams/architecture.html` and its renders `docs/images/architecture-light.png` and `architecture-dark.png`) contains five [Lucide](https://lucide.dev) icons (box, eye, server, database, folder-open), pasted as inline SVG. Lucide is licensed under the ISC license, copyright Lucide Icons and Contributors. The diagram uses the DM Sans and Manrope fonts listed above.

## Container images

The production Docker setup (`Dockerfile`, `compose.yaml`) uses the official `node:24-bookworm-slim` and `postgres:17.11-alpine` images, pinned by digest. The local development database (`compose.dev.yaml`) uses `postgres:17.11-alpine` by tag. Each image carries its own licenses.
