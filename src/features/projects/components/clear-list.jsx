"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eraser, Loader2, TriangleAlert } from "lucide-react";
import Link from "@/components/shared/intent-link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clearApptList, clearApptListCounts, clearListCounts, clearProjectList } from "@/features/projects/actions";
import { reach } from "@/lib/reach";

/**
 * Clear list (Sean, Dec 2026): a lead project's list taken off, the project kept with its details, goals and pay,
 * ready for a revised or new list to be imported. The names still to call go; those called and closed out only if
 * ticked; its leads developed and appointments always stay, and calls made and pay earned. Undone as one under
 * Settings › Deleted records. Administrators, on a DB dev project.
 */
export default function ClearList({ project, appointments = false }) {
  if (appointments) return <ClearApptList project={project} />;
  return <ClearLeadList project={project} />;
}

function ClearLeadList({ project }) {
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

/**
 * An appointment project's list cleared (Sean, Dec 2026: "with warning that it will remove all leads from all tied
 * projects"): every name and appointment on it and on each DB dev project tied to it, whatever its result, so a wrong
 * import is undone whole and imported again; the projects stay. Named one by one before it goes, and ticked to
 * say so. Undone as one under Settings › Deleted records.
 */
function ClearApptList({ project }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState(null);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const n = (v) => v.toLocaleString();

  const openDialog = () => {
    setOpen(true);
    setCounts(null);
    setSure(false);
    start(async () => {
      const r = await reach(() => clearApptListCounts(project.id));
      if (r.ok) setCounts(r.data);
      else toast.error(r.error);
    });
  };
  const go = () =>
    start(async () => {
      const f = new FormData();
      f.set("project_id", String(project.id));
      const r = await reach(() => clearApptList(f));
      if (!r.ok) return toast.error(r.error);
      toast.success(`${n(r.data.names)} name${r.data.names === 1 ? "" : "s"} cleared from ${project.name} and the projects tied to it`);
      setOpen(false);
      router.refresh();
    });
  const tied = counts ? counts.projects.length - 1 : 0;

  return (
    <>
      <Button size="sm" variant="outline" onClick={openDialog} data-clear-list-open><Eraser /> Clear list</Button>
      <Dialog open={open} onOpenChange={(o) => (o || !pending) && setOpen(o)}>
        <DialogContent className="max-w-md" data-clear-list data-clear-appt>
          <DialogHeader>
            <DialogTitle>Clear {project.name}&apos;s list?</DialogTitle>
            <DialogDescription>
              The projects stay as they are (details, goals, pay and reps), ready for you to import the list again.
            </DialogDescription>
          </DialogHeader>
          {counts ? (
            <div className="space-y-3 text-sm">
              <p className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 font-medium text-destructive" role="alert" data-clear-warning>
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span>
                  This takes off every name and appointment on {project.name}
                  {tied ? ` and on the ${tied === 1 ? "project" : `${tied} projects`} tied to it` : ""}: leads developed and appointments set too, not only the names still to call.
                </span>
              </p>
              <ul className="divide-y divide-[var(--panel-border)] rounded-md border border-[var(--panel-border)]" data-clear-projects>
                {counts.projects.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                    <span className="min-w-0 truncate">{p.name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{n(p.names)} name{p.names === 1 ? "" : "s"}</span>
                  </li>
                ))}
              </ul>
              <p data-clear-total>
                <strong className="tabular-nums">{n(counts.names)}</strong> name{counts.names === 1 ? "" : "s"} and{" "}
                <strong className="tabular-nums">{n(counts.appointments)}</strong> appointment{counts.appointments === 1 ? "" : "s"} come off.
              </p>
              {counts.names || counts.appointments ? (
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 size-4 accent-[var(--destructive)]" data-clear-sure />
                  <span>I understand every project listed above loses its names</span>
                </label>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Calls made and pay earned stay. Nothing is erased: bring it all back under Settings › Deleted records.
              </p>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Counting the names…</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            {counts && !counts.names && !counts.appointments ? (
              <Button asChild><Link href="/imports">Import a list</Link></Button>
            ) : (
              <Button variant="destructive" disabled={!counts || !sure || pending} onClick={go} data-clear-go>
                {pending && counts ? <Loader2 className="animate-spin" /> : <Eraser />}
                {pending && counts ? "Clearing…" : `Clear ${counts ? n(counts.names) : ""} name${counts?.names === 1 ? "" : "s"}`}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
