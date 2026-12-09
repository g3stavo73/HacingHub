import { Fragment, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { AlertTriangle, Inbox, X } from 'lucide-react';
import { initials, statusTone, sentenceCase } from '../lib/format';

/**
 * Account avatar: the provider photo when one was supplied, otherwise
 * the user's initials. Falls back to initials if the photo fails to load.
 */
export function UserAvatar({
  name,
  photoUrl,
  size = 28,
}: {
  name: string;
  photoUrl?: string | null;
  size?: number;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => setPhotoFailed(false), [photoUrl]);
  if (photoUrl && !photoFailed) {
    return (
      <img
        className="user-avatar-img"
        style={{ width: size, height: size, borderRadius: 8 }}
        src={photoUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setPhotoFailed(true)}
      />
    );
  }
  return (
    <div className="agent-avatar" style={{ width: size, height: size }}>
      {initials(name || 'HH')}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  dot = false,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'blue' | 'violet';
  dot?: boolean;
}) {
  return (
    <span className={`badge ${tone === 'neutral' ? '' : `badge-${tone}`}`}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={statusTone(status)} dot>
      {sentenceCase(status)}
    </Badge>
  );
}

export function Spinner({ label, size = 15 }: { label?: string; size?: number }) {
  return (
    <span className="row" style={{ gap: 8 }}>
      <span className="spinner" style={{ width: size, height: size }} />
      {label && <span className="muted small">{label}</span>}
    </span>
  );
}

export function PageHead({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon ?? <Inbox />}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div className="mt-8">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  return (
    <div
      className="card"
      style={{
        padding: '11px 13px',
        borderColor: 'rgba(251,113,133,0.35)',
        background: 'rgba(251,113,133,0.06)',
        color: 'var(--danger)',
        display: 'flex',
        gap: 9,
        alignItems: 'flex-start',
      }}
    >
      <AlertTriangle size={15} style={{ flex: 'none', marginTop: 2 }} />
      <span className="small" style={{ flex: 1 }}>
        {message}
      </span>
      {onRetry && (
        <button className="btn btn-sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  full = false,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>
        <span>{label}</span>
        {hint && <span className="dim tiny">{hint}</span>}
      </label>
      {children}
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className={`switch ${on ? 'on' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={label ?? 'Toggle'}
      onClick={() => onChange(!on)}
    />
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  return (
    <button
      className="btn btn-sm btn-ghost"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
      }}
    >
      {label}
    </button>
  );
}

export function LoadingBlock({ lines = 3 }: { lines?: number }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      {Array.from({ length: lines }).map((_, index) => (
        <div
          key={index}
          className="skeleton"
          style={{ height: 12, width: `${100 - index * 12}%`, opacity: 1 - index * 0.12 }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Extended primitives (redesign system)                               */
/* ------------------------------------------------------------------ */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

/**
 * Button primitive. Maps onto the `.btn` classes so pages that use raw
 * buttons and pages that use this component render identically.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}) {
  const variantClass =
    variant === 'primary'
      ? 'btn-primary'
      : variant === 'ghost'
        ? 'btn-ghost'
        : variant === 'danger'
          ? 'btn-danger'
          : variant === 'outline'
            ? 'btn-outline'
            : '';
  const sizeClass = size === 'sm' ? 'btn-sm' : size === 'lg' ? 'btn-lg' : '';
  return (
    <button
      className={`btn ${variantClass} ${sizeClass} ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

/**
 * Text input with an optional leading icon and an inline error message.
 * The plain `.input` class keeps working for pages that build their own
 * fields; this wrapper just adds the icon/error affordances.
 */
export function Input({
  icon,
  error,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode; error?: string }) {
  return (
    <span className="input-wrap">
      {icon && (
        <span className="input-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <input
        className={`input ${icon ? 'has-icon' : ''} ${error ? 'input-error' : ''} ${className}`.trim()}
        aria-invalid={error ? true : undefined}
        {...props}
      />
      {error && <span className="error-text input-error-text">{error}</span>}
    </span>
  );
}

/** Styled native select driven by an options list. */
export function Select({
  options,
  placeholder,
  className = '',
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  placeholder?: string;
}) {
  return (
    <select className={`select ${className}`.trim()} {...props}>
      {placeholder && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/**
 * CSS-only tooltip: the label shows on hover/focus via `[data-tip]`.
 * Keep labels short; for anything longer use a Dialog instead.
 */
export function Tooltip({
  label,
  children,
  position = 'top',
}: {
  label: string;
  children: ReactNode;
  position?: 'top' | 'bottom';
}) {
  return (
    <span className={`tooltip tooltip-${position}`} data-tip={label} tabIndex={0}>
      {children}
    </span>
  );
}

/** Segmented control / underline tabs sharing one API. */
export function Tabs<T extends string>({
  options,
  value,
  onChange,
  variant = 'segmented',
  ariaLabel,
}: {
  options: Array<{ value: T; label: string; icon?: ReactNode; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  variant?: 'segmented' | 'underline';
  ariaLabel?: string;
}) {
  if (variant === 'underline') {
    return (
      <div className="tabs" role="tablist" aria-label={ariaLabel}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={value === option.value}
            className={`tab ${value === option.value ? 'active' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.icon}
            {option.label}
            {typeof option.count === 'number' && <span className="tab-count">{option.count}</span>}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? 'active' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
          {typeof option.count === 'number' && <span className="tab-count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Full-width error state (distinct from the inline ErrorBanner). */
export function ErrorState({
  title = 'Something went wrong',
  description,
  onRetry,
  retryLabel = 'Try again',
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="empty" role="alert">
      <AlertTriangle />
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {onRetry && (
        <div className="mt-8">
          <button className="btn" onClick={onRetry}>
            {retryLabel}
          </button>
        </div>
      )}
    </div>
  );
}

const AVATAR_TONES = ['tone-mint', 'tone-blue', 'tone-violet', 'tone-amber'] as const;

/** Initials avatar with a deterministic tone derived from the name. */
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const code = Array.from(name || 'HH').reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const tone = AVATAR_TONES[code % AVATAR_TONES.length];
  return (
    <div
      className={`avatar ${tone}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) }}
      aria-hidden="true"
    >
      {initials(name || 'HH')}
    </div>
  );
}

export interface DropdownItem {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

/**
 * Small contextual menu: trigger + absolutely positioned item list.
 * Closes on outside click, Escape, or selection.
 */
export function Dropdown({
  trigger,
  items,
  align = 'right',
  label,
}: {
  trigger: ReactNode;
  items: DropdownItem[];
  align?: 'left' | 'right';
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open ]);

  return (
    <div className="dropdown" ref={ref}>
      <span onClick={() => setOpen((current) => !current)} aria-haspopup="menu" aria-expanded={open}>
        {trigger}
      </span>
      {open && (
        <div className={`menu menu-${align}`} role="menu" aria-label={label ?? 'Menu'}>
          {items.map((item) => (
            <Fragment key={item.label}>
              {item.separatorBefore && <div className="menu-separator" role="separator" />}
              <button
                type="button"
                role="menuitem"
                className={`menu-item ${item.danger ? 'menu-item-danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
