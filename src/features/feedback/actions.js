"use server";

/**
 * Client feedback (Sean, Dec 2026): a client rates us and says why; administrators work through it and pick the
 * ones for the website (only those the client allowed to be shared).
 */

import { revalidatePath } from "next/cache";
import { currentAppUser, fail, idFrom, n, ok, s } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";

const MAX_COMMENT = 2000;

export async function submitFeedback(prevState, formData) {
  const rating = n(formData, "rating");
  const natureId = idFrom(formData, "nature_id");
  const content = s(formData, "content");
  const values = { rating: rating ? String(rating) : "", nature_id: natureId ? String(natureId) : "", content: content ?? "",
    share_ok: formData.get("share_ok") === "on" };
  const fieldErrors = {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fieldErrors.rating = "Choose 1 to 5 stars.";
  if (!natureId) fieldErrors.nature_id = "Choose what it's about.";
  if (content && content.length > MAX_COMMENT) fieldErrors.content = `At most ${MAX_COMMENT} characters.`;
  if (Object.keys(fieldErrors).length) return fail("Check the highlighted fields.", fieldErrors, values);

  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (!me) return fail("Sign in again to send feedback.");

  // The database fills in whose it is (their account and company), Open and now.
  const { error } = await supabase.from("feedback").insert({
    user_id: me.id,
    nature_id: natureId,
    rating,
    content,
    share_ok: values.share_ok,
  });
  if (error) return fail(error, null, values);

  revalidatePath("/feedback");
  return ok();
}

export async function setFeedbackStatus(formData) {
  const id = idFrom(formData);
  const statusId = idFrom(formData, "fb_status_id");
  if (!id || !statusId) return fail("Missing feedback or status.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("feedback").update({ fb_status_id: statusId }).eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("That feedback couldn't be changed.");
  revalidatePath("/feedback");
  return ok({ id });
}

/** An administrator's pick for the website: only feedback the client allowed to be shared. */
export async function setFeedbackFeatured(formData) {
  const id = idFrom(formData);
  if (!id) return fail("Missing feedback.");
  const featured = formData.get("featured") === "true";
  const supabase = await createClient();
  let query = supabase.from("feedback").update({ featured }).eq("id", id);
  if (featured) query = query.eq("share_ok", true);
  const { data, error } = await query.select("id");
  if (error) return fail(error);
  if (!data?.length) return fail(featured ? "The client didn't allow this one to be shared." : "That feedback couldn't be changed.");
  revalidatePath("/feedback");
  return ok({ id });
}
