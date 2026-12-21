import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronRight } from "@/components/animate-ui/icons/chevron-right";

/** The quiet link at the end of a section's header, to the page with all of it. */
export function SeeAll({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-medium text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
    >
      {children} <ChevronRight animateOnHover animateOnTap className="size-3.5" />
    </Link>
  );
}
