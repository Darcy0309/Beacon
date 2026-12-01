"use server";

/** Restoring what was deleted. */

import { revalidatePath } from "next/cache";
import { fail, logActivity, ok, timedOut } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";

const KINDS = ["companies", "projects", "leads", "appointments", "agencies", "documents", "bulletin_board", "users", "list_clears"];

/**
 * Bring a deleted record back, with whatever went with it (restore_record()).
 * Administrators only: the database refuses anyone else.
 */
export async function restoreRecord(formData) {
  const kind = String(formData.get("kind") ?? "");
  const id = Number(formData.get("id")) || null;
  if (!KINDS.includes(kind) || !id) return fail("Missing record.");
  const supabase = await createClient();
  // A project's cleared list (Dec 2026) comes back as one: every name it took.
  const { data: restored, error } = kind === "list_clears"
    ? await supabase.rpc("restore_list_clear", { p_id: id })
    : await supabase.rpc("restore_record", { p_table: kind, p_id: id });
  if (timedOut(error)) return fail("Restoring this took too long, so nothing was restored. Try again in a minute.");
  if (error) return fail(error);
  if (!restored) return fail("That record is no longer deleted.");
  await logActivity(supabase, "record.restore", { entity: kind, entityId: id, detail: String(formData.get("name") ?? "").slice(0, 200) || null });
  // It may show anywhere again: every page is read afresh.
  revalidatePath("/", "layout");
  return ok({ id });
}
