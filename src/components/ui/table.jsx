import { cn } from "@/lib/utils";
import TableHeadFollow from "@/components/ui/table-head-follow";

/**
 * A table in its own scroll, no taller than the screen, so its headings stay in view down a long list (Sean, Nov and
 * Dec 2026: "lock the header row please (and all listed sections with the site if possible)"). A short one is as it
 * was. Not on a phone (a scroll inside the page's is a nuisance there) or in print. Inside a shorter box of its own,
 * that box sets --table-max to its height. When the page scrolls the box up past the top bar, its headings follow it
 * down, under the bar (table-head-follow.jsx; Dec 2026).
 */
/** The box and the header row's classes, for a table laid out by hand (<table>, not <Table>): its headings locked the same. */
export const TABLE_SCROLL = "relative w-full overflow-x-auto md:max-h-[var(--table-max,calc(100svh-5rem))] md:overflow-y-auto print:max-h-none print:overflow-visible";
export const TABLE_HEAD = "relative z-10 bg-card shadow-[0_1px_0_var(--panel-border)] md:sticky md:top-0 print:static print:transform-none";

function Table({ className, ...props }) {
  return (
    <div className={TABLE_SCROLL} data-table-scroll>
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
      <TableHeadFollow />
    </div>
  );
}
function TableHeader({ className, ...props }) {
  return <thead className={cn(TABLE_HEAD, "[&_tr]:border-b [&_tr]:border-[var(--panel-border)]", className)} {...props} />;
}
function TableBody({ className, ...props }) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}
function TableRow({ className, ...props }) {
  return <tr className={cn("border-b border-[var(--panel-border)]", className)} {...props} />;
}
/** Column headings share the tiny wide-tracked treatment used for section labels. */
function TableHead({ className, ...props }) {
  return (
    <th
      data-th
      className={cn(
        "h-10 whitespace-nowrap px-4 text-left align-middle text-[0.66rem] font-bold uppercase tracking-[0.14em] text-muted-foreground",
        className
      )}
      {...props}
    />
  );
}
function TableCell({ className, ...props }) {
  return <td className={cn("px-4 py-3.5 align-middle", className)} {...props} />;
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell };
