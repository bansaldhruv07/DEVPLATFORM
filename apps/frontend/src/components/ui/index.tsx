'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { cx } from '@/lib/format';
import { buttonClass, ButtonSize, ButtonVariant } from './styles';

// ── Buttons ────────────────────────────────────────────────────────────────
export { buttonClass };

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
};

export function Button({ variant, size, busy, className, children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      aria-busy={busy}
      className={cx(buttonClass(variant, size), className)}
    >
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

// ── Form fields ────────────────────────────────────────────────────────────
export const inputClass =
  'w-full rounded-md border border-rule-strong bg-raised px-3 text-sm text-ink placeholder:text-ink-3 transition-colors focus:border-cobalt focus:outline-none focus:ring-3 focus:ring-cobalt-soft disabled:opacity-60';

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean }) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label mb-1.5 block">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-bad">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1.5 text-xs text-ink-3">{hint}</p>
      )}
    </div>
  );
}

// ── Small pieces ───────────────────────────────────────────────────────────
const tones = {
  neutral: 'border-rule-strong text-ink-2',
  cobalt: 'border-cobalt/40 bg-cobalt-soft text-cobalt',
  signal: 'border-signal/40 bg-signal-soft text-signal-text',
  good: 'border-good/40 bg-good-soft text-good',
  warn: 'border-warn/40 bg-warn-soft text-warn',
  bad: 'border-bad/40 bg-bad-soft text-bad',
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium leading-4',
        tones[tone]
      )}
    >
      {children}
    </span>
  );
}

export function ErrorNote({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) {
  return (
    <motion.div
      role="alert"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-start gap-3 rounded-md border border-bad/40 bg-bad-soft px-4 py-3 text-sm text-ink"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
      <div className="flex-1">{children}</div>
      {onRetry && (
        <button onClick={onRetry} className="font-semibold text-bad underline underline-offset-2">
          Retry
        </button>
      )}
    </motion.div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="hatch flex flex-col items-center justify-center rounded-lg border border-dashed border-rule-strong px-6 py-14 text-center">
      <div className="mb-4 grid size-11 place-items-center rounded-md border border-rule-strong bg-surface text-cobalt [&>svg]:size-5">
        {icon}
      </div>
      <h3 className="display text-lg">{title}</h3>
      {children && <p className="mt-1.5 max-w-sm text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('skeleton', className)} />;
}

export function PageHeader({
  eyebrow,
  crumbs,
  title,
  children,
  actions,
}: {
  eyebrow?: string;
  /** For screens below another one: the way back up, shown in place of the eyebrow. */
  crumbs?: Array<{ label: string; href: string }>;
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · DevPlatform`;
  }, [title]);

  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
      <div className="min-w-0">
        {crumbs ? (
          <nav aria-label="Breadcrumb" className="mb-2">
            <ol className="flex flex-wrap items-center gap-1.5">
              {crumbs.map((crumb) => (
                <li key={crumb.href} className="label flex items-center gap-1.5">
                  <Link href={crumb.href} className="!text-signal-text hover:underline">{crumb.label}</Link>
                  <span aria-hidden>/</span>
                </li>
              ))}
              <li aria-current="page" className="label max-w-64 truncate">{title}</li>
            </ol>
          </nav>
        ) : (
          <p className="label mb-2 !text-signal-text">{eyebrow}</p>
        )}
        <h1 className="display text-[1.75rem] leading-tight sm:text-[2.125rem]">{title}</h1>
        {children && <p className="mt-1.5 max-w-2xl text-sm text-ink-2">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A tab-like switch with an indicator that slides between options. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: React.ReactNode }>;
  label: string;
}) {
  const id = useId();
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-rule-strong bg-sunken p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cx(
            'relative rounded-sm px-3 py-1.5 text-[0.8125rem] font-semibold transition-colors',
            value === option.value ? 'text-ink' : 'text-ink-3 hover:text-ink'
          )}
        >
          {value === option.value && (
            <motion.span
              layoutId={id}
              className="absolute inset-0 rounded-sm border border-rule-strong bg-raised"
            />
          )}
          <span className="relative flex items-center gap-1.5">{option.label}</span>
        </button>
      ))}
    </div>
  );
}

// ── Menu ───────────────────────────────────────────────────────────────────
/** A button that opens a short list of actions. Arrow keys move, Escape closes. */
export function Menu({
  label,
  trigger,
  triggerClass,
  items,
  header,
}: {
  label: string;
  trigger: React.ReactNode;
  triggerClass?: string;
  header?: React.ReactNode;
  items: Array<{ label: string; icon?: React.ReactNode; href?: string; onSelect?: () => void }>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  const rows = () => [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    rows()[0]?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Tab') return setOpen(false);
    if (event.key === 'Escape') {
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };

  const row = 'flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-sm text-ink-2 hover:bg-sunken hover:text-ink focus:bg-sunken focus:text-ink focus:outline-none';

  return (
    <div ref={root} className="relative" onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className={triggerClass}
      >
        {trigger}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-56 rounded-md border border-rule-strong bg-raised p-1 shadow-panel">
          {header && <div className="border-b border-rule px-2.5 pb-2 pt-1.5">{header}</div>}
          <div id={id} role="menu" aria-label={label} className="pt-1">
            {items.map((item) =>
              item.href ? (
                <Link key={item.label} role="menuitem" href={item.href} onClick={() => setOpen(false)} className={row}>
                  {item.icon}
                  {item.label}
                </Link>
              ) : (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    item.onSelect?.();
                  }}
                  className={row}
                >
                  {item.icon}
                  {item.label}
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Overlay ────────────────────────────────────────────────────────────────
const never = () => () => {};
/** False while rendering on the server and during hydration, when there is no body yet. */
const useInBrowser = () => useSyncExternalStore(never, () => true, () => false);

const FOCUSABLE = 'a[href], button:not(:disabled), input, textarea, select, [tabindex]:not([tabindex="-1"])';

/** A dialog that traps focus, closes on Escape and returns focus when it closes. */
export function Dialog({
  open,
  onClose,
  title,
  side = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Slide in from the right instead of appearing in the centre. */
  side?: boolean;
  children: React.ReactNode;
}) {
  const inBrowser = useInBrowser();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const frame = requestAnimationFrame(() => {
      if (!panel.current?.contains(document.activeElement)) {
        (panel.current?.querySelector<HTMLElement>('input, textarea') ?? panel.current)?.focus();
      }
    });

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const edge = event.shiftKey ? items[0] : items.at(-1);
      if (document.activeElement === edge) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0])?.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      previous?.focus();
    };
  }, [open]);

  if (!inBrowser) return null;

  // Rendered on the body: a parent with a filter or transform, such as the blurred
  // header, would otherwise trap the fixed overlay inside its own box.
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={cx('fixed inset-0 z-60 flex', side ? 'justify-end' : 'items-start justify-center p-4 pt-[12vh]')}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#05070d]/55 backdrop-blur-[2px]"
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            initial={side ? { x: '100%' } : { opacity: 0, y: 14, scale: 0.98 }}
            animate={side ? { x: 0 } : { opacity: 1, y: 0, scale: 1 }}
            exit={side ? { x: '100%' } : { opacity: 0, y: 8, scale: 0.98 }}
            className={cx(
              'relative flex w-full flex-col border-rule-strong bg-surface shadow-panel outline-none',
              side ? 'h-full max-w-md border-l' : 'marked max-h-[76vh] max-w-lg rounded-lg border'
            )}
          >
            <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
              <h2 className="display text-lg">{title}</h2>
              <button onClick={onClose} aria-label="Close" className="rounded-sm p-1 text-ink-3 hover:bg-sunken hover:text-ink">
                <X className="size-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

// ── Lists ──────────────────────────────────────────────────────────────────
/** Shown under a list only when there are older records to fetch. */
export function LoadMore({ show, busy, onClick }: { show: boolean; busy: boolean; onClick: () => void }) {
  if (!show) return null;
  return (
    <Button size="sm" variant="ghost" className="mt-2 w-full" busy={busy} onClick={onClick}>
      Load older
    </Button>
  );
}
