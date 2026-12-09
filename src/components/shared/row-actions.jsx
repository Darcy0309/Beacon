"use client";

import { useRef, useState, useTransition } from "react";
import Link from "@/components/shared/intent-link";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Eye, Pencil, Trash2, KeyRound, Loader2, MailPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { RowEditContext } from "@/components/shared/row-edit-context";
import { reach } from "@/lib/reach";

// A delete sets a flag (migration 20261104100000): the record is hidden, not erased.
const DEFAULT_WARNING = "It is taken out of Lighthouse for everyone. Nothing is erased: an administrator can restore it under Settings › Deleted records.";

/**
 * The ⋯ menu on a table row. Every item does what it says or is not shown:
 *   href              — "Open" links to the record's page
 *   edit              — a record form element (e.g. <UserForm user={…} />);
 *                       "Edit" opens it through RowEditContext
 *   onDelete          — a server action taking FormData with `id`; "Delete"
 *                       asks first, then runs it
 *   warning           — what the delete confirmation says will happen
 *   deleteOption      — a choice in the delete confirmation, sent with it
 *                       when ticked: { name, label, hint } (a lead project's
 *                       names sent on; Sean, Nov 2026)
 *   deletedHref       — where to go once it is deleted (its own page, gone)
 *   onResetTwoFactor  — a server action taking FormData with `id`
 *   onResendInvite    — a server action taking FormData with `id`
 *   forms             — more dialogs, each opened by its own item, as `edit`
 *                       is: [{ key, label, icon, element }], `icon` an element
 *                       (<KeyRound />): a server page cannot pass a component
 */
export default function RowActions({
  name = "record", href, id, edit, onDelete, warning = DEFAULT_WARNING, deleteOption = null, deletedHref = null, onResetTwoFactor, onResendInvite, inviteSent = true, forms = [],
}) {
  const [ticked, setTicked] = useState(false);
  const router = useRouter();
  const triggerRef = useRef(null);
  const [editOpen, setEditOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(null); // the key of the open extra form
  const [confirm, setConfirm] = useState(null); // 'delete' | 'reset' | null
  const [pending, startTransition] = useTransition();
  // One setter per extra form, kept across renders: a form's "saved" effect
  // depends on it, and a new one each render re-ran that effect, so its
  // toast came back on every re-render (Sean's temporary password, Dec 2026).
  const formSetters = useRef(new Map());
  const setterFor = (key) => {
    if (!formSetters.current.has(key)) formSetters.current.set(key, (o) => setFormOpen(o ? key : null));
    return formSetters.current.get(key);
  };

  // Dialogs opened from a menu item have no trigger of their own, so on
  // close Radix would drop focus on <body>. Send it back to the ⋯ button,
  // where keyboard and screen-reader users left off.
  const returnFocus = (event) => {
    event.preventDefault();
    triggerRef.current?.focus();
  };

  const run = (action, done) =>
    startTransition(async () => {
      const f = new FormData();
      f.set("id", String(id));
      if (action === onDelete && deleteOption && ticked) f.set(deleteOption.name, "1");
      // A call that never gets there (offline) comes back failed too, and says so (Oct 2026).
      const result = await reach(() => action(f));
      if (result?.ok) {
        toast.success(typeof done === "function" ? done(result) : done);
        setConfirm(null);
        if (action === onDelete && deletedHref) router.push(deletedHref);
        else router.refresh();
      } else {
        toast.error(result?.error ?? "That didn't work. Try again.");
      }
    });

  const hasMenu = href || edit || onDelete || onResetTwoFactor || onResendInvite || forms.length;
  if (!hasMenu) return null;

  return (
    <>
      {/* Non-modal: a modal menu closing while its item opens a dialog can
          leave the page's pointer lock behind, and nothing is clickable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel className="max-w-48 truncate">{name}</DropdownMenuLabel>
          {href ? (
            <DropdownMenuItem asChild>
              <Link href={href}><Eye /> Open</Link>
            </DropdownMenuItem>
          ) : null}
          {edit ? (
            <DropdownMenuItem onSelect={() => setEditOpen(true)}><Pencil /> Edit</DropdownMenuItem>
          ) : null}
          {onResendInvite ? (
            <DropdownMenuItem
              disabled={pending}
              onSelect={() => run(onResendInvite, inviteSent ? `Invitation sent again to ${name}` : `Invitation sent to ${name}`)}
              data-send-invitation={inviteSent ? "again" : "first"}
            >
              <MailPlus /> {inviteSent ? "Resend invitation" : "Send invitation"}
            </DropdownMenuItem>
          ) : null}
          {forms.map((f) => (
            <DropdownMenuItem key={f.key} onSelect={() => setFormOpen(f.key)}>{f.icon ?? null} {f.label}</DropdownMenuItem>
          ))}
          {onResetTwoFactor ? (
            <DropdownMenuItem onSelect={() => setConfirm("reset")}><KeyRound /> Reset two-factor</DropdownMenuItem>
          ) : null}
          {onDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("delete")}><Trash2 /> Delete</DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {edit ? (
        <RowEditContext.Provider value={{ open: editOpen, setOpen: setEditOpen, returnFocus }}>
          {edit}
        </RowEditContext.Provider>
      ) : null}
      {forms.map((f) => (
        <RowEditContext.Provider key={f.key} value={{ open: formOpen === f.key, setOpen: setterFor(f.key), returnFocus }}>
          {f.element}
        </RowEditContext.Provider>
      ))}

      <Dialog open={confirm !== null} onOpenChange={(o) => { if (!o && !pending) { setConfirm(null); setTicked(false); } }}>
        <DialogContent className="max-w-md" onCloseAutoFocus={returnFocus}>
          <DialogHeader>
            <DialogTitle>{confirm === "reset" ? `Reset two-factor for ${name}?` : `Delete ${name}?`}</DialogTitle>
            <DialogDescription>
              {confirm === "reset"
                ? "Their authenticator will be removed. They can sign in with their password alone and set up a new one under My Security."
                : warning}
            </DialogDescription>
          </DialogHeader>
          {confirm === "delete" && deleteOption ? (
            <label className="flex items-start gap-2.5 rounded-md border border-[var(--panel-border)] p-3 text-sm" data-delete-option={deleteOption.name}>
              <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} disabled={pending}
                className="mt-0.5 size-4 shrink-0 accent-[var(--destructive)]" />
              <span>
                <span className="font-medium">{deleteOption.label}</span>
                {deleteOption.hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{deleteOption.hint}</span> : null}
              </span>
            </label>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirm(null)} disabled={pending}>Cancel</Button>
            <Button
              type="button"
              variant={confirm === "reset" ? "default" : "destructive"}
              disabled={pending}
              onClick={() =>
                confirm === "reset"
                  ? run(onResetTwoFactor, `Two-factor reset for ${name}`)
                  : run(onDelete, (r) => `Deleted ${name}${r?.data?.sent ? `, and the ${r.data.sent.toLocaleString()} name${r.data.sent === 1 ? "" : "s"} it sent on` : ""}`)
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : confirm === "reset" ? <KeyRound /> : <Trash2 />}
              {pending ? "Working…" : confirm === "reset" ? "Reset" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
