import type { Route } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/cn";

/**
 * Hotel PMS — Pagination (shadcn/ui, task 12.1, Req 14.1).
 *
 * Навигация по страницам на ссылках `next/link` (работает без JS, SSR-
 * дружелюбна). Touch-target ≥44px (Req 14.6), видимый фокус (Req 14.11).
 */
function Pagination({
  className,
  ...props
}: React.ComponentProps<"nav">): JSX.Element {
  return (
    <nav
      role="navigation"
      aria-label="Постраничная навигация"
      className={cn("mx-auto flex w-full justify-center", className)}
      {...props}
    />
  );
}

function PaginationContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLUListElement>): JSX.Element {
  return (
    <ul
      className={cn("flex flex-row items-center gap-1", className)}
      {...props}
    />
  );
}

function PaginationItem(
  props: React.HTMLAttributes<HTMLLIElement>,
): JSX.Element {
  return <li {...props} />;
}

export interface PaginationLinkProps {
  readonly href: Route;
  readonly isActive?: boolean;
  readonly children: React.ReactNode;
  readonly ariaLabel?: string;
}

function PaginationLink({
  href,
  isActive,
  children,
  ariaLabel,
}: PaginationLinkProps): JSX.Element {
  return (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        isActive
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input hover:bg-accent",
      )}
    >
      {children}
    </Link>
  );
}

function PaginationPrevious({ href }: { href: Route }): JSX.Element {
  return (
    <PaginationLink href={href} ariaLabel="Предыдущая страница">
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      <span className="ml-1">Назад</span>
    </PaginationLink>
  );
}

function PaginationNext({ href }: { href: Route }): JSX.Element {
  return (
    <PaginationLink href={href} ariaLabel="Следующая страница">
      <span className="mr-1">Вперёд</span>
      <ChevronRight className="h-4 w-4" aria-hidden="true" />
    </PaginationLink>
  );
}

export {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationPrevious,
  PaginationNext,
};
