"use client";

import { Eye, LogOut } from "lucide-react";

/**
 * While an administrator is signed in as someone (lib/server/view-as.js): whose account this is, always in view, and
 * the way back. A plain form post to Sign out, which takes them back to their own account (it never signs the other
 * person out anywhere else), and works from a page opened before a deploy.
 */
export default function ViewAsBanner({ name, adminName }) {
  return (
    <div role="status" data-view-as-banner
      className="fixed bottom-4 left-1/2 z-[80] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-3 rounded-full border border-amber-500/60 bg-amber-500 py-1.5 pl-4 pr-1.5 text-sm font-medium text-black shadow-lg">
      <Eye className="size-4 shrink-0" />
      <span className="truncate">
        Viewing as <b>{name}</b>{adminName ? <span className="hidden sm:inline"> · signed in by {adminName}</span> : null}
      </span>
      <form action="/auth/sign-out" method="post">
        <button type="submit" data-view-as-back
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-black/85 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-black">
          <LogOut className="size-3.5" /> Back to my account
        </button>
      </form>
    </div>
  );
}
