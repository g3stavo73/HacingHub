import { Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink, FileCode2, Download, TerminalSquare } from 'lucide-react';
import { CopyButton, PageHead } from '../components/ui';
import { CLI_DOCS, CLI_SOURCE_ZIP, RELEASES_PAGE } from '../lib/downloads';

const INSTALL_COMMANDS = [
  'git clone https://github.com/g3stavo73/HacingHub.git',
  'cd HacingHub',
  'npm install',
  'npm run build -w @hacinghub/shared',
  'npm run build -w @hacinghub/cli',
  'npm run cli:link',
];

const RUN_COMMANDS = [
  'hacinghub --help',
  'hacinghub providers list',
  'hacinghub models list',
  'hacinghub chat list',
];

function CodeRow({ command }: { command: string }) {
  return (
    <div className="code-row">
      <code>{command}</code>
      <CopyButton text={command} />
    </div>
  );
}

export function DownloadCli() {
  return (
    <div className="download-page">
      <PageHead
        eyebrow="Get HacingHub · CLI"
        title="Run HacingHub from the terminal."
        description="The CLI is a client for a HacingHub server. It is installed from source today; there is no published npm package."
        actions={
          <>
            <a className="btn btn-primary" href={CLI_SOURCE_ZIP} target="_blank" rel="noreferrer noopener">
              <Download size={14} /> Download source ZIP
            </a>
            <Link className="btn" to="/">
              <ArrowLeft size={14} /> Back to Home
            </Link>
          </>
        }
      />

      <div className="download-switch" aria-label="Distribution">
        <Link className="download-switch-item" to="/download/app">
          App
        </Link>
        <Link className="download-switch-item active" to="/download/cli">
          CLI
        </Link>
        <Link className="download-switch-item" to="/">
          Web (Cloud)
        </Link>
      </div>

      <div className="download-cli-grid">
        <section className="download-cli-main">
          <div className="download-step">
            <span className="download-step-number">1</span>
            <div>
              <h2>Get the source</h2>
              <p>Clone the repository, or download the ZIP above and unpack it.</p>
              <CodeRow command="git clone https://github.com/g3stavo73/HacingHub.git" />
              <CodeRow command="cd HacingHub" />
            </div>
          </div>

          <div className="download-step">
            <span className="download-step-number">2</span>
            <div>
              <h2>Build and link the CLI</h2>
              <p>
                Install the workspace dependencies once, build every package, then link the
                <code> hacinghub </code> binary into your PATH.
              </p>
              {INSTALL_COMMANDS.slice(2).map((command) => (
                <CodeRow key={command} command={command} />
              ))}
            </div>
          </div>

          <div className="download-step">
            <span className="download-step-number">3</span>
            <div>
              <h2>Point it at your server</h2>
              <p>
                The CLI needs a reachable HacingHub API. Configure the server origin, then run a
                command.
              </p>
              {RUN_COMMANDS.map((command) => (
                <CodeRow key={command} command={command} />
              ))}
            </div>
          </div>
        </section>

        <aside className="download-cli-side">
          <div className="download-side-card">
            <FileCode2 size={18} />
            <h3>Requirements</h3>
            <ul>
              <li>Node.js 24 or newer</li>
              <li>npm 10 or newer</li>
              <li>A running HacingHub server for real models</li>
            </ul>
          </div>
          <div className="download-side-card">
            <TerminalSquare size={18} />
            <h3>Already have the repo?</h3>
            <p>Run the CLI from source without linking it globally.</p>
            <CodeRow command="npm run cli:dev -- --help" />
          </div>
          <div className="download-side-card">
            <ExternalLink size={18} />
            <h3>Read the CLI guide</h3>
            <p>Commands, server configuration and examples.</p>
            <a className="text-link" href={CLI_DOCS} target="_blank" rel="noreferrer noopener">
              Open docs/cli.md <ExternalLink size={12} />
            </a>
            <a className="text-link" href={RELEASES_PAGE} target="_blank" rel="noreferrer noopener">
              Open releases <ExternalLink size={12} />
            </a>
          </div>
        </aside>
      </div>
    </div>
  );
}
