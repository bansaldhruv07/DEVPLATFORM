/** Class helpers with no client code, so server components can use them too. */
import { cx } from '@/lib/format';

const variants = {
  // The primary action lifts off the page onto a hard shadow, like a stamped key.
  primary:
    'bg-cobalt text-cobalt-ink border-cobalt hover:-translate-x-px hover:-translate-y-px hover:shadow-[3px_3px_0_var(--ink)] active:translate-x-0 active:translate-y-0 active:shadow-none',
  secondary: 'bg-surface text-ink border-rule-strong hover:border-ink',
  ghost: 'border-transparent text-ink-2 hover:bg-sunken hover:text-ink',
  danger: 'bg-surface text-bad border-rule-strong hover:border-bad hover:bg-bad-soft',
};

const sizes = {
  sm: 'h-8 px-3 text-[0.8125rem]',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-6 text-[0.9375rem]',
};

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

export const buttonClass = (variant: ButtonVariant = 'secondary', size: ButtonSize = 'md') =>
  cx(
    'inline-flex items-center justify-center gap-2 rounded-md border font-semibold whitespace-nowrap transition-all duration-150',
    'disabled:pointer-events-none disabled:opacity-50',
    variants[variant],
    sizes[size]
  );
