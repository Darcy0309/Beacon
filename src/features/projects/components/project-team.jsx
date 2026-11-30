"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "@/components/shared/intent-link";
import { toast } from "sonner";
import { Loader2, Search, Shuffle, UserMinus, UserPlus, Users } from "lucide-react";
import SectionHeader from "@/components/shared/section-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { redistributeProject, setProjectRep, setProjectReps } from "@/features/projects/actions";
import { reach } from "@/lib/reach";

const form = (entries) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, String(v));
  return f;
};

/**
 * The reps on a project: what each has left to call and what they have done
 * today and this month. Administrators and account managers can put
 * someone on the project or take them off; either way the names still to
 * call are shared out evenly again (set_project_rep()). Several at once
 * (Sean, Nov 2026, as the old system's AE Assignment): Choose reps ticks
 * everyone to have on it, saved in one go (set_project_reps()).
 */
export default function ProjectTeam({ projectId, team, staff, canManage, canOpenLists, unassigned, namesLeft }) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(null); // what is running: "add", "share" or a rep's id
  const [confirming, setConfirming] = useState(null);
  const [choosing, setChoosing] = useState(false);

  const run = (key, action, data, success) => {
    setBusy(key);
    startTransition(async () => {
      const res = await reach(() => action(form(data)));
      setBusy(null);
      setConfirming(null);
      if (!res?.ok) {
        toast.error(res?.error ?? "That did not work. Try again.");
        return;
      }
      toast.success(success, { description: res.data?.message });
    });
  };

  // Choose reps saved: everyone ticked on the project, everyone unticked off it, in one go.
  const saveChoice = (picked) => {
    const add = [...picked].filter((id) => !team.some((r) => r.id === id));
    const remove = team.filter((r) => !picked.has(r.id)).map((r) => r.id);
    if (!add.length && !remove.length) {
      setChoosing(false);
      return;
    }
    const f = new FormData();
    f.set("project_id", String(projectId));
    for (const id of add) f.append("add", String(id));
    for (const id of remove) f.append("remove", String(id));
    setBusy("add");
    startTransition(async () => {
      const res = await reach(() => setProjectReps(f));
      setBusy(null);
      if (!res?.ok) {
        toast.error(res?.error ?? "That did not work. Try again.");
        return;
      }
      setChoosing(false);
      const said = [add.length ? `${add.length} added` : null, remove.length ? `${remove.length} taken off` : null].filter(Boolean).join(", ");
      toast.success(`Reps saved: ${said}`, { description: res.data?.message });
    });
  };

  return (
    <Card>
      <SectionHeader
        label="Reps on this Project"
        icon={Users}
        action={
          canManage && team.length ? (
            <Button size="sm" variant="outline" disabled={pending}
              onClick={() => run("share", redistributeProject, { project_id: projectId }, "Names shared out evenly")}>
              {busy === "share" ? <Loader2 className="animate-spin" /> : <Shuffle />} Share names evenly
            </Button>
          ) : null
        }
      />

      {team.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rep</TableHead>
              <TableHead className="text-right">Names left</TableHead>
              <TableHead className="text-right">Leads held</TableHead>
              <TableHead className="text-right">Calls today</TableHead>
              <TableHead className="text-right">Calls this month</TableHead>
              <TableHead className="text-right">Appts this month</TableHead>
              <TableHead>Last worked</TableHead>
              {canManage || canOpenLists ? <TableHead className="text-right">Action</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {team.map((r) => (
              <TableRow key={r.id} data-rep={r.id}>
                <TableCell>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs capitalize text-muted-foreground">{r.role}{r.active ? "" : " · not active"}</div>
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{r.namesLeft.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{r.leadsHeld.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{r.callsToday.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{r.callsMonth.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{r.apptsMonth.toLocaleString()}</TableCell>
                <TableCell className="text-muted-foreground">{r.lastWorked}</TableCell>
                {canManage || canOpenLists ? (
                  <TableCell className="text-right">
                    {confirming === r.id ? (
                      <span className="inline-flex flex-wrap items-center justify-end gap-2">
                        <span className="text-xs text-muted-foreground">
                          {r.namesLeft ? `Their ${r.namesLeft.toLocaleString()} names go to the others.` : "Take them off?"}
                        </span>
                        <Button size="sm" variant="destructive" disabled={pending}
                          onClick={() => run(r.id, setProjectRep, { project_id: projectId, user_id: r.id, on: 0 }, `${r.name} is off this project`)}>
                          {busy === r.id ? <Loader2 className="animate-spin" /> : null} Remove
                        </Button>
                        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(null)}>Keep</Button>
                      </span>
                    ) : (
                      <span className="inline-flex items-center justify-end gap-1">
                        {canOpenLists ? (
                          <Button asChild size="sm" variant="ghost">
                            <Link href={`/work/${projectId}?rep=${r.id}`}>Open list</Link>
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(r.id)}
                            aria-label={`Take ${r.name} off this project`} title="Take off this project">
                            <UserMinus />
                          </Button>
                        ) : null}
                      </span>
                    )}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          Nobody works this project yet{namesLeft ? `, so its ${namesLeft.toLocaleString()} names to call are waiting` : ""}.
        </p>
      )}

      {canManage ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--panel-border)] px-5 py-3">
          <Button size="sm" disabled={pending} onClick={() => setChoosing(true)} data-choose-reps>
            {busy === "add" ? <Loader2 className="animate-spin" /> : <UserPlus />} Choose reps
          </Button>
          <p className="text-xs text-muted-foreground">
            Tick everyone to have on this project and save once: the {namesLeft.toLocaleString()} names still to call are shared out evenly between them.
            {unassigned ? ` ${unassigned.toLocaleString()} are waiting for a rep.` : ""}
          </p>
        </div>
      ) : null}
      {canManage ? (
        <ChooseReps open={choosing} onOpenChange={(o) => !pending && setChoosing(o)} staff={staff} team={team} namesLeft={namesLeft}
          saving={pending && busy === "add"} onSave={saveChoice} />
      ) : null}
    </Card>
  );
}

const ROLE_ORDER = { Manager: 0, Administrator: 1, Agent: 2 };

/**
 * Choose reps (Sean, Nov 2026: "select multiple people… and just do it one time"): every active staff member to
 * tick, those on the project now ticked (with the names they have left), found by name; Save puts the ticked on and
 * the unticked off together, and shares the names out once.
 *   staff  [{ id, name, role }] (active staff); team: the reps on it now [{ id, name, role, namesLeft, active }]
 */
function ChooseReps({ open, onOpenChange, staff, team, namesLeft, saving, onSave }) {
  const [picked, setPicked] = useState(() => new Set(team.map((r) => r.id)));
  const [q, setQ] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  // Each time it opens: as the project has it now.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicked(new Set(team.map((r) => r.id)));
      setQ("");
    }
  }
  // Everyone to choose from: active staff, and anyone on it now who isn't (an inactive account, to take off).
  const people = useMemo(() => {
    const byId = new Map(staff.map((s) => [s.id, { id: s.id, name: s.name, role: s.role }]));
    const label = { admin: "Administrator", manager: "Manager", agent: "Agent" };
    for (const r of team) if (!byId.has(r.id)) byId.set(r.id, { id: r.id, name: r.name, role: label[r.role] ?? r.role, inactive: true });
    return [...byId.values()].sort((a, b) => (ROLE_ORDER[a.role] ?? 3) - (ROLE_ORDER[b.role] ?? 3) || a.name.localeCompare(b.name));
  }, [staff, team]);
  const left = new Map(team.map((r) => [r.id, r.namesLeft]));
  const shown = people.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const adding = [...picked].filter((id) => !left.has(id)).length;
  const removing = team.filter((r) => !picked.has(r.id));
  const toggle = (id) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const setAll = (role, on) => setPicked((prev) => {
    const next = new Set(prev);
    for (const p of shown) if (!role || p.role === role) (on ? next.add(p.id) : next.delete(p.id));
    return next;
  });
  const after = picked.size;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-choose-reps-dialog>
        <DialogHeader>
          <DialogTitle>Choose reps</DialogTitle>
          <DialogDescription>Tick everyone to have on this project, then save once.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name…" aria-label="Search staff" className="h-8 pl-8" data-choose-reps-search />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setAll("Manager", true)} data-choose-managers>All managers</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAll(null, false)}>Clear</Button>
        </div>
        <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-[var(--panel-border)]" role="group" aria-label="Staff">
          {shown.map((p) => {
            const on = picked.has(p.id);
            return (
              <label key={p.id} className="flex cursor-pointer items-center gap-3 border-b border-[var(--panel-border)] px-3 py-2 text-sm last:border-0 hover:bg-muted/40" data-rep-choice={p.id}>
                <input type="checkbox" checked={on} onChange={() => toggle(p.id)} className="size-4 accent-[var(--primary)]" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{p.name}</span>
                  <span className="ml-1.5 text-xs text-muted-foreground">{p.role}{p.inactive ? " · not active" : ""}</span>
                </span>
                {left.has(p.id) ? <span className="text-xs tabular-nums text-muted-foreground" title="Names they have left to call here">{left.get(p.id).toLocaleString()} left</span> : null}
              </label>
            );
          })}
          {shown.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nobody by that name.</p> : null}
        </div>
        <p className="text-xs text-muted-foreground" data-choose-reps-summary>
          {after ? `${after} on this project after saving` : "Nobody on this project after saving"}
          {adding || removing.length ? ` (${[adding ? `${adding} added` : null, removing.length ? `${removing.length} taken off` : null].filter(Boolean).join(", ")})` : ""}
          {after ? `: about ${Math.floor(namesLeft / after).toLocaleString()} names each.` : `: its ${namesLeft.toLocaleString()} names wait for a rep.`}
          {removing.some((r) => r.namesLeft) ? " The names of those taken off go to the others." : ""}
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={() => onSave(picked)} disabled={saving || (!adding && !removing.length)} data-choose-reps-save>
            {saving ? <Loader2 className="animate-spin" /> : null} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
