import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  Share2,
  X,
} from 'lucide-react';
import App from '../App';
import { api, uploadAsset, type Owner, type Project } from './api';
import { prepareProposal, type PreparedProposal, type PublishSnapshot } from './package';
import { layerVisibility } from '../viewer/model';

export function LoginForm({ onSignedIn }: { onSignedIn: (owner: Owner) => void }) {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="owner-login"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
          const result = await api<{ owner: Owner }>('/auth/login', {
            method: 'POST',
            body: { email, password },
          });
          setPassword('');
          onSignedIn(result.owner);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Sign-in failed.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <span className="eyebrow">YOUR PROPOSALS</span>
      <h2>Sign in to your workspace.</h2>
      <p>Save projects and manage the links you share.</p>
      <label>
        Email
        <input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label>
        Password
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
export function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  return (
    <div className="share-result">
      <strong>
        <Check size={17} /> Your proposal link is ready
      </strong>
      <p>Anyone with this link can open this revision. Copy it now; it is only shown once.</p>
      <div className="share-copy">
        <input
          aria-label="Proposal share link"
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
        />
        <button
          className="button primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            } catch {
              setError('Select and copy the link from the field.');
            }
          }}
        >
          <Copy size={15} />
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <a className="button secondary" href={url} target="_blank" rel="noreferrer">
          Open link
          <ExternalLink size={14} />
        </a>
      </div>
      {error && <p role="status">{error}</p>}
      {new URL(url).hostname === '127.0.0.1' && (
        <p>
          This server is running on your computer. A friend can use the link after the app is
          deployed to your domain.
        </p>
      )}
    </div>
  );
}
export function PublishButton({
  getSnapshot,
  disabled,
}: {
  getSnapshot: () => PublishSnapshot | undefined;
  disabled?: boolean;
}) {
  const [snapshot, setSnapshot] = useState<PublishSnapshot>();
  return (
    <>
      <a className="button secondary projects-button" href="/projects" aria-label="Projects">
        <FolderOpen size={16} />
        <span>Projects</span>
      </a>
      <button
        className="button primary"
        aria-label="Publish proposal"
        disabled={disabled}
        onClick={() => setSnapshot(getSnapshot())}
      >
        <Share2 size={16} />
        <span>Publish proposal</span>
      </button>
      {snapshot && <PublishDialog snapshot={snapshot} onClose={() => setSnapshot(undefined)} />}
    </>
  );
}
function PublishDialog({ snapshot, onClose }: { snapshot: PublishSnapshot; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    upload = useRef<AbortController | undefined>(undefined);
  const revision = useRef<{ projectId: string; id: string; published: boolean } | undefined>(
    undefined,
  );
  const [owner, setOwner] = useState<Owner | null>(),
    [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('new'),
    [title, setTitle] = useState(snapshot.model.name),
    [description, setDescription] = useState('');
  const [layers, setLayers] = useState(snapshot.layers.map((l) => ({ ...l }))),
    [views, setViews] = useState(
      snapshot.views.slice(0, 100).map((v) => ({ ...v, included: true })),
    );
  const [images, setImages] = useState(new Set(snapshot.renderings.map((r) => r.id))),
    [defaultView, setDefaultView] = useState('current');
  const [reviewed, setReviewed] = useState(!snapshot.model.warnings.length),
    [expiry, setExpiry] = useState('30');
  const [prepared, setPrepared] = useState<PreparedProposal>(),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [url, setUrl] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    return () => upload.current?.abort();
  }, []);
  useEffect(() => {
    let live = true;
    void api<{ owner: Owner | null }>('/auth/session')
      .then((r) => {
        if (live) setOwner(r.owner);
      })
      .catch(() => {
        if (live) {
          setOwner(null);
          setError('The project server is unavailable. Start the API before publishing.');
        }
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (owner)
      void api<{ projects: Project[] }>('/projects')
        .then((r) => setProjects(r.projects))
        .catch((e) => setError(e.message));
  }, [owner]);
  const visibility = layerVisibility(layers);
  const reorder = (index: number, delta: number) =>
    setViews((current) => {
      const next = [...current];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  async function prepare() {
    setError('');
    setBusy('Preparing proposal…');
    try {
      setPrepared(
        await prepareProposal(
          { ...snapshot, renderings: snapshot.renderings.filter((r) => images.has(r.id)) },
          {
            title,
            description,
            layers,
            views: views.filter((v) => v.included),
            defaultView: views.find((v) => v.id === defaultView && v.included) ?? snapshot.camera,
          },
          setBusy,
        ),
      );
      revision.current = undefined;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not prepare the proposal.');
    } finally {
      setBusy('');
    }
  }
  async function publish() {
    if (!prepared) return;
    setError('');
    setBusy('Saving project…');
    const controller = new AbortController();
    upload.current = controller;
    try {
      if (!revision.current) {
        const project =
          projectId === 'new'
            ? await api<{ id: string }>('/projects', {
                method: 'POST',
                body: { title, description },
                signal: controller.signal,
              })
            : { id: projectId };
        const draft = await api<{ id: string }>(`/projects/${project.id}/revisions`, {
          method: 'POST',
          signal: controller.signal,
        });
        revision.current = { projectId: project.id, id: draft.id, published: false };
      }
      const draft = revision.current;
      if (!draft.published) {
        const state = await api<{ ready: string[]; status: string }>(
          `/revisions/${draft.id}/upload-state`,
          { signal: controller.signal },
        );
        if (state.status !== 'published') {
          for (const [index, asset] of prepared.assets.entries())
            if (!state.ready.includes(asset.id)) {
              setBusy(`Uploading ${index + 1} of ${prepared.assets.length}…`);
              await uploadAsset(
                draft.id,
                asset,
                (percent) =>
                  setBusy(`Uploading ${index + 1} of ${prepared.assets.length} · ${percent}%`),
                controller.signal,
              );
            }
          setBusy('Publishing revision…');
          await api(`/revisions/${draft.id}/publish`, {
            method: 'POST',
            body: prepared.manifest,
            signal: controller.signal,
          });
        }
        draft.published = true;
      }
      setBusy('Creating your link…');
      const link = await api<{ url: string }>(`/revisions/${draft.id}/share-links`, {
        method: 'POST',
        body: {
          label: 'Proposal link',
          expiresAt:
            expiry === 'never'
              ? null
              : new Date(Date.now() + Number(expiry) * 86400000).toISOString(),
        },
        signal: controller.signal,
      });
      setUrl(link.url);
    } catch (cause) {
      setError(
        cause instanceof DOMException && cause.name === 'AbortError'
          ? 'Upload cancelled. You can retry from this preview.'
          : cause instanceof Error
            ? cause.message
            : 'Publication failed. Please retry.',
      );
    } finally {
      setBusy('');
      upload.current = undefined;
    }
  }
  return (
    <dialog
      ref={dialog}
      className={`publishing-dialog ${prepared ? 'has-preview' : ''}`}
      aria-labelledby="publish-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
    >
      <div className="publish-heading">
        <div>
          <span className="eyebrow">SHARE YOUR DESIGN</span>
          <h2 id="publish-title">
            {url ? 'Ready to explore.' : prepared ? 'Review your proposal.' : 'Make it a proposal.'}
          </h2>
        </div>
        <button
          className="icon-button"
          aria-label="Close publishing"
          disabled={!!busy}
          onClick={onClose}
        >
          <X size={21} />
        </button>
      </div>
      {owner === undefined ? (
        <p role="status">Connecting to your workspace…</p>
      ) : !owner ? (
        <LoginForm onSignedIn={setOwner} />
      ) : (
        <>
          {!prepared ? (
            <div className="publish-setup">
              <section>
                <label>
                  Save to project
                  <select
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(e.target.value);
                      const p = projects.find((p) => p.id === e.target.value);
                      if (p) {
                        setTitle(p.title);
                        setDescription(p.description);
                      }
                    }}
                  >
                    <option value="new">New project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Proposal title
                  <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <label>
                  Description
                  <textarea
                    rows={3}
                    value={description}
                    maxLength={5000}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
                <label>
                  Starting view
                  <select
                    aria-label="Starting view"
                    value={defaultView}
                    onChange={(e) => setDefaultView(e.target.value)}
                  >
                    <option value="current">Current camera position</option>
                    {views
                      .filter((v) => v.included)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <p className="field-note">
                  The proposal starts in your current display mode. Recipients can change modes and
                  toggle included layers.
                </p>
                {snapshot.model.warnings.length > 0 && (
                  <div className="publish-notices">
                    <strong>{snapshot.model.warnings.length} import notices</strong>
                    <ul>
                      {snapshot.model.warnings.map((w, i) => (
                        <li key={i}>{w.message}</li>
                      ))}
                    </ul>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={reviewed}
                        onChange={(e) => setReviewed(e.target.checked)}
                      />
                      I've reviewed the import notices and the model
                    </label>
                  </div>
                )}
              </section>
              <section>
                <h3>
                  Included layers <small>{[...visibility.values()].filter(Boolean).length}</small>
                </h3>
                <p className="field-note">Excluded geometry is removed from the shared package.</p>
                <div className="publish-layer-list">
                  {layers.map((layer) => (
                    <label className="check-row" key={layer.id}>
                      <input
                        type="checkbox"
                        checked={layer.visible}
                        onChange={(e) =>
                          setLayers((ls) =>
                            ls.map((l) =>
                              l.id === layer.id ? { ...l, visible: e.target.checked } : l,
                            ),
                          )
                        }
                      />
                      <span className="layer-swatch" style={{ background: layer.color }} />
                      <span>
                        {layer.name}
                        {layer.visible && !visibility.get(layer.index) && (
                          <small> · parent excluded</small>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </section>
              <section>
                <h3>Saved views</h3>
                {!views.length && (
                  <p className="field-note">
                    Your current camera position will be the starting view.
                  </p>
                )}
                <div className="publish-view-list">
                  {views.map((view, index) => (
                    <div className="publish-view-row" key={view.id}>
                      <input
                        type="checkbox"
                        aria-label={`Include view ${view.name}`}
                        checked={view.included}
                        onChange={(e) =>
                          setViews((vs) =>
                            vs.map((v) =>
                              v.id === view.id ? { ...v, included: e.target.checked } : v,
                            ),
                          )
                        }
                      />
                      <input
                        aria-label={`View name ${index + 1}`}
                        value={view.name}
                        maxLength={200}
                        onChange={(e) =>
                          setViews((vs) =>
                            vs.map((v) => (v.id === view.id ? { ...v, name: e.target.value } : v)),
                          )
                        }
                      />
                      <button
                        className="icon-button"
                        aria-label={`Move ${view.name} up`}
                        disabled={!index}
                        onClick={() => reorder(index, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Move ${view.name} down`}
                        disabled={index === views.length - 1}
                        onClick={() => reorder(index, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                <h3>Renderings</h3>
                {snapshot.renderings.length ? (
                  snapshot.renderings.map((r) => (
                    <label className="check-row" key={r.id}>
                      <input
                        type="checkbox"
                        checked={images.has(r.id)}
                        onChange={(e) =>
                          setImages((current) => {
                            const next = new Set(current);
                            if (e.target.checked) next.add(r.id);
                            else next.delete(r.id);
                            return next;
                          })
                        }
                      />
                      {r.name}
                    </label>
                  ))
                ) : (
                  <p className="field-note">Add images in the workspace to include them here.</p>
                )}
              </section>
            </div>
          ) : (
            <>
              <div className="proposal-preview">
                <App
                  readOnly
                  preview
                  initial={{
                    model: prepared.model,
                    renderings: prepared.renderings,
                    description: prepared.manifest.description,
                  }}
                />
              </div>
              {url && <ShareLink url={url} />}
            </>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="publish-footer">
            {busy ? (
              <>
                <span role="status">
                  <LoaderCircle className="spin" size={17} />
                  {busy}
                </span>
                {upload.current && (
                  <button className="button secondary" onClick={() => upload.current?.abort()}>
                    Cancel upload
                  </button>
                )}
              </>
            ) : url ? (
              <>
                <span>Each link stays on its published revision.</span>
                <a className="button secondary" href="/projects">
                  Manage projects
                </a>
                <button className="button primary" onClick={onClose}>
                  Done
                </button>
              </>
            ) : prepared ? (
              <>
                <button
                  className="button secondary"
                  onClick={() => {
                    setPrepared(undefined);
                    revision.current = undefined;
                  }}
                >
                  Back to selection
                </button>
                <label>
                  Link expires
                  <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                    <option value="7">In 7 days</option>
                    <option value="30">In 30 days</option>
                    <option value="never">Never</option>
                  </select>
                </label>
                <button className="button primary" onClick={() => void publish()}>
                  <Share2 size={16} />
                  Publish and create link
                </button>
              </>
            ) : (
              <>
                <span>Nothing is uploaded until you publish.</span>
                <button
                  className="button primary"
                  disabled={!reviewed || !title.trim()}
                  onClick={() => void prepare()}
                >
                  Preview proposal
                </button>
              </>
            )}
          </div>
        </>
      )}
      {error && !owner && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </dialog>
  );
}
