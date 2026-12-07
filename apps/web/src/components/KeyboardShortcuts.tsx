import { Modal } from './ui';

const SECTIONS = [
  {
    label: 'Global',
    shortcuts: [
      { keys: ['⌘', 'K'], alternative: 'Ctrl K', description: 'Open the command palette' },
      { keys: ['?'], description: 'Show this shortcut sheet' },
      { keys: ['Esc'], description: 'Close the palette or a dialog' },
    ],
  },
  {
    label: 'Command palette',
    shortcuts: [
      { keys: ['↑', '↓'], description: 'Move through matching commands' },
      { keys: ['↵'], description: 'Open the selected command' },
    ],
  },
  {
    label: 'Multi-chat composer',
    shortcuts: [
      { keys: ['Enter'], description: 'Send the message' },
      { keys: ['Shift', 'Enter'], description: 'Insert a new line' },
    ],
  },
];

export function KeyboardShortcuts({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" wide>
      <div className="shortcut-grid">
        {SECTIONS.map((section) => (
          <section className="shortcut-section" key={section.label}>
            <div className="shortcut-section-label">{section.label}</div>
            {section.shortcuts.map((shortcut) => (
              <div className="shortcut-row" key={`${section.label}-${shortcut.description}`}>
                <span className="shortcut-keys">
                  {shortcut.keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                  {shortcut.alternative && <span className="shortcut-alternative">or {shortcut.alternative}</span>}
                </span>
                <span className="shortcut-description">{shortcut.description}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
      <p className="shortcut-note">
        Shortcuts work anywhere in the workspace unless a text field has focus. Press <kbd>?</kbd> again to reopen
        this sheet.
      </p>
    </Modal>
  );
}
