import "server-only";

const cut = (v, n) => (v == null || v === "" ? null : String(v).slice(0, n));

/**
 * A server error kept in client_errors (Dec 2026: the browser only ever sees React's "error #441"), and in the server's
 * log: what the database said (its code, details and hint: a database error comes as its JSON, or as itself), where,
 * and the reference the error screen shows. Best effort: a failure to keep it is never a second error, and it waits no
 * more than a few seconds when the database is the trouble.
 */
export async function keepServerError(err, { path = null, component = null, userAgent = null } = {}) {
  try {
    const e = err && typeof err === "object" ? err : { message: String(err) };
    const said = [e.code && `[${e.code}]`, e.message ?? String(err), e.details && `details: ${e.details}`, e.hint && `hint: ${e.hint}`,
      e.cause?.message && `cause: ${e.cause.code ? `${e.cause.code} ` : ""}${e.cause.message}`].filter(Boolean).join(" ");
    const row = {
      path: cut(path, 500),
      message: cut(said, 2000),
      stack: cut(e.stack, 8000),
      digest: cut(e.digest, 100),
      component: cut(component, 4000),
      user_agent: cut(userAgent, 500),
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
