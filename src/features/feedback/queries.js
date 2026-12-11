/** Client feedback: a client's own (their company's), or every client's for administrators. */

import "server-only";
import { shortDate } from "@/lib/format";
import { one } from "@/lib/server/query-helpers";
import { createClient } from "@/lib/supabase/server";

export async function getFeedback() {
  const supabase = await createClient();
  const [{ data, error }, natures, statuses] = await Promise.all([
    supabase
      .from("feedback")
      .select("*, company:companies(name), lead:leads(company_name), nature:nature_of_enquiry(name), fb_status:fb_statuses(name)")
      .order("created_at", { ascending: false }),
    supabase.from("nature_of_enquiry").select("id, name").order("id"),
    supabase.from("fb_statuses").select("id, name").order("id"),
  ]);
  if (error) throw error;

  const rows = (data ?? []).map((f) => ({
    id: f.id,
    client: one(f.company)?.name ?? one(f.lead)?.company_name ?? "—",
    contact: f.submitted_by ?? null,
    rating: f.rating ?? 0,
    date: shortDate(f.created_at),
    text: f.content ?? "",
    statusId: f.fb_status_id,
    status: one(f.fb_status)?.name ?? "Open",
    nature: one(f.nature)?.name ?? null,
    shareOk: Boolean(f.share_ok),
    featured: Boolean(f.featured),
  }));

  const rated = rows.filter((r) => r.rating > 0);
  const avg = rated.length ? Math.round((rated.reduce((s, r) => s + r.rating, 0) / rated.length) * 10) / 10 : 0;
  const promoters = rated.length ? Math.round((rated.filter((r) => r.rating >= 4).length / rated.length) * 100) : 0;

  return {
    feedback: rows,
    summary: { avg, total: rows.length, promoters },
    natures: natures.data ?? [],
    statuses: statuses.data ?? [],
  };
}
