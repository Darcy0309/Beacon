"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDialogOpen } from "@/components/shared/row-edit-context";
import { signInAs } from "@/features/users/view-as-actions";
import { reach } from "@/lib/reach";

/**
 * "Sign in as" from a user's row menu (Sean, Dec 2026, from Mike): an administrator sees Lighthouse as they do,
 * without their password; the banner at the bottom takes them back (lib/server/view-as.js).
 */
export default function SignInAsForm({ user }) {
  const [open, setOpen, , onCloseAutoFocus] = useDialogOpen();
  const [pending, start] = useTransition();

  const go = () =>
    start(async () => {
      // On success the server takes this browser to their dashboard; only a refusal comes back.
      const result = await reach(() => signInAs(user.id));
      if (result && !result.ok) toast.error(result.error ?? "That didn't work. Try again.");
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md" onCloseAutoFocus={onCloseAutoFocus} data-sign-in-as-dialog>
        <DialogHeader>
          <DialogTitle>Sign in as {user.name}?</DialogTitle>
          <DialogDescription>
            You&apos;ll see Lighthouse exactly as they do, in this browser, without their password. Their password and
            their own sign-ins stay as they are. Anything you change is saved as them, and your signing in is logged.
            Use <b>Back to my account</b> at the bottom of the screen when you&apos;re done.
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          While you&apos;re in their account their notifications stay unread, the phone is off, and no time worked is counted for them.
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" onClick={go} disabled={pending} data-sign-in-as-go><LogIn /> {pending ? "Signing in…" : "Sign in as them"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
