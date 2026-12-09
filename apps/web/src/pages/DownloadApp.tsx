import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Laptop,
  Monitor,
  ShieldCheck,
  Smartphone,
  TerminalSquare,
} from 'lucide-react';
import { useToast } from '../store';
import { PageHead } from '../components/ui';
import { APP_DOWNLOADS, RELEASES_PAGE } from '../lib/downloads';
import { setRunMode } from '../lib/runMode';

type DownloadTarget = { label: string; url: string };

export function DownloadApp() {
  const { push } = useToast();
  const [started, setStarted] = useState<string | null>(null);

  useEffect(() => {
    setRunMode('app');
  }, []);

  const start = (target: DownloadTarget) => {
    setStarted(target.label);
    push('info', 'Download started', `${target.label} is downloading from the latest release.`);
    window.location.assign(target.url);
  };

  return (
    <div className="download-page">
      <PageHead
        eyebrow="Get HacingHub · App"
        title="Choose your platform."
        description="Portable desktop builds include a local HacingHub server. Android is a debug-signed APK for sideloading. The browser build stays available with nothing to install."
        actions={
          <>
            <Link className="btn" to="/download/cli">
              <TerminalSquare size={14} /> CLI instead
            </Link>
            <Link className="btn" to="/">
              <ArrowLeft size={14} /> Back to Home
            </Link>
          </>
        }
      />

      <div className="download-switch" aria-label="Distribution">
        <Link className="download-switch-item active" to="/download/app">
          App
        </Link>
        <Link className="download-switch-item" to="/download/cli">
          CLI
        </Link>
        <Link className="download-switch-item" to="/">
          Web (Cloud)
        </Link>
      </div>

      <div className="download-platform-grid">
        <article className="download-platform">
          <span className="download-platform-icon">
            <Monitor size={20} />
          </span>
          <div className="download-platform-copy">
            <span className="section-kicker">Windows</span>
            <h2>HacingHub for Windows</h2>
            <p>{APP_DOWNLOADS.windows.detail}</p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => start(APP_DOWNLOADS.windows)}
          >
            <Download size={14} /> Download for Windows
          </button>
        </article>

        <article className="download-platform">
          <span className="download-platform-icon">
            <TerminalSquare size={20} />
          </span>
          <div className="download-platform-copy">
            <span className="section-kicker">Linux</span>
            <h2>HacingHub for Linux</h2>
            <p>{APP_DOWNLOADS.linux.detail}</p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => start(APP_DOWNLOADS.linux)}
          >
            <Download size={14} /> Download for Linux
          </button>
        </article>

        <article className="download-platform">
          <span className="download-platform-icon">
            <Laptop size={20} />
          </span>
          <div className="download-platform-copy">
            <span className="section-kicker">macOS</span>
            <h2>HacingHub for macOS</h2>
            <p>Apple silicon and Intel portable zips. Unsigned and not notarized.</p>
          </div>
          <div className="download-platform-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => start(APP_DOWNLOADS.macArm)}
            >
              <Download size={14} /> Apple silicon
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => start(APP_DOWNLOADS.macIntel)}
            >
              <Download size={14} /> Intel
            </button>
          </div>
        </article>

        <article className="download-platform">
          <span className="download-platform-icon">
            <Smartphone size={20} />
          </span>
          <div className="download-platform-copy">
            <span className="section-kicker">Android</span>
            <h2>HacingHub for Android</h2>
            <p>{APP_DOWNLOADS.android.detail}</p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => start(APP_DOWNLOADS.android)}
          >
            <Download size={14} /> Download APK
          </button>
        </article>
      </div>

      <section className="download-note">
        <ShieldCheck size={17} />
        <div>
          <strong>Verify before you run.</strong>
          <p>
            Every release publishes a <code>SHA256SUMS</code> file. Desktop builds are unsigned
            development packages; Android is debug-signed. Real model traffic still needs a
            reachable HacingHub server and provider credentials.
          </p>
          <a className="text-link" href={RELEASES_PAGE} target="_blank" rel="noreferrer noopener">
            Open all releases <ExternalLink size={12} />
          </a>
        </div>
      </section>

      {started && (
        <p className="download-status" role="status">
          Download started for {started}. If your browser blocked it, open the releases page and
          pick the asset manually.
        </p>
      )}
    </div>
  );
}
