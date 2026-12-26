import { Logo } from '@/components/shell/Logo';
import { ThemeToggle } from '@/components/shell/ThemeToggle';

/** A single narrow column for the pages reached from a sign-in form or an email link. */
export function AccountCard({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col px-5 py-5 sm:px-10">
      <div className="flex items-center justify-between">
        <Logo />
        <ThemeToggle />
      </div>
      <main className="m-auto w-full max-w-sm py-10">
        <h1 className="display text-3xl">{title}</h1>
        <p className="mt-2 text-sm text-ink-2">{intro}</p>
        <div className="mt-8">{children}</div>
      </main>
    </div>
  );
}
