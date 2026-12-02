import { useEffect, useState } from 'react';
import { ArrowLeft, Box, ExternalLink, LoaderCircle, Plus, X } from 'lucide-react';
import App from '../App';
import { api, fetchProposal, type Owner, type Project, type ProjectDetail } from './api';
import { LoginForm, ShareLink } from './Publishing';
import { disposeObject } from '../viewer/model';

export function AppRouter() {
  const [location, setLocation] = useState(() => ({
    path: window.location.pathname,
    hash: window.location.hash,
  }));
  useEffect(() => {
    const update = () =>
      setLocation({ path: window.location.pathname, hash: window.location.hash });
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return location.path === '/s' ? (
    <RemoteProposal key={location.hash} token={location.hash.slice(1)} />
  ) : location.path === '/projects' ? (
    <ProjectsPage />
  ) : location.path.startsWith('/revision/') ? (
    <RemoteProposal key={location.path} revisionId={location.path.split('/')[2]} />
  ) : (
    <App />
  );
}

export function RemoteProposal({ revisionId, token }: { revisionId?: string; token?: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchProposal>>>(),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let loaded: Awaited<ReturnType<typeof fetchProposal>> | undefined;
    void fetchProposal(revisionId, token, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          result.dispose();
          disposeObject(result.model.root);
        } else {
          loaded = result;
          setData(result);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : 'The proposal could not be opened.');
      });
    return () => {
      controller.abort();
      loaded?.dispose();
    };
  }, [revisionId, token]);
  if (error)
    return (
      <div className="route-message">
        <Box size={35} />
        <h1>Proposal unavailable</h1>
        <p>{error}</p>
        {revisionId ? (
          <a className="button primary" href="/projects">
            Sign in to your projects
          </a>
        ) : (
          <p>Ask the sender for a new link.</p>
        )}
      </div>
    );
  if (!data)
    return (
      <div className="route-message" role="status">
        <LoaderCircle className="spin" size={32} />
        <h1>Opening your proposal…</h1>
        <p>Preparing the model and its renderings.</p>
      </div>
    );
  return <App initial={data} readOnly={!revisionId} />;
}
export function ProjectsPage() {
  const [owner, setOwner] = useState<Owner | null>(),
    [projects, setProjects] = useState<Project[]>([]),
    [detail, setDetail] = useState<ProjectDetail>();
  const [error, setError] = useState(''),
    [url, setUrl] = useState(''),
    [busy, setBusy] = useState(false),
    [expiry, setExpiry] = useState('30');
  useEffect(() => {
    void api<{ owner: Owner | null }>('/auth/session')
      .then((r) => setOwner(r.owner))
      .catch((e) => {
        setOwner(null);
        setError(e.message);
      });
  }, []);
  useEffect(() => {
    if (owner)
      void api<{ projects: Project[] }>('/projects')
        .then((r) => setProjects(r.projects))
        .catch((e) => setError(e.message));
  }, [owner]);
  async function openProject(id: string) {
    setBusy(true);
    setError('');
    setUrl('');
    try {
      setDetail(await api<ProjectDetail>(`/projects/${id}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function createLink(id: string) {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ url: string }>(`/revisions/${id}/share-links`, {
        method: 'POST',
        body: {
          label: 'Proposal link',
          expiresAt:
            expiry === 'never'
              ? null
              : new Date(Date.now() + Number(expiry) * 86400000).toISOString(),
        },
      });
      setUrl(result.url);
      setDetail(await api<ProjectDetail>(`/projects/${detail!.project.id}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/share-links/${id}`, { method: 'DELETE' });
      setUrl('');
      setDetail(await api<ProjectDetail>(`/projects/${detail!.project.id}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="projects-page">
      <header className="topbar">
        <a className="brand" href="/">
          <span className="brand-icon">
            <Box size={23} />
          </span>
          rhinoviewer.
        </a>
        <div className="topbar-actions">
          <a className="button secondary" href="/">
            <ArrowLeft size={15} />
            Model workspace
          </a>
          {owner && (
            <button
              className="button secondary"
              onClick={async () => {
                try {
                  await api('/auth/logout', { method: 'POST' });
                  setOwner(null);
                  setDetail(undefined);
                  setProjects([]);
                  setUrl('');
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Sign out
            </button>
          )}
        </div>
      </header>
      <main className="project-content">
        {owner === undefined ? (
          <p role="status">Loading workspace…</p>
        ) : !owner ? (
          <LoginForm onSignedIn={setOwner} />
        ) : (
          <>
            <div className="projects-intro">
              <div>
                <span className="eyebrow">YOUR WORKSPACE</span>
                <h1>Ideas, ready to share.</h1>
                <p>Published proposals and the people you invite into them.</p>
              </div>
              <a className="button primary" href="/">
                <Plus size={17} />
                New proposal
              </a>
            </div>
            <div className="project-cards">
              {projects.map((project) => (
                <button
                  className={`project-card ${detail?.project.id === project.id ? 'selected' : ''}`}
                  key={project.id}
                  disabled={busy}
                  onClick={() => void openProject(project.id)}
                >
                  <Box size={27} />
                  <h2>{project.title}</h2>
                  <p>{project.description || 'A new perspective on your design.'}</p>
                  <small>
                    {project.revision_count} published revision
                    {project.revision_count === 1 ? '' : 's'}
                  </small>
                </button>
              ))}
            </div>
            {!projects.length && (
              <div className="empty-projects">
                <Box size={36} />
                <h2>Your first proposal starts with a model.</h2>
                <p>Open a Rhino file in the workspace, then choose Publish proposal.</p>
                <a className="button primary" href="/">
                  Open workspace
                </a>
              </div>
            )}
            {detail && (
              <section className="project-detail">
                <div className="project-detail-heading">
                  <div>
                    <span className="eyebrow">PROJECT</span>
                    <h2>{detail.project.title}</h2>
                  </div>
                  <button
                    className="icon-button"
                    aria-label="Close project details"
                    onClick={() => {
                      setDetail(undefined);
                      setUrl('');
                    }}
                  >
                    <X size={20} />
                  </button>
                </div>
                {url && <ShareLink url={url} />}
                <div className="revision-heading">
                  <h3>Revisions</h3>
                  <label>
                    New link expires
                    <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                      <option value="7">In 7 days</option>
                      <option value="30">In 30 days</option>
                      <option value="never">Never</option>
                    </select>
                  </label>
                </div>
                {detail.revisions.map((revision) => (
                  <div className="revision-row" key={revision.id}>
                    <div>
                      <strong>Revision {revision.number}</strong>
                      <small>
                        {revision.status === 'published'
                          ? new Date(revision.published_at).toLocaleString()
                          : 'Unfinished upload · not shared'}
                      </small>
                    </div>
                    {revision.status === 'published' && (
                      <>
                        <a className="button secondary" href={`/revision/${revision.id}`}>
                          Open revision
                          <ExternalLink size={13} />
                        </a>
                        <button
                          className="button primary"
                          disabled={busy}
                          onClick={() => void createLink(revision.id)}
                        >
                          Create link
                        </button>
                      </>
                    )}
                  </div>
                ))}
                <h3>Shared links</h3>
                {!detail.links.length && <p>No links have been created yet.</p>}
                {detail.links.map((link) => {
                  const inactive =
                    !!link.revoked_at ||
                    (!!link.expires_at && Date.parse(link.expires_at) <= Date.now());
                  return (
                    <div className="revision-row" key={link.id}>
                      <div>
                        <strong>
                          {link.label || 'Proposal link'} · revision {link.number}
                        </strong>
                        <small>
                          {link.revoked_at
                            ? 'Revoked'
                            : inactive
                              ? 'Expired'
                              : link.expires_at
                                ? `Expires ${new Date(link.expires_at).toLocaleDateString()}`
                                : 'No expiry'}
                        </small>
                      </div>
                      <button
                        className="button secondary"
                        disabled={busy || inactive}
                        onClick={() => void revoke(link.id)}
                      >
                        Revoke link
                      </button>
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </main>
    </div>
  );
}
