"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Select } from "@/components/ui/field";
import ToggleSwitch from "@/components/shared/toggle-switch";
import { reach } from "@/lib/reach";
import { setFeedbackFeatured, setFeedbackStatus } from "@/features/feedback/actions";

/** An administrator's controls on one piece of feedback: where it stands, and whether it goes on the website. */
export default function FeedbackAdminControls({ id, statusId, statuses, shareOk, featured }) {
  const [status, setStatus] = useState(String(statusId ?? ""));
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function change(e) {
    const next = e.target.value;
    const was = status;
    setStatus(next);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", String(id));
      fd.set("fb_status_id", next);
      const res = await reach(() => setFeedbackStatus(fd));
      if (res?.ok === false) {
        setStatus(was);
        toast.error(res.error ?? "Could not change the status.");
      } else router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Select value={status} onChange={change} disabled={pending} aria-label="Status" className="w-36" data-feedback-status={id}>
        {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      {shareOk ? (
        <span className="flex items-center gap-2 text-xs text-muted-foreground" data-feedback-featured={id}>
          <ToggleSwitch defaultChecked={featured} id={id} field="featured" action={setFeedbackFeatured} name="Website pick" />
          Website pick
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">Not OK to share</span>
      )}
    </div>
  );
}
