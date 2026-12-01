"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eraser, Loader2 } from "lucide-react";
import Link from "@/components/shared/intent-link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clearListCounts, clearProjectList } from "@/features/projects/actions";
import { reach } from "@/lib/reach";

/**
 * Clear list (Sean, Dec 2026): a lead project's list taken off, the project kept with its details, goals and pay,
 * ready for a revised or new list to be imported. The names still to call go; those called and closed out only if
 * ticked; its leads developed and appointments always stay, and calls made and pay earned. Undone as one under
 * Settings › Deleted records. Administrators, on a DB dev project.
 */
export default function ClearList({ project }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState(null);
  const [withClosed, setWithClosed] = useState(false);
  const [pending, start] = useTransition();

  const openDialog = () => {
    setOpen(true);
    setCounts(null);
    setWithClosed(false);
    start(async () => {
      const r = await reach(() => clearListCounts(project.id));
      if (r.ok) setCounts(r.data);
      else toast.error(r.error);
    });
  };
  const taking = counts ? counts.stillToCall + (withClosed ? counts.closedOut : 0) : 0;
  const go = () =>
    start(async () => {
      const f = new FormData();
      f.set("project_id", String(project.id));
      if (withClosed) f.set("with_closed", "1");
      const r = await reach(() => clearProjectList(f));
      if (!r.ok) return toast.error(r.error);
      toast.success(`${r.data.names.toLocaleString()} name${r.data.names === 1 ? "" : "s"} cleared from ${project.name}`);
      setOpen(false);
      router.refresh();
    });
  const n = (v) => v.toLocaleString();

  return (
    <>
      <Button size="sm" variant="outline" onClick={openDialog} data-clear-list-open><Eraser /> Clear list</Button>
      <Dialog open={open} onOpenChange={(o) => (o || !pending) && setOpen(o)}>
        <DialogContent className="max-w-md" data-clear-list>
          <DialogHeader>
            <DialogTitle>Clear {project.name}&apos;s list?</DialogTitle>
            <DialogDescription>
              The project stays as it is (its details, goals, pay and reps), ready for you to import a new list.
            </DialogDescription>
          </DialogHeader>
          {counts ? (
            <div className="space-y-3 text-sm">
              <p data-clear-still>
                <strong className="tabular-nums">{n(counts.stillToCall)}</strong> name{counts.stillToCall === 1 ? "" : "s"} still to call come off.
              </p>
              {counts.closedOut ? (
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={withClosed} onChange={(e) => setWithClosed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" data-clear-closed />
                  <span>
                    Also the <strong className="tabular-nums">{n(counts.closedOut)}</strong> name{counts.closedOut === 1 ? "" : "s"} already called and closed out
                    <span className="block text-xs text-muted-foreground">Leave them to keep their results, so the new list skips them as already on the project.</span>
                  </span>
                </label>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Leads developed and appointments stay, here and on the appointment project, and so do calls made and pay earned.
                Nothing is erased: bring it all back under Settings › Deleted records.
              </p>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Counting the names…</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            {counts && !taking ? (
              <Button asChild><Link href="/imports">Import a list</Link></Button>
            ) : (
              <Button variant="destructive" disabled={!counts || !taking || pending} onClick={go} data-clear-go>
                {pending && counts ? <Loader2 className="animate-spin" /> : <Eraser />}
                {pending && counts ? "Clearing…" : `Clear ${n(taking)} name${taking === 1 ? "" : "s"}`}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
