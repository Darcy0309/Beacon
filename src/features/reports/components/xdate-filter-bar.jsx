import ParamMulti from "@/components/shared/param-multi";
import ParamSelect from "@/components/shared/param-select";
import { ALL_MONTHS, ALL_TYPES, MONTH_SHORT, PROJECT_TYPES } from "@/lib/pipeline";

// Appts first: where the report starts (Sean, Dec 2026).
const TYPE_ORDER = ["APPT", "DBDV"];

const MONTH_OPTIONS = MONTH_SHORT.map((m, i) => ({ value: String(i + 1), label: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][i] }));

/**
 * X-Dates by Month's and the Pipeline Report's filters (Sean, Oct 2026), all
 * in the address: client, its Sales Rep, DB dev or appointment projects,
 * projects and managers (several of each, "All" at the top) and the renewal
 * months (several, as on Lead Explorer). A change starts the names' list over.
 *
 *   filters   readXdateFilters()
 *   options   { companies, projects: [{ id, name, company_id, type }], reps, managers }
 *   showClient   the client and Sales Rep pickers (not for a client's own view)
 *   showType     the Appts / DB Dev / both picker (Appts to begin with; Sean, Dec 2026)
 *   rep          { value, me }: the Sales Rep as chosen, with "All" a choice of its own and the signed-in one marked (X-Dates
 *                by Month, which starts on theirs; Sean, Dec 2026); without, "All" is no choice
 *   statuses     [{ id, name }]: a Status picker (filters.status: an id or "all"; X-Dates by Month, Active to begin with)
 */
export default function XdateFilterBar({ filters, options, showClient = true, showManagers = true, showType = true, rep = null, statuses = null }) {
  const clears = ["page", "month", "bucket"];
  const projects = options.projects.filter((p) => (!filters.companyId || p.company_id === filters.companyId) && (!filters.type || p.type === filters.type));
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-[var(--panel-border)] px-5 py-3" data-xdate-filters>
      {showClient ? (
        <>
          <ParamSelect name="client" label="Client" value={filters.companyId ? String(filters.companyId) : ""} placeholder="All clients"
            clears={[...clears, "project"]} options={options.companies.map((c) => ({ value: String(c.id), label: c.name }))} />
          {rep ? (
            <ParamSelect name="rep" label="Sales Rep" value={rep.value} placeholder={null} clears={[...clears, "project"]}
              options={[{ value: "all", label: "All" }, ...(options.reps ?? []).map((r) => ({ value: String(r.id), label: r.id === rep.me ? `${r.name} (me)` : r.name }))]} />
          ) : (
            <ParamSelect name="rep" label="Sales Rep" value={filters.repId ? String(filters.repId) : ""} placeholder="All" clears={clears}
              options={(options.reps ?? []).map((r) => ({ value: String(r.id), label: r.name }))} />
          )}
        </>
      ) : null}
      {showType ? (
        <ParamSelect name="type" label="Type" value={filters.type ?? ALL_TYPES} placeholder={null} clears={[...clears, "project"]}
          options={[...TYPE_ORDER.map((k) => ({ value: k, label: PROJECT_TYPES.find(([t]) => t === k)[1] })), { value: ALL_TYPES, label: "DB Dev & Appts" }]} />
      ) : null}
      {statuses ? (
        <ParamSelect name="status" label="Status" value={filters.status ? String(filters.status) : "all"} placeholder={null} clears={[...clears, "project"]}
          options={[{ value: "all", label: "All" }, ...statuses.map((st) => ({ value: String(st.id), label: st.name }))]} />
      ) : null}
      <ParamMulti name="project" label="Project" values={filters.projectIds.map(String)} clears={clears}
        options={projects.map((p) => ({ value: String(p.id), label: p.name }))} />
      {showManagers ? (
        <ParamMulti name="managers" label="Manager" values={filters.userIds.map(String)} clears={clears} options={options.managers ?? []} />
      ) : null}
      {/* None picked: the next three; "All": all twelve (client, Nov 2026). */}
      <ParamMulti name="months" label="Renewal month" values={filters.months.map(String)} clears={clears} options={MONTH_OPTIONS}
        allValue={ALL_MONTHS} noneLabel="Next 3 months" />
    </div>
  );
}
