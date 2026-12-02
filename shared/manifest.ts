import { z } from 'zod';

const number = z.number().finite();
const vector = z.tuple([number, number, number]);
export const cameraSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    position: vector,
    direction: vector.refine((v) => v.some((n) => n !== 0)),
    up: vector.refine((v) => v.some((n) => n !== 0)),
    target: vector.optional(),
    projection: z.enum(['perspective', 'orthographic']),
    fov: number.gt(0).lt(180),
    height: number.positive().optional(),
    adaptiveClipping: z.boolean().optional(),
    frustum: z
      .object({
        left: number,
        right: number,
        bottom: number,
        top: number,
        near: number.positive(),
        far: number.positive(),
      })
      .refine((f) => f.right > f.left && f.top > f.bottom && f.far > f.near)
      .optional(),
  })
  .strict();
export const layerSchema = z
  .object({
    id: z.string().min(1).max(100),
    index: z.number().int().nonnegative(),
    name: z.string().min(1).max(200),
    parentId: z.string().max(100).optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    visible: z.boolean(),
    count: z.number().int().nonnegative(),
  })
  .strict();
export const manifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000),
    units: z.string().min(1).max(100),
    upAxis: z.literal('Z'),
    modelAssetId: z.uuid(),
    displayMode: z.enum(['colors', 'material', 'clay', 'wireframe']),
    defaultView: cameraSchema,
    views: z.array(cameraSchema).max(100),
    layers: z.array(layerSchema).max(5000),
    renderings: z
      .array(
        z
          .object({
            id: z.uuid(),
            assetId: z.uuid(),
            name: z.string().min(1).max(200),
            viewId: z.string().max(100).optional(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict()
  .superRefine((m, ctx) => {
    const ids = m.layers.map((l) => l.id),
      indices = m.layers.map((l) => l.index);
    const viewIds = m.views.map((v) => v.id);
    const assetIds = [m.modelAssetId, ...m.renderings.map((r) => r.assetId)];
    if (
      new Set(ids).size !== ids.length ||
      new Set(indices).size !== indices.length ||
      new Set(viewIds).size !== viewIds.length ||
      new Set(assetIds).size !== assetIds.length ||
      new Set(m.renderings.map((r) => r.id)).size !== m.renderings.length
    )
      ctx.addIssue({ code: 'custom', message: 'Duplicate presentation identifiers.' });
    for (const layer of m.layers) {
      const seen = new Set([layer.id]);
      let parent = layer.parentId;
      while (parent) {
        if (seen.has(parent) || !ids.includes(parent)) {
          ctx.addIssue({ code: 'custom', message: 'Invalid layer hierarchy.' });
          break;
        }
        seen.add(parent);
        parent = m.layers.find((l) => l.id === parent)?.parentId;
      }
    }
    if (m.renderings.some((r) => r.viewId && !viewIds.includes(r.viewId)))
      ctx.addIssue({ code: 'custom', message: 'A rendering references a missing view.' });
  });
export type ProposalManifest = z.infer<typeof manifestSchema>;
export type ProposalRendering = { id: string; name: string; url: string; viewId?: string };
export const assetIds = (manifest: ProposalManifest) => [
  manifest.modelAssetId,
  ...manifest.renderings.map((r) => r.assetId),
];
