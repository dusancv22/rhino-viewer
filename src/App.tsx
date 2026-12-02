import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Expand,
  Eye,
  EyeOff,
  FileBox,
  FolderOpen,
  Grid2X2,
  ImagePlus,
  Images,
  Info,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Minus,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Plus,
  RotateCcw,
  Search,
  X,
  TriangleAlert,
  View,
} from 'lucide-react';
import { Viewer, type ViewerHandle } from './Viewer';
import { DepthToggle } from './DepthToggle';
import { PublishButton } from './publishing/Publishing';
import type { ProposalRendering } from '../shared/manifest';
import { createDemo } from './viewer/demo';
import { importModel } from './viewer/importModel';
import { disposeObject, layerVisibility } from './viewer/model';
import type { DisplayMode, ImportProgress, SavedView, ViewerModel } from './viewer/types';

type Rendering = { id: string; name: string; url: string; viewId?: string };
const compactNumber = (value: number) =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const fileSize = (value: number) =>
  value < 1024 * 1024
    ? `${Math.max(1, Math.round(value / 1024))} KB`
    : `${(value / 1024 / 1024).toFixed(1)} MB`;

export default function App({
  initial,
  readOnly = false,
  preview = false,
}: {
  initial?: {
    model: ViewerModel;
    renderings: ProposalRendering[];
    description: string;
    number?: number;
  };
  readOnly?: boolean;
  preview?: boolean;
} = {}) {
  const [model, setModel] = useState(() => initial?.model ?? createDemo());
  const [layers, setLayers] = useState(model.layers);
  const [views, setViews] = useState<SavedView[]>(model.views);
  const [activeView, setActiveView] = useState<string | null>(null);
  const [tab, setTab] = useState<'views' | 'layers'>('views');
  const [mode, setMode] = useState<DisplayMode>(model.defaultMode ?? 'material');
  const [grid, setGrid] = useState(false);
  const [sidebar, setSidebar] = useState(() => window.innerWidth > 760);
  const [query, setQuery] = useState('');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [graphicsError, setGraphicsError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [modal, setModal] = useState<'help' | 'report' | null>(null);
  const [renderings, setRenderings] = useState<Rendering[]>(initial?.renderings ?? []);
  const [selectedRendering, setSelectedRendering] = useState<Rendering | null>(null);
  const viewer = useRef<ViewerHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const dragDepth = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const imageDialog = useRef<HTMLDialogElement>(null);
  const objectUrls = useRef(new Set<string>());
  const workspace = useRef<HTMLDivElement>(null);

  useEffect(() => () => disposeObject(model.root), [model]);
  useEffect(
    () => () => {
      abort.current?.abort();
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
    },
    [],
  );
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    if (selectedRendering) imageDialog.current?.showModal();
    else imageDialog.current?.close();
  }, [selectedRendering]);

  const onNavigate = useCallback(() => setActiveView(null), []);
  const selectView = (view: SavedView) => {
    viewer.current?.setView(view);
    setActiveView(view.id);
  };
  const reset = () => {
    viewer.current?.reset();
    setActiveView(null);
  };
  const clearRenderings = () => {
    for (const url of objectUrls.current) URL.revokeObjectURL(url);
    objectUrls.current.clear();
    setRenderings([]);
    setSelectedRendering(null);
  };

  async function openFile(file: File) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    try {
      const imported = await importModel(file, controller.signal, setProgress);
      if (controller.signal.aborted) {
        disposeObject(imported.root);
        return;
      }
      clearRenderings();
      setModel(imported);
      setLayers(imported.layers);
      setViews(imported.views);
      setActiveView(null);
      setMode(imported.defaultMode ?? 'colors');
      setGrid(false);
      setQuery('');
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError'))
        setError(cause instanceof Error ? cause.message : 'The model could not be opened.');
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setProgress(null);
      }
    }
  }

  function loadExample() {
    abort.current?.abort();
    clearRenderings();
    const example = createDemo();
    setModel(example);
    setLayers(example.layers);
    setViews(example.views);
    setActiveView(null);
    setError(null);
    setMode('material');
    setGrid(false);
    setQuery('');
  }

  function addRenderings(files: FileList | null) {
    if (!files) return;
    const added: Rendering[] = [];
    for (const file of files) {
      if (
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size > 25 * 1024 * 1024
      ) {
        setError('Renderings must be JPG, PNG, or WebP images under 25 MB.');
        continue;
      }
      const url = URL.createObjectURL(file);
      objectUrls.current.add(url);
      added.push({
        id: crypto.randomUUID(),
        name: file.name.replace(/\.[^.]+$/, ''),
        url,
        viewId: activeView ?? undefined,
      });
    }
    setRenderings((current) => [...current, ...added]);
  }

  function downloadReport() {
    const report = {
      file: model.fileName ?? 'Built-in example',
      units: model.units,
      objects: model.objectCount,
      triangles: model.triangleCount,
      importMs: model.importMs,
      layers: model.layers,
      views: model.views.map(({ thumbnail: _thumbnail, ...view }) => view),
      warnings: model.warnings,
      testedWith: { three: '0.185.1', rhino3dm: '8.32.2' },
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${model.name}-import-report.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const effectiveVisibility = layerVisibility(layers);
  const currentView = views.find((view) => view.id === activeView);
  const visibleLayers = layers.filter((layer) => effectiveVisibility.get(layer.index)).length;
  const presentation = initial?.model === model ? initial : undefined;

  return (
    <div
      className="app"
      onDragEnter={(event) => {
        if (readOnly) return;
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          dragDepth.current++;
          setDragging(true);
        }
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault();
        if (--dragDepth.current <= 0) {
          dragDepth.current = 0;
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (readOnly) return;
        dragDepth.current = 0;
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) void openFile(file);
      }}
    >
      <input
        ref={fileInput}
        type="file"
        accept=".3dm,.3ds"
        className="file-input"
        aria-label="Choose model (.3dm or .3ds)"
        disabled={readOnly}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void openFile(file);
          event.target.value = '';
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="file-input"
        aria-label="Choose renderings"
        disabled={readOnly}
        onChange={(event) => {
          addRenderings(event.target.files);
          event.target.value = '';
        }}
      />

      <header className="topbar">
        <a className="brand" href="/" aria-label="Rhino Viewer home">
          <span className="brand-icon">
            <Box size={23} strokeWidth={1.5} />
          </span>
          <span>
            rhino<span className="brand-light">viewer</span>
            <span className="brand-dot">.</span>
          </span>
        </a>
        <span className="header-divider" />
        <span className="workspace-label">{readOnly ? 'Design proposal' : 'Model workspace'}</span>
        <div className="topbar-actions">
          <span className="local-badge">
            <span />
            {preview
              ? 'Proposal preview'
              : presentation
                ? `Revision ${presentation.number ?? 1}`
                : 'Local preview'}
          </span>
          <button
            className="icon-button help-button"
            onClick={() => setModal('help')}
            aria-label="How to use the viewer"
          >
            <CircleHelp size={19} />
          </button>
          {!readOnly && (
            <button
              className="button secondary"
              onClick={() => fileInput.current?.click()}
              aria-label="Open model"
            >
              <FolderOpen size={17} />
              <span>Open model</span>
            </button>
          )}
          {!readOnly && (
            <PublishButton
              disabled={!!progress || !!graphicsError}
              getSnapshot={() => {
                const camera = viewer.current?.captureView();
                return camera
                  ? {
                      model,
                      layers,
                      views,
                      mode,
                      renderings,
                      camera,
                      sourceMaterials: viewer.current?.getSourceMaterials() ?? new Map(),
                    }
                  : undefined;
              }}
            />
          )}
        </div>
      </header>

      <main className={`workspace ${sidebar ? '' : 'sidebar-hidden'}`} ref={workspace}>
        <aside className="sidebar" aria-label="Model details">
          <div className="project-intro">
            <div className="eyebrow">
              <span className="eyebrow-line" />
              {readOnly ? 'YOUR PROPOSAL' : model.isExample ? 'A PLACE TO EXPLORE' : 'YOUR MODEL'}
            </div>
            <h1 title={model.name}>{model.name}</h1>
            <p>
              {presentation?.description ||
                (model.isExample
                  ? 'A quiet home. A new perspective.'
                  : 'Every detail, from every angle.')}
            </p>
            <div className="project-meta">
              <span className="tag">
                {presentation
                  ? 'PROPOSAL'
                  : model.isExample
                    ? 'EXAMPLE MODEL'
                    : model.fileName?.toLowerCase().endsWith('.3ds')
                      ? '.3DS MODEL'
                      : '.3DM MODEL'}
              </span>
              <span>{model.isExample ? 'Interactive study' : fileSize(model.byteSize ?? 0)}</span>
            </div>
          </div>
          <div className="panel-tabs" role="tablist" aria-label="Model panels">
            <button
              role="tab"
              aria-selected={tab === 'views'}
              aria-controls="views-panel"
              id="views-tab"
              onClick={() => setTab('views')}
            >
              <View size={16} />
              Saved views <span>{views.length}</span>
            </button>
            <button
              role="tab"
              aria-selected={tab === 'layers'}
              aria-controls="layers-panel"
              id="layers-tab"
              onClick={() => setTab('layers')}
            >
              <Layers3 size={16} />
              Layers <span>{layers.length}</span>
            </button>
          </div>
          <div className="panel-content">
            {tab === 'views' ? (
              <section id="views-panel" role="tabpanel" aria-labelledby="views-tab">
                <div className="section-caption">
                  <span>FIND YOUR PERSPECTIVE</span>
                  <span>{String(views.length).padStart(2, '0')}</span>
                </div>
                <div className="view-list">
                  {views.map((view, index) => (
                    <button
                      className={`view-card ${activeView === view.id ? 'selected' : ''}`}
                      key={view.id}
                      onClick={() => selectView(view)}
                      aria-pressed={activeView === view.id}
                    >
                      <div className="view-preview">
                        {view.thumbnail ? <img src={view.thumbnail} alt="" /> : <View size={28} />}
                        <span className="view-index">{String(index + 1).padStart(2, '0')}</span>
                        <span className="view-enter">
                          {activeView === view.id ? (
                            <Check size={14} />
                          ) : (
                            <ArrowUpRight size={14} />
                          )}
                        </span>
                      </div>
                      <div className="view-caption">
                        <span>{view.name}</span>
                        <small>
                          {view.projection === 'orthographic' ? 'ORTHOGRAPHIC' : 'PERSPECTIVE'}
                        </small>
                      </div>
                    </button>
                  ))}
                  {!views.length && (
                    <div className="empty-panel">
                      <View size={25} />
                      <h3>No saved views yet</h3>
                      <p>
                        {model.fileName?.toLowerCase().endsWith('.3ds')
                          ? '3DS cameras are not imported. Orbit the model or use Reset view to fit it on screen.'
                          : 'Save named views in Rhino, then reopen the model to explore them here.'}
                      </p>
                    </div>
                  )}
                </div>
                <p className="panel-note">
                  A point of view can change everything.
                  <br />
                  Choose one, then make it your own.
                </p>
              </section>
            ) : (
              <section id="layers-panel" role="tabpanel" aria-labelledby="layers-tab">
                <label className="search-field">
                  <Search size={15} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Find a layer"
                    aria-label="Find a layer"
                  />
                </label>
                <div className="section-caption">
                  <span>MODEL VISIBILITY</span>
                  <button
                    className="text-button"
                    onClick={() =>
                      setLayers((current) => current.map((layer) => ({ ...layer, visible: true })))
                    }
                  >
                    Show all
                  </button>
                </div>
                <div className="layer-list">
                  {layers
                    .filter((layer) => layer.name.toLowerCase().includes(query.toLowerCase()))
                    .map((layer) => {
                      const parent = layers.find((candidate) => candidate.id === layer.parentId);
                      const visible = effectiveVisibility.get(layer.index);
                      return (
                        <button
                          key={layer.id}
                          className={`layer-row ${visible ? '' : 'layer-hidden'}`}
                          onClick={() =>
                            setLayers((current) =>
                              current.map((candidate) =>
                                candidate.id === layer.id
                                  ? { ...candidate, visible: !candidate.visible }
                                  : candidate,
                              ),
                            )
                          }
                          aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                          aria-pressed={layer.visible}
                          title={
                            parent
                              ? `Inside ${parent.name}${!visible && layer.visible ? ' — parent layer is hidden' : ''}`
                              : undefined
                          }
                        >
                          {parent && <ChevronRight size={12} />}
                          <span className="layer-swatch" style={{ background: layer.color }} />
                          <span className="layer-name">
                            {layer.name}
                            <small>
                              {layer.count} objects{parent ? ` · ${parent.name}` : ''}
                            </small>
                          </span>
                          {visible ? <Eye size={16} /> : <EyeOff size={16} />}
                        </button>
                      );
                    })}
                </div>
                {!layers.length && (
                  <div className="empty-panel">
                    <Layers3 size={25} />
                    <p>This model has no layer information.</p>
                  </div>
                )}
                <p className="panel-note">
                  Peel back a layer.
                  <br />
                  See how the spaces come together.
                </p>
              </section>
            )}
          </div>
          <div className="sidebar-bottom">
            <span className="privacy-icon">
              <LockKeyhole size={16} />
            </span>
            <div>
              <strong>{readOnly ? 'A space to explore' : 'You choose what to share'}</strong>
              <p>
                {readOnly
                  ? 'Use the views and layers to find your way.'
                  : 'Local files stay here until you publish.'}
              </p>
            </div>
            <button
              className="icon-button"
              aria-label="About local preview"
              onClick={() => setModal('help')}
            >
              <Info size={15} />
            </button>
          </div>
        </aside>

        <section className="viewer-column" aria-label="3D workspace">
          <div className="viewer-topline">
            <div className="breadcrumb">
              <button
                className="icon-button"
                onClick={() => setSidebar(!sidebar)}
                aria-label={sidebar ? 'Hide model panel' : 'Show model panel'}
              >
                {sidebar ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
              </button>
              <span>Workspace</span>
              <ChevronRight size={12} />
              <strong>{model.name}</strong>
            </div>
            <button
              className={`report-button ${model.warnings.length ? 'has-warnings' : ''}`}
              onClick={() => setModal('report')}
            >
              {model.warnings.length ? (
                <TriangleAlert size={14} />
              ) : (
                <span className="status-dot" />
              )}
              <span>
                {model.warnings.length
                  ? `${model.warnings.length} import notices`
                  : 'Ready to explore'}
              </span>
            </button>
          </div>
          <div className="viewport">
            <Viewer
              ref={viewer}
              model={model}
              layers={layers}
              mode={mode}
              grid={grid}
              onViews={setViews}
              onNavigate={onNavigate}
              onError={setGraphicsError}
            />
            <div className="viewport-heading">
              <span className="overline">{currentView ? 'SAVED VIEW' : 'FREE EXPLORATION'}</span>
              <h2>{currentView?.name ?? 'Room to discover.'}</h2>
              <p>
                {currentView
                  ? 'A little closer to the idea.'
                  : 'Drag to look around. Take your time.'}
              </p>
            </div>
            <div className="orientation" aria-hidden="true">
              <span className="north-mark">N</span>
              <svg viewBox="0 0 48 48">
                <circle cx="24" cy="24" r="19" />
                <path d="m24 11 6 20-6-4-6 4Z" />
              </svg>
            </div>
            <div className="right-tools">
              <button
                className="icon-button"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => viewer.current?.zoom(1.25)}
              >
                <Plus size={19} />
              </button>
              <button
                className="icon-button"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => viewer.current?.zoom(0.8)}
              >
                <Minus size={19} />
              </button>
              <span />
              <button
                className="icon-button"
                aria-label="Fit model to screen"
                title="Fit model to screen"
                onClick={() => {
                  viewer.current?.fit();
                  setActiveView(null);
                }}
              >
                <Maximize2 size={17} />
              </button>
              <button
                className="icon-button"
                aria-label="Toggle ground grid"
                aria-pressed={grid}
                title="Ground grid"
                onClick={() => setGrid(!grid)}
              >
                <Grid2X2 size={17} />
              </button>
              <DepthToggle
                onChange={(enabled) => viewer.current?.setDepthShading(enabled)}
                disabled={mode === 'wireframe'}
              />
            </div>
            <div className="viewport-bottom">
              <div className="display-modes" role="group" aria-label="Display mode">
                {(['colors', 'material', 'clay', 'wireframe'] as const).map((value) => (
                  <button
                    key={value}
                    aria-pressed={mode === value}
                    onClick={() => setMode(value)}
                    title={
                      value === 'colors'
                        ? 'Layer and object display colors'
                        : value === 'material'
                          ? 'Render materials and textures'
                          : value === 'clay'
                            ? 'Uniform neutral surfaces'
                            : 'Mesh wireframe'
                    }
                  >
                    {value === 'colors' ? (
                      <Palette size={14} />
                    ) : value === 'material' ? (
                      <Box size={14} />
                    ) : value === 'clay' ? (
                      <View size={14} />
                    ) : (
                      <Grid2X2 size={14} />
                    )}
                    <span>
                      {value === 'colors'
                        ? 'Colors'
                        : value === 'material'
                          ? 'Materials'
                          : value === 'clay'
                            ? 'Clay'
                            : 'Wireframe'}
                    </span>
                  </button>
                ))}
              </div>
              <button className="reset-button" onClick={reset}>
                <RotateCcw size={14} />
                Reset view
              </button>
            </div>
            {graphicsError && (
              <div className="graphics-error" role="alert">
                <TriangleAlert />
                <h3>Unable to display 3D</h3>
                <p>{graphicsError}</p>
              </div>
            )}
            {error && (
              <div className="error-toast" role="alert">
                <TriangleAlert size={19} />
                <span>{error}</span>
                <button
                  className="icon-button"
                  aria-label="Dismiss error"
                  onClick={() => setError(null)}
                >
                  <X size={16} />
                </button>
              </div>
            )}
          </div>

          <div className={`rendering-strip ${renderings.length ? 'with-images' : ''}`}>
            <div className="rendering-intro">
              <span className="rendering-icon">
                <Images size={21} strokeWidth={1.5} />
              </span>
              <div>
                <h3>
                  The finished picture{' '}
                  <span>
                    {renderings.length ? String(renderings.length).padStart(2, '0') : 'RENDERINGS'}
                  </span>
                </h3>
                <p>
                  {renderings.length
                    ? 'Your images, alongside the model.'
                    : 'Bring your vision into focus. Add your interior and exterior renders.'}
                </p>
              </div>
            </div>
            {renderings.length > 0 && (
              <div className="rendering-thumbnails">
                {renderings.map((rendering) => (
                  <button
                    key={rendering.id}
                    onClick={() => setSelectedRendering(rendering)}
                    aria-label={`Open rendering ${rendering.name}`}
                  >
                    <img src={rendering.url} alt={rendering.name} />
                    <span>
                      <Expand size={12} />
                    </span>
                  </button>
                ))}
              </div>
            )}
            {!readOnly && (
              <button className="button secondary" onClick={() => imageInput.current?.click()}>
                <ImagePlus size={16} />
                <span>Add renderings</span>
                <ArrowRight size={14} />
              </button>
            )}
          </div>
          <footer className="workspace-footer">
            <div>
              <span className="footer-dot" />
              {compactNumber(model.objectCount)} objects<span className="footer-separator">/</span>
              {compactNumber(model.triangleCount)} triangles
              <span className="footer-separator">/</span>
              {visibleLayers} of {layers.length} layers
            </div>
            <span className="units-label">
              {model.units}
              <span className="footer-separator">·</span>Z up
            </span>
            <button onClick={() => setModal('help')}>
              <MousePointer2 size={12} />
              Navigation guide
            </button>
          </footer>
        </section>
      </main>

      {dragging && (
        <div className="drop-overlay">
          <div>
            <FileBox size={45} strokeWidth={1} />
            <h2>A new perspective awaits.</h2>
            <p>Drop a Rhino .3dm or 3D Studio .3ds file to open it.</p>
            <span>Opened locally · Up to 250 MB</span>
          </div>
        </div>
      )}
      {progress && (
        <div className="loading-overlay" role="status" aria-live="polite">
          <div className="loading-card">
            <LoaderCircle className="spin" size={30} />
            <h2>{progress.stage}</h2>
            <p>Larger models can take a moment.</p>
            {progress.percent !== undefined ? (
              <progress max={100} value={progress.percent} />
            ) : (
              <div className="indeterminate-progress" />
            )}
            <button className="button secondary" onClick={() => abort.current?.abort()}>
              Cancel import
            </button>
          </div>
        </div>
      )}

      <dialog
        ref={dialog}
        className="info-dialog"
        onCancel={() => setModal(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setModal(null);
        }}
        aria-labelledby="dialog-title"
      >
        <div className="dialog-heading">
          <span className="eyebrow">RHINO VIEWER</span>
          <button className="icon-button" aria-label="Close dialog" onClick={() => setModal(null)}>
            <X size={20} />
          </button>
        </div>
        {modal === 'help' ? (
          <>
            <h2 id="dialog-title">Make yourself at home.</h2>
            <p className="dialog-lead">A few simple controls to find your way around.</p>
            <div className="guide-row">
              <strong>Look around</strong>
              <span>Drag with the right mouse button. On touch, drag with one finger.</span>
            </div>
            <div className="guide-row">
              <strong>Move across</strong>
              <span>
                Middle-drag, or use two fingers. Arrow keys pan when the model is focused.
              </span>
            </div>
            <div className="guide-row">
              <strong>Get closer</strong>
              <span>Scroll or pinch. The + and − buttons work too.</span>
            </div>
            <div className="guide-row">
              <strong>See the colors</strong>
              <span>
                Colors uses layer and object display colors. For 3DS, each object uses its first
                material color. Materials shows render materials and textures. Clay uses one neutral
                color.
              </span>
            </div>
            <div className="guide-row">
              <strong>Find your way back</strong>
              <span>Choose a saved view, or use Reset view to fit the whole model.</span>
            </div>
            <div className="local-notice">
              <LockKeyhole size={18} />
              <p>
                {readOnly
                  ? 'This proposal contains the model parts, views, and renderings selected by its author.'
                  : 'Local imports stay in this browser until you publish. Published proposals are saved on your server and can be reopened from Projects. Each share link opens one revision.'}
              </p>
            </div>
            {!readOnly && (
              <button
                className="button secondary"
                onClick={() => {
                  loadExample();
                  setModal(null);
                }}
              >
                Open the example model <ArrowUpRight size={16} />
              </button>
            )}
          </>
        ) : (
          <>
            <h2 id="dialog-title">Model import report</h2>
            <p className="dialog-lead">{model.fileName ?? 'Courtyard House · built-in example'}</p>
            <div className="report-stats">
              <div>
                <strong>{model.objectCount}</strong>
                <span>Displayed objects</span>
              </div>
              <div>
                <strong>{views.length}</strong>
                <span>Saved views</span>
              </div>
              <div>
                <strong>{model.importMs ? `${(model.importMs / 1000).toFixed(1)}s` : '—'}</strong>
                <span>Import time</span>
              </div>
            </div>
            {model.warnings.length ? (
              <div className="warning-list">
                {model.warnings.map((warning, index) => (
                  <div key={index}>
                    <TriangleAlert size={17} />
                    <div>
                      <strong>
                        {warning.message}
                        {warning.count && warning.count > 1 ? ` (${warning.count})` : ''}
                      </strong>
                      {warning.detail && <p>{warning.detail}</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="report-success">
                <Check size={19} />
                <p>
                  {model.isExample
                    ? 'This example is built into the viewer. Open your own .3dm or .3ds file to check compatibility.'
                    : 'The importer reported no missing content. Compare geometry and saved views with the original model before using this as a client proposal.'}
                </p>
              </div>
            )}
            <button className="button secondary" onClick={downloadReport}>
              <ArrowDownToLine size={16} />
              Download report
            </button>
          </>
        )}
      </dialog>

      <dialog
        ref={imageDialog}
        className="image-dialog"
        onCancel={() => setSelectedRendering(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setSelectedRendering(null);
        }}
        aria-labelledby="rendering-title"
      >
        {selectedRendering && (
          <>
            <div className="image-dialog-bar">
              <button
                className="icon-button"
                aria-label="Close rendering"
                onClick={() => setSelectedRendering(null)}
              >
                <ArrowLeft size={20} />
              </button>
              <h2 id="rendering-title">{selectedRendering.name}</h2>
              {!readOnly && (
                <button
                  className="icon-button"
                  aria-label="Remove rendering"
                  onClick={() => {
                    setRenderings((current) =>
                      current.filter((item) => item.id !== selectedRendering.id),
                    );
                    URL.revokeObjectURL(selectedRendering.url);
                    objectUrls.current.delete(selectedRendering.url);
                    setSelectedRendering(null);
                  }}
                >
                  <X size={19} />
                </button>
              )}
            </div>
            <img
              className="full-rendering"
              src={selectedRendering.url}
              alt={selectedRendering.name}
            />
            <div className="rendering-link">
              {!readOnly && (
                <label>
                  Connect to a saved view{' '}
                  <span>
                    <select
                      value={selectedRendering.viewId ?? ''}
                      onChange={(event) => {
                        const updated = {
                          ...selectedRendering,
                          viewId: event.target.value || undefined,
                        };
                        setSelectedRendering(updated);
                        setRenderings((current) =>
                          current.map((item) => (item.id === updated.id ? updated : item)),
                        );
                      }}
                    >
                      <option value="">Choose a view</option>
                      {views.map((view) => (
                        <option key={view.id} value={view.id}>
                          {view.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} />
                  </span>
                </label>
              )}
              {selectedRendering.viewId && (
                <button
                  className="button primary"
                  onClick={() => {
                    const view = views.find((item) => item.id === selectedRendering.viewId);
                    if (view) selectView(view);
                    setSelectedRendering(null);
                  }}
                >
                  Explore this view <ArrowUpRight size={16} />
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
