"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { producerChoices, setAppointmentProducer } from "@/features/appointments/producer-actions";

const EMPTY = { ok: false, data: null, error: null, fieldErrors: null, values: null };

/**
 * Who an appointment is with, and the client's way to change it (Sean, Dec 2026): the name shown, and a pencil that
 * opens a box with the project's contact and its producers to pick from (or another name typed). Cleared, it is the
 * project's contact again.
 */
export default function ProducerPicker({ appointmentId, name }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(name);
  const [choices, setChoices] = useState(null);
  const [value, setValue] = useState("");
  const [state, action, pending] = useActionState(setAppointmentProducer, EMPTY);

  useEffect(() => setShown(name), [name]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    producerChoices(appointmentId).then((r) => {
      if (!live) return;
      if (r?.ok) { setChoices(r.data); setValue(r.data.current ?? r.data.contact ?? ""); }
      else { toast.error(r?.error ?? "The producers couldn't be read."); setOpen(false); }
    });
    return () => { live = false; };
  }, [open, appointmentId]);
  useEffect(() => {
    if (state.ok) { setShown(state.data.name ?? "—"); setOpen(false); toast.success(`Meeting with ${state.data.name ?? "the project's contact"}`); }
    else if (state.error) toast.error(state.error);
  }, [state]);

  const list = `producers-${appointmentId}`;
  return (
    <span className="inline-flex min-w-0 items-center gap-1" data-producer={appointmentId}>
      <span className="min-w-0 break-words" data-producer-name>{shown || "—"}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" size="icon" variant="ghost" className="size-6 shrink-0" aria-label="Change who it's with" title="Change who it's with" data-producer-edit>
            <Pencil className="size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-3">
          {!choices ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</p>
          ) : (
            <form action={action} className="space-y-2" data-producer-form>
              <input type="hidden" name="appointment_id" value={appointmentId} />
              <label className="block text-xs font-semibold" htmlFor={`${list}-input`}>Meeting with</label>
              <Input id={`${list}-input`} name="rep_name" list={list} value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} autoComplete="off" autoFocus data-producer-input />
              <datalist id={list}>{choices.names.map((n) => <option key={n} value={n} />)}</datalist>
              {choices.names.length ? (
                <div className="flex flex-wrap gap-1" data-producer-choices>
                  {choices.names.map((n) => (
                    <button key={n} type="button" onClick={() => setValue(n)} data-producer-choice={n}
                      className={`rounded-full border px-2 py-0.5 text-xs ${value === n ? "border-primary bg-primary/10 text-primary" : "border-[var(--panel-border)] text-muted-foreground hover:text-foreground"}`}>
                      {n}
                    </button>
                  ))}
                </div>
              ) : null}
              <p className="text-[0.7rem] text-muted-foreground">
                Pick one of your producers or type a name. Left blank, it&apos;s {choices.contact ?? "the project's contact"}.
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm" disabled={pending} data-producer-save>{pending ? "Saving…" : "Save"}</Button>
              </div>
            </form>
          )}
        </PopoverContent>
      </Popover>
    </span>
  );
}
