# Rhino Viewer implementation plan

Status: in progress. The viewer, owner backend, durable storage, and link-sharing workflow are deployed on Hetzner through Coolify and checked over HTTPS with synthetic models. Off-server backups and restoration, full real-project comparison, and physical-device performance validation remain pending.

Created: 2026-09-06.

## 1. Product goal

Publish a Rhino design proposal and send a friend or client one link. They can open the proposal in a browser, orient themselves in the model, switch between saved viewpoints, and see accompanying renderings without installing Rhino or creating an account.

The owner controls which geometry, views, and images appear in each published proposal. The first release is for one owner sharing proposals with multiple recipients.

## 2. Agreed architecture

Host the application on an existing Hetzner server managed through Coolify. Use our own backend, database, and file storage.

| Component            | Choice                               | Responsibility                                                                  |
| -------------------- | ------------------------------------ | ------------------------------------------------------------------------------- |
| Web interface        | React, TypeScript, Vite              | Project management, publishing, rendering gallery, viewer controls              |
| 3D engine            | Three.js                             | Interactive display, camera navigation, object selection, visibility            |
| Rhino importer       | rhino3dm and Three.js Rhino3dmLoader | Read compatible geometry, layers, objects, materials, and named views           |
| Published package    | GLB, JSON manifest, image assets     | Deliver the selected model and its presentation metadata                        |
| Backend              | Node.js with Fastify                 | Owner sessions, uploads, projects, revisions, sharing, protected asset delivery |
| Database             | PostgreSQL                           | Users, projects, revisions, asset records, and share-link records               |
| Initial file storage | Persistent server directory          | Source files, prepared models, renderings, and thumbnails                       |
| Deployment           | Docker Compose through Coolify       | Application and database containers, routing, configuration, health checks      |

The application container serves both the compiled frontend and the API on the same origin. PostgreSQL is accessible on the internal container network. Model and image bytes live on disk; database records reference generated storage keys.

```mermaid
flowchart LR
    A[Owner: Rhino model and renderings] --> B[Browser import and preview]
    B --> C[Prepare GLB and proposal manifest]
    C --> D[Node.js application on Hetzner]
    D --> E[(PostgreSQL)]
    D --> F[Persistent asset storage]
    G[Recipient opens share link] --> D
    D --> H[Three.js viewer in recipient browser]
```

Interactive rendering runs on the recipient's device. The initial server primarily handles storage and delivery. Preparation runs in the owner's browser, using workers where supported; a small Rhino script can prepare missing meshes before import. Introduce a server conversion worker only if real models demonstrate a need.

## 3. First-release experience

### Owner

1. Sign in and create a project with a title and description.
2. Import a Rhino model and review compatibility warnings.
3. Choose the objects or layers to publish and the initial camera view.
4. Select, rename, and order imported named views.
5. Add renderings and optionally associate each image with a saved view.
6. Preview the proposal as a recipient would see it.
7. Publish an immutable revision and create its share link.
8. Copy, expire, or revoke that link from the project screen.

### Recipient

- Open the link without a Rhino installation or account.
- See the proposal title, revision, loading progress, and a useful starting view.
- Orbit, pan, and zoom using mouse or touch controls.
- Return to the starting camera with a clear Reset view action.
- Select a saved view such as Entrance, Living room, or Garden.
- Show or hide owner-approved model parts, such as the roof or furniture.
- Open a rendering gallery and move to an image's associated 3D camera.
- Receive a clear message for unavailable links, unsupported graphics, or failed asset loading.

Begin interior exploration with saved cameras. Add looking around from a fixed interior position after the camera import has been validated. Free walking and collision detection are later features.

## 4. Rhino import and publishing strategy

### Validate direct 3DM loading first

Use a representative real project to establish what transfers correctly before committing to the full publishing pipeline. Pin compatible Three.js and rhino3dm versions after this investigation.

The loader reads saved meshes for Breps and extrusions. A readable 3DM file does not guarantee that all surfaces can be displayed. Missing geometry must produce a visible warning; the owner must not unknowingly publish an incomplete proposal.

Validate:

- Meshes, Breps, extrusions, SubD objects, curves, blocks, and nested instances present in the sample.
- Layer hierarchy, visibility, object names, identifiers, and any required user metadata.
- Material colors, transparency, embedded textures, and texture coordinates.
- Perspective and orthographic named views, including an interior perspective.
- Units, model orientation, world origin, bounds, and camera clipping.

If saved meshes are missing, prepare them in Rhino and retry. Design a small Rhino export helper if this is a recurring issue. Server-side Rhino Compute is a future option for automatic meshing or Grasshopper operations, with its hosting and licensing evaluated separately.

### Prepare a browser package once per revision

The proposed publishing output contains:

- `model.glb`: selected display geometry and supported materials.
- `manifest.json`: versioned presentation metadata.
- Renderings and view thumbnails stored as separate image assets.

Normalize the imported scene through a common internal representation before GLB export. Apply any change of axes, units, or origin consistently to geometry, instances, and saved cameras. Preserve object-to-layer mapping in stable identifiers carried into the exported model. Read the exported GLB back through the recipient viewer before publishing.

The manifest records its schema version, project/revision identity, model asset ID, units, coordinate transform, bounds, default camera, named cameras, layer hierarchy, visibility controls, and rendering-to-view associations. Camera records include projection type and the parameters needed to reconstruct the frustum and orientation. Screen aspect ratio and Rhino-specific projections must be checked explicitly; unsupported cases get documented fallbacks.

Rhino metadata does not automatically survive generic GLB export. Preserve the fields the viewer needs explicitly. Include only owner-approved geometry and presentation metadata in the shared package. Keep any retained original 3DM owner-only.

Start with faithful geometry and material conversion. Add simplification and geometry/texture compression after measuring real files, while preserving instancing and the granularity needed for visibility controls.

Uploaded renderings preserve the owner's finished image. The interactive model has its own real-time appearance; matching every Rhino or third-party render-engine effect is outside the initial scope.

## 5. Backend and data model

| Record       | Key data                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------ |
| User/session | Owner identity, credential hash, session expiry                                            |
| Project      | Owner, title, description, draft state, creation/update times                              |
| Revision     | Project, revision number, preparation status, manifest asset, publication time             |
| Asset        | Project/revision, type, storage key, MIME type, byte size, checksum, access classification |
| Share link   | Revision, token hash, creation time, optional expiry, revocation time                      |

Published revisions are immutable. Editing a proposal produces another revision, and an existing share link continues to reference the revision that was originally shared.

Conceptual API groups:

- `/api/auth/*`: owner sign-in, sign-out, and session management.
- `/api/projects/*`: owner-scoped project and draft operations.
- `/api/uploads/*`: authorized streaming uploads and completion checks.
- `/api/revisions/*`: package validation and publication.
- `/api/share-links/*`: owner creation, listing, and revocation of links.
- `/api/shared/*`: recipient proposal and asset access.

Publish only after all package assets are present and their references validate. Use a database transaction to mark the revision ready and make it shareable. Handle interrupted uploads and remove orphaned temporary files without touching published assets.

Use a maintained authentication/session library with secure HTTP-only cookies, password hashing, CSRF protection where needed, and rate limits. Start with one provisioned owner and no public registration.

Share links use cryptographically random tokens stored as hashes. The server checks revision access and asset membership on every recipient asset request. Token-based links authorize anyone who possesses the link. Optional recipient passwords can be added after the basic sharing flow works.

Avoid exposing the storage directory as an unrestricted static route. Use generated storage keys, bounded uploads, file-type validation, and path containment checks. Do not include share tokens in routine logs or send them through referrers. Use an explicit private caching policy for protected content. Revocation prevents subsequent authorized requests; it cannot remove content already downloaded by a recipient.

## 6. Hetzner and Coolify deployment

Deploy a Docker Compose stack containing:

1. `app`: built React frontend and Fastify API, with a persistent asset mount.
2. `postgres`: database with its own persistent data volume.

Configure the domain and HTTPS through the existing Coolify setup. Keep database credentials and session secrets in deployment configuration. Commit an example environment file containing placeholders when the application is scaffolded.

Account for large model uploads: stream data to disk, align application and proxy size/time limits, show progress, and handle interrupted transfers. Add resumable uploads if sample sizes or real connections justify them. Stream downloads instead of buffering whole models in the API process.

Provide health/readiness checks, structured logs, versioned database migrations, and a documented deployment procedure. Pin container/dependency versions and retain lockfiles. Verify model loading and asset persistence after a redeployment.

Back up PostgreSQL and uploaded assets to a separate server or storage destination. Coordinate backups so restored database records have their referenced files, retain multiple recovery points, and run a restore exercise before relying on the deployment. Coolify's own instance backup does not include application data.

Keep file access behind a storage interface so local disk can later be replaced with S3-compatible storage. A multi-server application deployment will require shared/object storage; attaching multiple servers to Coolify does not share a local disk volume.

## 7. Implementation milestones and acceptance criteria

### Milestone 1: Rhino compatibility prototype

- [x] Scaffold the React/TypeScript viewer and import adapter.
- [x] Load local 3DM files with progress, cancellation, and useful error reporting (verified with generated fixtures).
- [x] Implement orbit, pan, zoom, reset, and model fitting.
- [x] Import layers and saved cameras.
- [ ] Validate the owner's representative local 3DM and measure physical-device performance.
- [ ] Compare the sample against Rhino and record unsupported content.

Acceptance: all expected sample geometry is displayed or explicitly accounted for; layer toggles work; an exterior view and an interior named view match their intended position, orientation, and projection. Record load time, memory observations, and interaction performance on a desktop and a representative phone.

Implementation notes and current evidence: [COMPATIBILITY.md](COMPATIBILITY.md). A local rendering gallery with view associations is also available as groundwork for Milestone 2; it does not yet publish a proposal package.

### Milestone 2: Proposal package and presentation

- [x] Create the versioned manifest and GLB publishing adapter.
- [x] Preserve object/layer associations and transforms without changing coordinates; complex nested-instance fidelity still needs real-file comparison.
- [x] Add saved-view navigation, default view, and rendering gallery.
- [x] Add owner selection of published layers/images and view selection, names, and order. Per-object selection remains deferred.
- [x] Preview the exported package using the recipient viewer.

Acceptance: the exported package reproduces the approved model, cameras, layers, and image associations without reading the original 3DM. Shared assets contain only selected content. Large or unsupported inputs have a clear recovery path.

### Milestone 3: Owner backend and durable storage

- [x] Add Fastify, PostgreSQL schema/migrations, and owner sessions.
- [x] Implement project management, streaming uploads, and asset records.
- [x] Implement draft preparation and atomic revision publication.
- [x] Add storage cleanup for failed uploads and a local storage adapter. The cleanup command must be scheduled on the selected host.

Acceptance: the owner can create, revisit, and publish a proposal; projects and assets survive application restarts; unauthorized users cannot access owner routes or original source files; failed uploads cannot create a published but broken revision.

### Milestone 4: Complete link-sharing flow

- [x] Create revision-specific share links with expiry and revocation.
- [x] Enforce recipient access for the manifest and every referenced asset.
- [x] Implement recipient loading, error states, touch controls, and reset. Physical phone performance remains unmeasured.
- [x] Preserve rendering-to-camera associations and approved visibility controls; browser checks cover the shared package workflow.

Acceptance: a fresh browser on another device can open the link without an account and explore the proposal. Expired/revoked links fail on new requests. A valid link cannot fetch another project's assets. Publishing a new revision leaves older links unchanged.

### Milestone 5: Coolify deployment and recovery

- [x] Add production Dockerfile, Compose configuration, and environment example. See [DEPLOYMENT.md](../DEPLOYMENT.md).
- [x] Connect the private GitHub repository to the chosen Coolify instance.
- [x] Configure the selected Hetzner host, domain, TLS, persistent storage, and secrets.
- [ ] Set up application/database backups and document restoration.
- [x] Verify uploads, shared links, and persistence through a deployment.

Acceptance: the deployed application passes the full owner-to-recipient workflow over HTTPS, database access remains internal, existing proposals survive redeployment, and a restored backup produces a working proposal on a clean target.

## 8. Verification approach

- Keep private sample models and client renderings outside Git.
- Use small synthetic fixtures for repeatable geometry and camera checks where practical.
- Test camera/coordinate conversion, layer mapping, and package round trips.
- Integration-test ownership, share expiry/revocation, asset membership, and publication failure paths.
- Exercise the full publish/open workflow in browser tests, including an unauthorized direct asset request.
- Visually compare representative named views and renderings against Rhino.
- Set concrete performance budgets after the first sample measurements; track model size, load time, and interaction responsiveness through optimization.

## 9. Deferred features

- Optional passwords on shared proposals.
- Interior walking with collision detection.
- Section cuts and measurements.
- Comments, annotations, and approval workflows.
- Proposal/option comparison and revision comparisons.
- Automated Rhino export/publishing integration.
- Server-side conversion and Grasshopper interaction.
- Multiple owners, organizations, and shared editing.
- Object storage and multiple application replicas.

## 10. Inputs needed during implementation

These are implementation inputs, not reasons to delay preparing the project:

- One representative 3DM with named views and several corresponding renderings.
- Rhino version, typical model sizes, and material/rendering tools in use.
- Intended desktop/mobile devices and the priority of interior navigation.
- Rhino Viewer is deployed on a Hetzner server through Coolify, using a read-only GitHub deploy key and a temporary generated HTTPS domain. Capacity under larger workloads and a backup destination remain to be determined; see [DEPLOYMENT.md](../DEPLOYMENT.md).
- Default link expiration policy and whether recipient passwords are needed at launch.

## 11. Technical references

- [Three.js Rhino3dmLoader](https://threejs.org/docs/pages/Rhino3dmLoader.html)
- [Rhino loader implementation](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/loaders/3DMLoader.js) - current development source; validate against the version chosen for implementation.
- [rhino3dm File3dm API](https://mcneel.github.io/rhino3dm/javascript/api/classes/File3dm.html)
- [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)
- [Rhino Compute capabilities](https://developer.rhino3d.com/en/guides/compute/features/)
- [Coolify Docker Compose](https://coolify.io/docs/knowledge-base/docker/compose)
- [Coolify persistent storage](https://coolify.io/docs/knowledge-base/persistent-storage)
- [Coolify backup scope](https://coolify.io/docs/knowledge-base/how-to/backup-restore-coolify)
- [Garage on Coolify](https://coolify.io/docs/services/garage)
