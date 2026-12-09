import { useNavigate } from 'react-router-dom';
import { ArrowRight, Download, Globe2, TerminalSquare } from 'lucide-react';
import { setRunMode } from '../lib/runMode';

export function RunModeChooser({ onDismiss }: { onDismiss: () => void }) {
  const navigate = useNavigate();

  const chooseCli = () => {
    setRunMode('cli');
    navigate('/download/cli');
  };

  const chooseApp = () => {
    setRunMode('app');
    navigate('/download/app');
  };

  const chooseWeb = () => {
    setRunMode('web');
    onDismiss();
  };

  return (
    <section className="run-chooser" aria-labelledby="run-chooser-title">
      <div className="run-chooser-copy">
        <span className="section-kicker">First run · Choose your setup</span>
        <h2 id="run-chooser-title">How will you use HacingHub?</h2>
        <p>Pick where you want to run it. You can change this later from Home.</p>
      </div>
      <div className="run-choice-grid">
        <button type="button" className="run-choice" onClick={chooseCli}>
          <span className="run-choice-icon">
            <TerminalSquare size={18} />
          </span>
          <strong>CLI</strong>
          <p>Run the terminal client against your own HacingHub server.</p>
          <span className="run-choice-action">
            Get the CLI <ArrowRight size={14} />
          </span>
        </button>
        <button type="button" className="run-choice" onClick={chooseApp}>
          <span className="run-choice-icon">
            <Download size={18} />
          </span>
          <strong>App</strong>
          <p>Install on Android, Linux, Windows or macOS.</p>
          <span className="run-choice-action">
            Choose platform <ArrowRight size={14} />
          </span>
        </button>
        <button type="button" className="run-choice" onClick={chooseWeb}>
          <span className="run-choice-icon">
            <Globe2 size={18} />
          </span>
          <strong>Web (Cloud)</strong>
          <p>Use this browser workspace. Nothing to install.</p>
          <span className="run-choice-action">
            Continue in browser <ArrowRight size={14} />
          </span>
        </button>
      </div>
    </section>
  );
}
