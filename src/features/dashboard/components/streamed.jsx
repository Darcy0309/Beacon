import { Suspense } from "react";
import { Card } from "@/components/ui/card";
import { keepServerError } from "@/lib/server/keep-error";

/**
 * A dashboard section sent on its own (Dec 2026: the page waited for its slowest read before showing anything, and on
 * a busy database that was a long wait): the page comes at once with a placeholder here, and the section follows as
 * its figures come in. `load` gives its figures (a promise), `render` the section from them. A read that fails says
 * so in its own place, the rest of the dashboard still shown.
 */
export default function Streamed({ name, load, render, fallback }) {
  return (
    <Suspense fallback={fallback ?? <SectionSkeleton />}>
      <Resolve name={name} load={load} render={render} />
    </Suspense>
  );
}

async function Resolve({ name, load, render }) {
  let out;
  try {
    out = render(await load());
  } catch (err) {
    // A request's own end (a redirect, not found) is not a failure: Next handles it.
    if (err?.digest && /^(NEXT_|DYNAMIC_SERVER_USAGE)/.test(String(err.digest))) throw err;
    // Kept as a page's error is: the page still shows, so Next doesn't keep it.
    await keepServerError(err, { path: "/", component: `dashboard section ${name}` });
    return <SectionFailed />;
  }
  return out;
}

/** Where a section will be, while its figures come in. */
export function SectionSkeleton({ height = "18rem" }) {
  return (
    <Card className="overflow-hidden" aria-busy="true" data-section-loading>
      <div className="flex items-center gap-2.5 px-5 py-3.5">
        <span aria-hidden className="h-3.5 w-[3px] rounded-full bg-muted-foreground/30" />
        <span className="h-3 w-32 animate-pulse rounded bg-muted" />
      </div>
      <div className="space-y-3 px-5 pb-5" style={{ height }}>
        <div className="h-full animate-pulse rounded-lg bg-muted/50" />
      </div>
    </Card>
  );
}

/** The top tiles' places. */
export function TilesSkeleton({ count = 4 }) {
  return (
    <div className="expand-row grid grid-cols-1 gap-4 sm:grid-cols-2 xl:flex" data-from="xl" aria-busy="true" data-section-loading>
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="h-36 flex-1 p-5">
          <span className="block h-3 w-24 animate-pulse rounded bg-muted" />
          <span className="mt-4 block h-7 w-16 animate-pulse rounded bg-muted" />
          <span className="mt-5 block h-8 animate-pulse rounded bg-muted/50" />
        </Card>
      ))}
    </div>
  );
}

function SectionFailed() {
  return (
    <Card className="px-5 py-6 text-sm text-muted-foreground" data-section-failed>
      This part of the dashboard didn&apos;t load. Reload the page to try it again.
    </Card>
  );
}
