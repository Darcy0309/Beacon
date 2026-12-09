import { exportFileName } from "@/lib/lead-export";
import { leadsCsvResponse } from "@/lib/server/lead-csv";
import { readProjectCampaign } from "@/features/campaign-types/queries";
import { logActivity } from "@/lib/server/action-helpers";
import { getCurrentUser } from "@/lib/server/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * A cleared list as a CSV (Sean, Dec 2026: lists removed should be under Deleted records "with the ability to open up
 * the list in csv and/or restore"): the names that clear took, as they were, in a project export's columns. Deleted
 * leads are hidden from everyone's reads (not_deleted), so they are read with the server's own key, after checking
 * the one asking is an administrator. Administrators only.
 */
export async function GET(request, { params }) {
  const me = await getCurrentUser();
  if (me?.role !== "admin") return new Response("Only an administrator can download a cleared list.", { status: 403 });
  const { id } = await params;
  if (!/^[1-9]\d{0,17}$/.test(id)) return new Response("No such cleared list.", { status: 404 });

  const db = createAdminClient();
  try {
    const { data: clear } = await db.from("list_clears").select("id, project_id, cleared_at, project:projects(name)").eq("id", id).maybeSingle();
    if (!clear) return new Response("No such cleared list.", { status: 404 });
    const via = `list_clears:${clear.id}`;
    const name = (Array.isArray(clear.project) ? clear.project[0] : clear.project)?.name ?? `Project ${clear.project_id}`;
    const [{ count }, campaign] = await Promise.all([
      db.from("leads").select("id", { count: "exact", head: true }).eq("deleted_via", via),
      readProjectCampaign(db, clear.project_id),
    ]);
    const response = await leadsCsvResponse({
      db, which: (q) => q.eq("deleted_via", via), campaign, count, label: "list-clears/export",
      fileName: exportFileName(`${name}_cleared`, String(clear.cleared_at ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10)),
    });
    await logActivity(await createClient(), "leads.export", { entity: "project", entityId: clear.project_id, userId: me.id,
      detail: `${(count ?? 0).toLocaleString()} leads of the list cleared from ${name}` });
    return response;
  } catch (err) {
    console.error("[list-clears/export]", err?.message ?? err);
    return new Response("Download failed. Try again.", { status: 502 });
  }
}
