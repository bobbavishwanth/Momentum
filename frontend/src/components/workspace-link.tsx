"use client";
import type { ComponentPropsWithoutRef } from "react";

// Every workspace URL renders the same client component. Switch its view via
// Next's history integration, just as the task editors do for query parameters.
export default function WorkspaceLink({href, onClick, ...props}: ComponentPropsWithoutRef<"a"> & {href: string}) {
  return <a {...props} href={href} onClick={event => {
    onClick?.(event);
    const link = event.currentTarget;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.target || link.hasAttribute("download") ||
        link.origin !== window.location.origin) return;
    event.preventDefault();
    if (link.href !== window.location.href) {
      window.history.pushState(null, "", link.href);
    }
    window.scrollTo(0, 0);
  }}/>;
}
