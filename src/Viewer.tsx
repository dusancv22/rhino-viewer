import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { SceneController } from './viewer/SceneController';
import type { Material, Object3D } from 'three';
import type { DisplayMode, ModelLayer, SavedView, ViewerModel } from './viewer/types';

export type ViewerHandle = {
  reset: () => void;
  fit: () => void;
  captureView: () => SavedView | undefined;
  getSourceMaterials: () => Map<Object3D, Material | Material[]>;
  zoom: (factor: number) => void;
  setView: (view: SavedView) => void;
  setDepthShading: (enabled: boolean) => void;
};

type Props = {
  model: ViewerModel;
  layers: ModelLayer[];
  mode: DisplayMode;
  grid: boolean;
  onViews: (views: SavedView[]) => void;
  onNavigate: () => void;
  onError: (message: string) => void;
};

export const Viewer = forwardRef<ViewerHandle, Props>(function Viewer(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const controller = useRef<SceneController | null>(null);
  const depthEnabled = useRef(true);
  const callbacks = useRef(props);
  useEffect(() => {
    callbacks.current = props;
  });
  useImperativeHandle(
    ref,
    () => ({
      reset: () => controller.current?.reset(),
      fit: () => controller.current?.fit(),
      captureView: () => controller.current?.captureView(),
      getSourceMaterials: () => controller.current?.getSourceMaterials() ?? new Map(),
      zoom: (factor) => controller.current?.zoom(factor),
      setView: (view) => controller.current?.setView(view),
      setDepthShading: (enabled) => {
        depthEnabled.current = enabled;
        controller.current?.setDepthShading(enabled);
      },
    }),
    [],
  );
  useLayoutEffect(() => {
    try {
      controller.current = new SceneController(
        container.current!,
        () => callbacks.current.onNavigate(),
        (message) => callbacks.current.onError(message),
        (views) => callbacks.current.onViews(views),
      );
      controller.current.setDepthShading(depthEnabled.current);
    } catch {
      callbacks.current.onError(
        '3D graphics could not start. Try a browser with WebGL 2 and hardware acceleration enabled.',
      );
    }
    return () => {
      controller.current?.dispose();
      controller.current = null;
    };
  }, [SceneController]);
  useEffect(() => {
    if (controller.current) props.onViews(controller.current.setModel(props.model, props.mode));
  }, [props.model, props.onViews, SceneController]);
  useEffect(() => {
    controller.current?.setLayers(props.layers);
  }, [props.layers, SceneController]);
  useEffect(() => {
    controller.current?.setMode(props.mode);
  }, [props.mode, props.model, SceneController]);
  useEffect(() => {
    controller.current?.setGrid(props.grid);
  }, [props.grid, props.model, SceneController]);
  return <div className="canvas-host" ref={container} data-testid="model-canvas" />;
});
