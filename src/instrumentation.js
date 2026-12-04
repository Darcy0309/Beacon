/**
 * register: runs once when a server instance starts. The first Supabase call over a
 * cold connection is several seconds slower than the rest, so open one before
 * a visitor is waiting on it. Deliberately not awaited: `register` blocks the
 * server from accepting requests until it returns.
 */
export function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  import("@/lib/supabase/fetch")
    .then(({ warmPool, startPoolHeartbeat }) => {
      warmPool();
      startPoolHeartbeat();
    })
    .catch(() => {
      // A warm pool is an optimisation; the app works without it.
    });
}

/**
 * A page that fails on the server, told as it was (Dec 2026: Sean, David and Mike got "Something went wrong" over and
 * over, and all the browser could keep was React's "error #441"): kept in client_errors (keep-error.js), with the page
 * (without the router's own ?_rsc=: a page opened in the app, not loaded) and which part of it.
 */
export async function onRequestError(err, request, context) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { keepServerError } = await import("@/lib/server/keep-error");
  await keepServerError(err, {
    path: String(request?.path ?? "").replace(/([?&])_rsc=[^&]*&?/, "$1").replace(/[?&]$/, ""),
    component: `server ${context?.routeType ?? ""} ${context?.routePath ?? ""}`.trim(),
    userAgent: request?.headers?.["user-agent"],
  });
}
