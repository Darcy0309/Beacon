import { exportFileName } from "@/lib/lead-export";
import { leadsCsvResponse } from "@/lib/server/lead-csv";
import { readProjectCampaign } from "@/features/campaign-types/queries";
import { logActivity } from "@/lib/server/action-helpers";
import { getCurrentUser } from "@/lib/server/session";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * A project's leads as a CSV in the import template's columns, with what
 * each lead holds now: its contacts, coverage, call result, appointment and
 * notes (the internal ones too). Administrators only. Every lead on the
 * project, in the order they are called, streamed a batch at a time. A client with a campaign type (Nov 2026): laid
 * out as its lead sheet is, the columns it turns off left out, those it renames renamed, and its own fields added.
 */
export async function GET(request, { params }) {
  const me = await getCurrentUser();
  if (me?.role !== "admin") return new Response("Only an administrator can export a project.", { status: 403 });
  const { id } = await params;
  if (!/^[1-9]\d{0,17}$/.test(id)) return new Response("No such project.", { status: 404 });

  const supabase = await createClient();
  try {
    const { data: project } = await supabase.from("projects").select("id, name, appt_project_id").eq("id", id).maybeSingle();
    if (!project) return new Response("No such project.", { status: 404 });
    // ?both=1 (Sean, Nov 2026): the project with its linked one, a DB Dev project's appointment project
    // or an appointment project's DB Dev projects, as the old system exported a project whole.
    let ids = [project.id];
    if (new URL(request.url).searchParams.get("both") === "1") {
      const { data: feeders } = await supabase.from("projects").select("id").eq("appt_project_id", project.id).is("deleted_at", null);
      ids = [...new Set([project.id, project.appt_project_id, ...(feeders ?? []).map((f) => f.id)].filter(Boolean))];
    }
    const [{ count }, campaign] = await Promise.all([
      supabase.from("leads").select("id", { count: "exact", head: true }).in("project_id", ids),
      readProjectCampaign(supabase, project.id),
    ]);
    const response = await leadsCsvResponse({
      db: supabase, which: (q) => q.in("project_id", ids), campaign, count, label: "projects/export",
      fileName: exportFileName(ids.length > 1 ? `${project.name}_both` : project.name, new Date().toISOString().slice(0, 10)),
    });
    await logActivity(supabase, "leads.export", { entity: "project", entityId: project.id, userId: me.id, detail: `${(count ?? 0).toLocaleString()} leads from ${project.name}${ids.length > 1 ? " and its linked project" : ""}` });
    return response;
  } catch (err) {
    console.error("[projects/export]", err?.message ?? err);
    return new Response("Export failed. Try again.", { status: 502 });
  }
}
