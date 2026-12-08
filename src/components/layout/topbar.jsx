import MobileNav from "@/components/layout/mobile-nav";
import ThemeToggle from "@/components/layout/theme-toggle";
import TopbarFrame from "@/components/layout/topbar-frame";
import GlobalSearch from "@/features/search/components/global-search";
import NotificationBell from "@/features/notifications/components/notification-bell";
import TopbarChat from "@/components/layout/topbar-chat";
import { ScreenName } from "@/components/layout/screen-trail";

/**
 * The top of every page (client, Nov 2026): what the page shows on the left (`sub`, with `tag` over it,
 * the dashboard's "Signature Marketing · Lighthouse Platform"), its title in the middle on a tab that
 * hangs below the bar, and search, the phone (staff), the chat, the theme and notifications on the right (the phone and the chat by the
 * menu on a phone); `aside` beside what the page
 * shows (the lead sheet's Weather button). Its shape: topbar-frame.jsx. `name` what the page's back links elsewhere
 * call it ("Back to …"): its title unless given (a client's page, the client's name).
 */
export default function Topbar({ title, sub, tag, aside = null, name = null }) {
  const called = name ?? (typeof title === "string" ? title : null);
  return (
    <>
    <ScreenName name={called} />
    <TopbarFrame
      data-topbar
      left={
        <>
          <MobileNav />
          <TopbarChat place="left" />
          {tag || sub ? (
            <div className="hidden min-w-0 sm:block">
              {tag ? <div data-topbar-tag className="eyebrow eyebrow-accent truncate">{tag}</div> : null}
              {sub ? <p data-topbar-sub className="truncate text-xs text-muted-foreground">{sub}</p> : null}
            </div>
          ) : null}
          {aside ? <div className="hidden shrink-0 items-center gap-2 sm:flex" data-topbar-aside>{aside}</div> : null}
        </>
      }
      title={<h1 data-topbar-title className="max-w-[30vw] truncate text-sm font-bold uppercase tracking-[0.16em] sm:max-w-[32rem]">{title}</h1>}
      right={
        <>
          <GlobalSearch />
          <span className="hidden items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/8 px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-emerald-400 sm:inline-flex">
            <span className="size-1.5 rounded-full bg-emerald-400 animate-lighthouse-pulse" />
            Live
          </span>
          <TopbarChat place="right" />
          <ThemeToggle />
          <NotificationBell />
        </>
      }
    />
    </>
  );
}
