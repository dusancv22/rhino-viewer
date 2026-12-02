import type { Group } from 'three';

export type Vec3 = [number, number, number];
export type Frustum = {
  left: number;
  right: number;
  bottom: number;
  top: number;
  near: number;
  far: number;
};
export type SavedView = {
  id: string;
  name: string;
  position: Vec3;
  direction: Vec3;
  up: Vec3;
  target?: Vec3;
  projection: 'perspective' | 'orthographic';
  frustum?: Frustum;
  adaptiveClipping?: boolean;
  fov: number;
  height?: number;
  thumbnail?: string;
};
export type ModelLayer = {
  id: string;
  index: number;
  name: string;
  parentId?: string;
  color: string;
  visible: boolean;
  count: number;
};
export type ImportWarning = { message: string; detail?: string; count?: number };
export type ViewerModel = {
  root: Group;
  name: string;
  fileName?: string;
  byteSize?: number;
  isExample: boolean;
  units: string;
  layers: ModelLayer[];
  views: SavedView[];
  warnings: ImportWarning[];
  objectCount: number;
  triangleCount: number;
  importMs?: number;
  defaultView?: SavedView;
  defaultMode?: DisplayMode;
};
export type DisplayMode = 'colors' | 'material' | 'clay' | 'wireframe';
export type ImportProgress = { stage: string; percent?: number };
