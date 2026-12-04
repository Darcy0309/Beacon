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

const cut = (v, n) => (v == null || v === "" ? null : String(v).slice(0, n));

/**
 * A page that fails on the server, told as it was (Dec 2026: Sean, David and Mike got "Something went wrong" over and
 * over, and all the browser could keep was React's "error #441": production builds hide a server error's message from
 * the browser). Kept in client_errors with what the database said (its code, details and hint: a database error reaches
 * here as its JSON, or as itself), the page, and the
 * same reference the error screen shows, and in the server's log. Best effort: a failure to keep it is never a
 * second error, and it waits no more than a few seconds when the database is the trouble.
 */
export async function onRequestError(err, request, context) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const e = err && typeof err === "object" ? err : { message: String(err) };
    const said = [e.code && `[${e.code}]`, e.message ?? String(err), e.details && `details: ${e.details}`, e.hint && `hint: ${e.hint}`,
      e.cause?.message && `cause: ${e.cause.code ? `${e.cause.code} ` : ""}${e.cause.message}`].filter(Boolean).join(" ");
    const row = {
      // Without the router's own ?_rsc= (a page opened in the app, not loaded).
      path: cut(String(request?.path ?? "").replace(/([?&])_rsc=[^&]*&?/, "$1").replace(/[?&]$/, ""), 500),
      message: cut(said, 2000),
      stack: cut(e.stack, 8000),
      digest: cut(e.digest, 100),
      component: cut(`server ${context?.routeType ?? ""} ${context?.routePath ?? ""}`.trim(), 4000),
      user_agent: cut(request?.headers?.["user-agent"], 500),
    };
    console.error("[server-error]", row.path, row.component, row.digest, row.message);
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    if (!admin) return;
    const { error } = await admin.from("client_errors").insert(row).abortSignal(AbortSignal.timeout(5_000));
    if (error) console.error("[server-error] keeping it", error.message);
  } catch (e) {
    console.error("[server-error] keeping it", e?.message ?? e);
  }
}
