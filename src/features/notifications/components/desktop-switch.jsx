"use client";

import { Monitor, Pin, PinOff, Volume2, VolumeX } from "lucide-react";
import { useNotificationSound } from "@/features/notifications/sound";
import { usePopupsStay } from "@/features/notifications/popups";
import { toast } from "sonner";
import { testDesktop, useDesktopNotifications } from "@/features/notifications/desktop";
import { cn } from "@/lib/utils";

const SAYS = {
  ask: "Get new notifications as desktop pop-ups, whether you're in Lighthouse or not, even when it's closed.",
  off: "Desktop notifications are off: new ones pop up inside Lighthouse instead.",
  blocked: "Your browser is blocking desktop notifications. To allow them, click the icon left of the address bar, then Notifications → Allow.",
};

const link = "cursor-pointer text-[0.66rem] font-bold uppercase tracking-[0.1em] text-primary transition-opacity hover:opacity-75";

/**
 * Turn desktop notifications on or off for this browser; turning them on shows one.
 * Nothing at all in a browser that cannot show them.
 */
export default function DesktopSwitch({ className }) {
  const { status, pushing, turnOn, turnOff } = useDesktopNotifications();
  const sound = useNotificationSound();
  const soundRow = (
    <div data-sound-switch={sound.on ? "on" : "off"} className="flex items-start gap-2.5 text-xs text-muted-foreground">
      {sound.on ? <Volume2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden /> : <VolumeX className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
      <span className="min-w-0 flex-1">{sound.on ? "A sound plays for new notifications." : "No sound for new notifications."}</span>
      <button type="button" onClick={() => sound.set(!sound.on)} className={link}>{sound.on ? "Turn off" : "Turn on"}</button>
    </div>
  );
  // Pop-ups kept up until closed (Sean, Nov 2026: they were gone before he had read them).
  const stay = usePopupsStay();
  const stayRow = (
    <div data-stay-switch={stay.on ? "on" : "off"} className="flex items-start gap-2.5 text-xs text-muted-foreground">
      {stay.on ? <Pin className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden /> : <PinOff className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
      <span className="min-w-0 flex-1">{stay.on ? "Pop-ups stay on screen until you close them." : "Pop-ups close on their own after a few seconds."}</span>
      <button type="button" onClick={() => stay.set(!stay.on)} className={link}>{stay.on ? "Let them close" : "Keep them up"}</button>
    </div>
  );
  if (status === "unsupported") return <div className={cn("space-y-2", className)}>{stayRow}{soundRow}</div>;
  const says = status === "on"
    ? pushing ? "Desktop notifications are on, even when Lighthouse is closed." : "Desktop notifications are on while Lighthouse is open."
    : SAYS[status];

  // The one shown on turning them on; one that does not show says so (Oct 2026: every error a notice).
  const test = () => testDesktop() || toast.error("This browser couldn't show a desktop notification.");

  const on = async () => {
    const subscribed = await turnOn();
    if (window.Notification.permission === "granted") {
      test();
      if (!subscribed) toast.warning("Desktop notifications are on, but only while Lighthouse is open: this browser couldn't sign up for them when it's closed.");
    } else if (window.Notification.permission === "denied") toast.error("Your browser blocked desktop notifications.");
  };

  return (
    <div className={cn("space-y-2", className)}>
    <div data-desktop-switch={status} data-push={pushing ? "on" : "off"} className="flex items-start gap-2.5 text-xs text-muted-foreground">
      <Monitor className={cn("mt-0.5 size-3.5 shrink-0", status === "on" && "text-primary")} aria-hidden />
      <span className="min-w-0 flex-1">{says}</span>
      {status === "ask" || status === "off" ? (
        <button type="button" onClick={on} className={link}>Turn on</button>
      ) : status === "on" ? (
        // No Test button (Nov 2026): turning them on shows one, to show they work.
        <button type="button" onClick={turnOff} className={link}>Turn off</button>
      ) : null}
    </div>
    {stayRow}
    {soundRow}
    </div>
  );
}
