# Model compatibility notes

Verified on 2026-09-06 with Three.js 0.185.1 and rhino3dm 8.32.2.

## 3DS import

Added and checked on 2026-10-15 against generated binary 3DS fixtures using the pinned Three.js 0.185.1 reader.

- File selection and drag-and-drop accept `.3ds` case-insensitively, with the same 250 MB limit. Invalid, empty, truncated, and malformed files produce an error without replacing the current model. Chunk validation prevents zero-length chunk loops in the upstream reader.
- Mesh coordinates remain Z-up and the file's master scale is applied. Physical units are reported as unspecified. Named mesh objects appear as individual entries in Layers and can be hidden or excluded from a proposal.
- Materials is the initial display mode. Basic colors and material properties are read; explicit face-to-material assignments are preserved even when faces are nonconsecutive, with a fallback material for unassigned faces. Colors uses each object's first material color. Clay and Wireframe also work.
- External texture map chunks are skipped before parsing, so import makes no requests for paths or URLs embedded in the file. The import report identifies omitted texture maps. Separate texture files, cameras, lights, animation/keyframe transforms, source visibility flags, and smoothing groups are not supported by this import path.
- Tests cover geometry bounds, counts, master scale, mixed face materials, layer visibility, malformed data, file selection, drag-and-drop, visible material colors, error recovery, and exporting selected geometry to GLB and reloading it as a proposal with its overview camera and materials. Server persistence for 3DS has not been exercised in this run because the local PostgreSQL service was unavailable.
- Parsing uses the synchronous Three.js reader after an asynchronous file read; large models can temporarily block interaction. Real production files, complex transform fidelity, and large-file performance still need comparison with the originating application. Synthetic fixture success does not establish complete 3DS compatibility.

## Evidence from this prototype

The browser tests generate valid 3DM files using the pinned rhino3dm package. The fixtures include a room built from mesh boxes, a roof on a nested layer, an individually hidden reference object, two perspective cameras (exterior and interior), and an orthographic plan camera.

Automated checks cover:

- Reading actual binary 3DM data through the WASM metadata reader and Three.js loader.
- Importing saved view names, camera positions/directions, units, and nested layers.
- Opening perspective/interior/orthographic views and returning to an overview.
- Parent-layer visibility and the hidden-object rule.
- Invalid-file recovery without replacing the previous model.
- A Brep without a saved mesh producing visible import notices.
- Local rendering upload and association with a saved view.
- A mobile-sized layout with an accessible model panel.
- Local-only asset requests during synthetic model import.
- Layer-derived cyan and object-overridden gold display colors despite both objects sharing a red render material. Browser image checks cover the default Colors mode, switching to Materials/Clay and back, and layer visibility. Unit checks cover sRGB interpretation, shared-material isolation, and Rhino's pure-black shaded-surface convention.
- A muted color palette (including RGB 146/108/92 brown and neutral gray) checks that Colors applies equal shading to linear RGB channels without amplifying the source color. Top/front views, contact shading on/off, and restoring Colors after Materials/Clay are covered. The previous renderer brightened that brown to RGB 189/146/123 in the top-view fixture.
- Contact-shading image comparisons in Materials and Clay, using equivalent meter/millimeter rooms, with perspective/interior/orthographic camera switching, rotation, and resizing. Shader errors fail these browser checks.
- Coplanar linework in meter/millimeter fixtures, checked against images with the floor hidden, through zoom, grazing perspective, orthographic plan, Colors/Materials/Clay, and enabled/disabled contact shading. A line beneath a cabinet must remain hidden and become visible when the cabinet is hidden.
- Touching cabinet-panel fixtures in meters and millimeters verify continuous coplanar seams in Colors/Materials/Clay, at two zoom levels and 2x pixel density. More than 95% of sampled visible seams must remain distinct; a solid object in front must hide the seam. The previous depth/normal edge filter fails this fixture with zero seam coverage. Export tests verify generated outlines are not duplicated in published geometry.
- Publishing a real generated 3DM to GLB, excluding a nested roof layer and individually hidden content, selecting/renaming saved views, preserving an orthographic starting camera, and delivering an image. A fresh recipient context loads without the Rhino runtime. The test reopens the saved owner project and verifies a revoked link becomes unavailable.
- PostgreSQL integration checks cover owner isolation, mutation-origin checks, invalid files, aborted/oversized stream cleanup, missing/foreign assets, immutable publication, share membership, expiry, revocation, and application restart persistence.

Unit tests verify saved camera direction despite off-axis/unset Rhino target points, asymmetric frustum projection, orthographic framing, fit-to-bounds on narrow/wide screens, and cyclic layer handling.

Browser tests run in headless Chromium/Edge with software WebGL. A mobile-sized browser viewport does not establish physical phone performance. Desktop, imported-model, and mobile screenshots are generated in the ignored `artifacts/` directory.

## Implementation details that affect fidelity

- The Three.js loader does not return the full named-view camera data. A separate short-lived worker reads it through `ViewInfo.getViewport()` and `ViewportInfo.getFrustum()` before geometry decoding.
- Metadata and geometry decode run sequentially, transferring the file buffer between workers. This avoids parsing the source simultaneously in two WASM instances.
- Geometry and cameras retain Rhino's original coordinates and Z-up orientation. Model units are displayed; there is no unit conversion or origin rebasing in this prototype.
- Saved frustum offsets are preserved. Changing the viewport aspect ratio preserves vertical framing and the optical-center offset; a differently shaped browser viewport can show a different horizontal crop from Rhino.
- Camera navigation uses OrbitControls. Rhino target points can be off-axis or unset, so the orbit target is projected along the saved camera direction.
- Free-view clipping planes adapt to the model's depth as the camera moves. This preserves depth precision while orbiting outside the model and allows close inspection inside it. Explicit Rhino frustums retain their original clipping planes.
- Published starting views captured from free navigation keep their optical framing while adapting clipping planes during navigation. Imported named-view frustums retain their explicit planes.
- The example's floor, roof, wall, glazing, and pool-border pieces meet at their edges without overlapping coplanar top faces. Geometry-overlap and exterior-orbit depth-precision checks guard against the floor flicker found during rotation.
- Models containing lines apply a small slope-aware polygon depth offset to filled materials. This resolves competition between coplanar drawing lines and floor triangles without moving vertices or disabling line depth tests. Wireframe materials are excluded, and original offset settings are restored on mode changes and cleanup. Native one-pixel curves can still soften at subpixel scales after antialiasing.
- Layer state is resolved through parents. Individually hidden Rhino objects stay hidden when their layer is shown.
- Imported meshes cast shadows on the viewer ground, but self-shadow reception is disabled to avoid artifacts across differing Rhino units/tolerances.
- Colors is the default for imported models. The adapter uses Rhino's resolved `attributes.drawColor`, which the pinned loader reads but does not apply to solid meshes, with layer-index fallback when that metadata is absent. RGB bytes are interpreted as sRGB. Render materials remain intact for Materials mode; display-color materials and their caches are released when a model is replaced or the viewer closes.
- Colors uses opaque, untextured surfaces for Rhino display colors, independent of render-material transparency and mesh vertex colors. Pure-black shaded faces use a light neutral color while wires and layer swatches stay black, following [Rhino's shaded convention](https://discourse.mcneel.com/t/lines-in-shaded-layout/171451/5). Very dark gray is preserved. Custom Rhino display-mode settings and block-instance color inheritance are not fully reproduced.
- Colors uses neutral diffuse lighting, with no filmic tone mapping, exposure boost, or specular highlights. Lighting preserves the source RGB hue and stays below unit diffuse illumination, while face direction and contact shading define form. Materials and Clay retain the studio lighting and filmic tone mapping. This is a neutral color preview; Rhino's custom viewport lights, gloss, and gamma settings are not imported, so a pixel-for-pixel viewport match is not guaranteed.
- Colors, Materials, and Clay add GTAO contact shading and geometry-derived object boundaries/creases, with key and fill lighting to distinguish wall directions. Screen-width antialiased outlines preserve seams between coplanar objects; a 25-degree crease threshold suppresses render-mesh triangle diagonals. Outline contrast adapts to surface color, depth testing preserves occlusion, and parent objects control layer visibility. Display-only outlines are regenerated by the recipient viewer and excluded from exported geometry. The right toolbar can disable the effect, and Wireframe bypasses it.
- The shading pass excludes lines, points, and meshes with translucent/transmissive materials from its occlusion buffer. Colors and Clay treat their replacement surfaces as opaque. Mixed opaque/transparent material arrays are conservatively excluded as a whole; cutout texture fidelity needs further comparison with real projects.
- Geometry and linework retain the canvas resolution (up to 2 device pixels per CSS pixel), with multisample antialiasing and one final tone/color conversion. Only contact shading uses a bounded resolution (up to 1.5 device pixels per CSS pixel and 1600 pixels on the longest side). Devices without floating-point color render-target support keep geometry outlines with base lighting. Physical-device performance remains unmeasured.
- Rendering images are separate local assets; the real-time material preview does not reproduce all Rhino or third-party rendering effects.

## Known limitations and outstanding validation

- **Full real-project comparison remains pending.** Spot checks on one of the owner's real Rhino models and supplied screenshots informed display-color and line-depth fixes. A systematic geometry/material/camera comparison against Rhino is still needed; synthetic fixture success does not establish full project compatibility.
- Breps/extrusions need saved render meshes. Unsupported objects or missing meshes are surfaced in the report. Save a model with render meshes instead of using Save Small, or export a meshed selection.
- Block instances use the upstream loader implementation. Nested definitions and reference-layer visibility have limitations; files containing block references receive a warning and need comparison against Rhino.
- Complex materials, transparency, textures, SubD, curves, point clouds, and plugin-specific objects have not yet been validated against representative files.
- Contact shading is a screen-space approximation: off-screen/occluded surfaces cannot contribute. It improves spatial readability without reproducing a finished Rhino render.
- Two-point perspectives receive a review notice. The saved camera/frustum is applied, but interaction uses ordinary orbit navigation.
- Large world coordinates can lose GPU precision. Origin rebasing must be added and tested consistently for geometry/cameras before supporting surveyed/georeferenced projects at scale.
- The overview fits the imported model bounds, including objects that may initially be hidden. Source versus loaded object counts can differ with block definitions; the report flags discrepancies without asserting that the counts prove completeness.
- Files are limited to 250 MB as an initial guard. This is not a guaranteed device capacity; memory and performance budgets require real model measurements.
- Named-view thumbnails are generated for the first 12 views. Additional views remain selectable without a thumbnail.
- Unpublished imports and preparation selections are not persisted. Published packages, cameras, image associations, and initial layer settings are persisted. Recipient navigation and layer toggles are local to that tab.
- GLB export keeps selected original geometry/materials, transforms, layer indexes, object identifiers, and resolved display colors while stripping raw Rhino user metadata. Coordinates/units stay unchanged. Exported bounds are checked after re-import. Complex texture/material extensions and real-world nested instances still need a full Rhino-to-published-package comparison.

## Next validation session

1. Open the owner's representative model and save its import report.
2. Compare meshes, blocks, layers, hidden objects, materials, and textures against Rhino.
3. Compare an exterior perspective, an interior perspective, and a plan view using equivalent viewport aspect ratios.
4. Record source size, object/triangle counts, import time, and interaction responsiveness on a desktop and a physical phone.
5. Use those findings to prioritize importer fixes and define publishing/performance budgets.
