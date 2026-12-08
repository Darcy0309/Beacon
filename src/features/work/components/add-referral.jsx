"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/shared/intent-link";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import StampedTextarea from "@/components/shared/stamped-textarea";
import { Field, formHelpers } from "@/components/ui/field";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import PhoneInput from "@/components/shared/phone-input";
import PlaceFields from "@/features/leads/components/place-fields";
import { addReferral } from "@/features/leads/actions";

const EMPTY = { ok: false, data: null, error: null, fieldErrors: null, values: null };

/**
 * Add a referral (Sean, Dec 2026): a business a prospect passed on, added by the manager to the project they are
 * calling. It goes on their own call list there, and its lead sheet opens to work it: saving Lead pays them and
 * bills the client, as for any name. Turned away when the client already has it, or took it off their list.
 */
export default function AddReferral({ projectId, projectName, appointments = false }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" data-add-referral><UserPlus /> Add a referral</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl overflow-y-hidden">
        <DialogHeader>
          <DialogTitle>Add a referral</DialogTitle>
          <ReferralIntro projectName={projectName} appointments={appointments} />
        </DialogHeader>
        <ReferralForm projectId={projectId} onCancel={() => setOpen(false)} onAdded={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** What adding one does, for the project it goes to. */
export function ReferralIntro({ projectName, appointments = false }) {
  return (
    <p className="text-sm text-muted-foreground">
      A business someone passed on to you, added to {projectName} on your list.{" "}
      {appointments ? "Set the appointment on it as you would for any name" : "Save Lead on it as you would any name"}: you&apos;re paid for it, and the client is billed.
    </p>
  );
}

/**
 * The referral's details, added to `projectId` on the adder's own list; its lead sheet opens once it is. In the
 * call list's dialog, and on Workspace › Add a Referral (Sean, Dec 2026) under the project picked there.
 */
export function ReferralForm({ projectId, onCancel, onAdded, scroll = true }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(addReferral, EMPTY);
  const { fe, invalid, dv } = formHelpers(state, null);

  useEffect(() => {
    if (state?.ok) {
      toast.success("Referral added to your list");
      onAdded?.();
      router.push(`/leads/${state.data.id}?project=${state.data.projectId}`);
    }
  }, [state, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const already = !state?.ok && state?.data?.leadId;
  const Foot = scroll ? DialogFooter : "div";

  return (
    <form action={formAction} noValidate className="flex min-h-0 flex-1 flex-col gap-4" data-referral-form>
      <input type="hidden" name="project_id" value={projectId} />

      {state?.error && !state?.ok ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive" data-referral-error>
          {state.error}
          {already ? <> <Link href={`/leads/${already}`} className="underline underline-offset-2">Open it</Link></> : null}
        </p>
      ) : null}

      <div className={scroll ? "-mr-1 grid min-h-0 grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
        <Field label="Company name" required error={fe("company_name")} className="sm:col-span-2">
          <Input name="company_name" defaultValue={dv("company_name")} maxLength={120} required aria-invalid={invalid("company_name")} autoFocus />
        </Field>
        <Field label="Contact" error={fe("contact_name")}>
          <Input name="contact_name" defaultValue={dv("contact_name")} maxLength={80} aria-invalid={invalid("contact_name")} />
        </Field>
        <Field label="Contact title" error={fe("contact_title")}>
          <Input name="contact_title" defaultValue={dv("contact_title")} maxLength={60} aria-invalid={invalid("contact_title")} />
        </Field>
        <Field label="Business phone" error={fe("phone")} hint="Add an extension as x203">
          <PhoneInput name="phone" defaultValue={dv("phone") ?? ""} invalid={invalid("phone")} />
        </Field>
        <Field label="Contact Mobile" error={fe("contact_mobile")}>
          <PhoneInput name="contact_mobile" defaultValue={dv("contact_mobile") ?? ""} invalid={invalid("contact_mobile")} />
        </Field>
        <Field label="Contact Email" error={fe("email")} className="sm:col-span-2">
          <Input name="email" type="email" inputMode="email" defaultValue={dv("email")} maxLength={120} aria-invalid={invalid("email")} />
        </Field>
        <Field label="Street address" error={fe("address")} className="sm:col-span-2">
          <Input name="address" defaultValue={dv("address")} maxLength={120} aria-invalid={invalid("address")} />
        </Field>
        <PlaceFields fe={fe} invalid={invalid} dv={dv} />
        <Field label="Internal notes" error={fe("internal_notes")} className="sm:col-span-2" hint="Who referred them, and anything they said. Administrators and managers only">
          <StampedTextarea name="internal_notes" rows={3} defaultValue={dv("internal_notes")} maxLength={5000} aria-invalid={invalid("internal_notes")} />
        </Field>
      </div>

      {/* In the dialog its footer stays in view; on the page, at the form's end. */}
      <Foot className={scroll ? undefined : "flex flex-wrap items-center justify-end gap-2"}>
        {onCancel ? <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button> : null}
        <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add to my list"}</Button>
      </Foot>
    </form>
  );
}
