import Link from "next/link";
import type { ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  HelpCircle,
  LayoutDashboard,
  Plus,
  ReceiptText,
  Search,
  Settings
} from "lucide-react";

import { buttonStyles } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const navigation = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/subscriptions", label: "My Subscriptions", icon: ReceiptText },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/settings", label: "Settings", icon: Settings }
] as const;

export function AppShell({
  activePath,
  children,
  searchQuery = ""
}: {
  activePath: string;
  children: ReactNode;
  searchQuery?: string;
}) {
  return (
    <div className="min-h-screen bg-background text-on-surface">
      <aside className="fixed inset-y-0 left-0 hidden w-72 flex-col border-r border-outline-variant/15 bg-background/90 px-6 py-7 backdrop-blur md:flex">
        <div className="mb-10 space-y-1">
          <Link className="font-headline text-4xl font-black tracking-tighter text-on-background" href="/">
            Subora
          </Link>
          <p className="text-sm text-on-surface-variant">The curated ledger</p>
        </div>

        <nav className="space-y-2">
          {navigation.map((item) => {
            const Icon = item.icon;
            const isActive = item.href === activePath;

            return (
              <Link
                className={cn(
                  "flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition",
                  isActive
                    ? "bg-primary/10 text-primary shadow-ambient"
                    : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-background"
                )}
                href={item.href}
                key={item.href}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto space-y-5">
          <Link className={buttonStyles({ size: "lg", variant: "primary" })} href="/subscriptions/new">
            <Plus className="h-4 w-4" />
            Add Subscription
          </Link>
          <div className="flex items-center gap-3 rounded-2xl bg-surface-container-low p-4">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-gradient text-on-primary">
              S
            </span>
            <div>
              <p className="text-sm font-semibold text-on-background">Single-user mode</p>
              <p className="text-xs text-on-surface-variant">Private self-hosted workspace</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="min-h-screen md:pl-72">
        <header className="sticky top-0 z-40 border-b border-outline-variant/10 bg-background/80 backdrop-blur">
          <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-5 md:px-8 lg:px-10">
            <Link className="font-headline text-3xl font-black tracking-tighter md:hidden" href="/">
              Subora
            </Link>

            <form action="/subscriptions" className="hidden max-w-xl flex-1 md:block">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-outline" />
                <input
                  className="h-12 w-full rounded-full border-none bg-surface-container-low pl-11 pr-4 text-sm text-on-surface placeholder:text-outline focus:ring-2 focus:ring-primary/20"
                  defaultValue={searchQuery}
                  name="query"
                  placeholder="Search subscriptions..."
                  type="search"
                />
              </label>
            </form>

            <div className="flex items-center gap-2 md:gap-3">
              <Link
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-on-surface-variant transition hover:bg-surface-container-low hover:text-on-background md:hidden"
                href="/subscriptions"
              >
                <Search className="h-5 w-5" />
              </Link>
              <Link
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-on-surface-variant transition hover:bg-surface-container-low hover:text-on-background"
                href="/settings#reminders"
              >
                <Bell className="h-5 w-5" />
              </Link>
              <Link
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-on-surface-variant transition hover:bg-surface-container-low hover:text-on-background"
                href="/settings"
              >
                <HelpCircle className="h-5 w-5" />
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-5 pb-28 pt-6 md:px-8 md:pb-12 lg:px-10">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-outline-variant/15 bg-surface-container-lowest/95 px-3 pb-6 pt-3 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2">
          {navigation.map((item) => {
            const Icon = item.icon;
            const isActive = item.href === activePath;

            return (
              <Link
                className={cn(
                  "flex min-w-[4.5rem] flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] transition",
                  isActive
                    ? "bg-primary/10 text-primary"
                    : "text-on-surface-variant hover:bg-surface-container-low"
                )}
                href={item.href}
                key={item.href}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate">{item.label.split(" ")[0]}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
