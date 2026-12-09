import { Ban, Building2, CalendarX2, Landmark, MapPin, MessageSquareText, Navigation, Users } from "lucide-react";
import ToneBadge from "@/components/shared/tone-badge";
import { mapLink } from "@/lib/appointment-links";
import { formatPhone, mediumDate, telHref } from "@/lib/format";
import { SECTION_LINE } from "@/features/leads/form-section";
import { addressLine, areaCode, directionsLink, hasProfile, producerName, weekdayList, yesNoOf, yesWith } from "@/lib/project-info";
import { cn } from "@/lib/utils";
import { lineNumberLabel } from "@/lib/phone-lines";
import { campaignView, customText } from "@/lib/campaign-types";
import { ListChecks } from "lucide-react";

// What a producer ticked for email gets (Sean, Dec 2026).
const GETS = { both: "Gets leads and appointments by email", leads: "Gets leads by email", appointments: "Gets appointments by email" };

const blank = (v) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

/** A part of the Project Info, titled, boxed in the darker line the lead's edit forms have (Sean, Nov 2026). */
function Section({ title, icon: Icon, name, children, view }) {
  // The client's campaign type names it, or turns it off (Nov 2026).
  if (view?.hidden(`info_sec_${name}`)) return null;
  if (view && name !== "custom") title = view.label(`info_sec_${name}`);
  return (
    <section data-info-section={name} className={cn("overflow-hidden", SECTION_LINE)}>
      <h3 className="flex items-center gap-1.5 px-4 pb-1.5 pt-3 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">
        <Icon className="size-3.5 text-primary" aria-hidden /> {title}
      </h3>
      {children}
    </section>
  );
}

/** Label and value, striped, as the lead sheet's other tabs have them. */
function Rows({ rows, view }) {
  const shown = view ? rows.filter(([key]) => !view.hidden(`info_${key}`)).map(([key, label, value]) => [key, view.label(`info_${key}`) === `info_${key}` ? label : view.label(`info_${key}`), value]) : rows;
  return (
    <div className="divide-y divide-[var(--panel-border)]">
      {shown.map(([key, label, value]) => (
        <div key={key} data-info-row={key} className="grid grid-cols-[minmax(8rem,40%)_1fr] gap-3 px-4 py-2 text-sm odd:bg-muted/30">
          <span className="text-muted-foreground">{label}</span>
          <span className="min-w-0 whitespace-pre-line break-words">{blank(value) ? <span className="text-muted-foreground">—</span> : value}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * A project's Project Info to read (Sean, Oct 2026): on a lead sheet's
 * Project Info tab while on the phone, on the project's page, and on the
 * client's own Project Info page. The agent and office first, with the area
 * code managers set their caller ID to, and the office's address a link:
 * with `toLead` (the lead's city), directions from the office to it in
 * Google Maps, for the miles and the drive time; else the office on the map.
 * Then, in the order the client's team reads them (Nov 2026), the producers
 * taking appointments, the carriers, the appointments it takes, and about the
 * agency; each boxed. `action`: buttons for its top bar (Edit, Send to
 * client). `wide`: two columns on a wide screen.
 */
export default function ProjectInfoView({ info, toLead = null, action = null, wide = false, emptyHint = null, callerLines = null }) {
  // Laid out by the client's campaign type (Nov 2026; Insurance unless it has one).
  const view = campaignView(info.campaign);
  const office = addressLine(info);
  const code = areaCode(info.phone);
  const directions = toLead && office ? directionsLink(office, toLead) : null;
  const officeHref = directions ?? mapLink(office);
  const anything = hasProfile(info) || office || info.contact_name || info.phone;
  const shared = info.asked_id !== info.project_id
    ? `Shared with ${info.project_name}, the appointment project this one is tied to.`
    : info.own && info.tied_name ? `This project's own, apart from ${info.tied_name}'s.`
    : info.shared_with?.length ? `Also used by ${info.shared_with.join(", ")}.` : null;
  const stamp = info.updated_at
    ? `Updated ${mediumDate(info.updated_at)}${info.updated_via === "link" ? " by the client, from their link"
      : info.updated_by ? ` by ${info.updated_by}${info.updated_by_client ? " (client)" : ""}` : ""}`
    : null;

  const agent = (
    <Section view={view} title="Agent & office" icon={Building2} name="agent">
      <Rows view={view} rows={[
        ["agent", "Project agent", info.contact_name ? `${info.contact_name}${info.contact_title ? ` · ${info.contact_title}` : ""}` : null],
        ["office", "Address", office ? (
          <span>
            <a href={officeHref} target="_blank" rel="noreferrer" data-agent-address className="inline-flex items-start gap-1 text-primary hover:underline"
              title={directions ? `Directions from the agent's office to ${toLead}` : "The office on the map"}>
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {office}
            </a>
            {directions ? (
              <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <Navigation className="size-3" aria-hidden /> Miles and drive time to {toLead}
              </span>
            ) : null}
          </span>
        ) : null],
        ["phone", "Phone", info.phone ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {telHref(info.phone) ? <a href={telHref(info.phone)} className="tabular-nums hover:text-primary">{info.phone}</a> : <span className="tabular-nums">{info.phone}</span>}
            {code ? <CallerIdBadge code={code} callerLines={callerLines} /> : null}
          </span>
        ) : null],
        ["mobile", "Mobile", info.agent_mobile ? <span className="tabular-nums">{info.agent_mobile}</span> : null],
        ["email", "Email", info.agent_email ? <a href={`mailto:${info.agent_email}`} className="break-all hover:text-primary">{info.agent_email}</a> : null],
        ["states", "States licensed", info.states_licensed.join(", ")],
      ]} />
    </Section>
  );

  const appointments = (
    <Section view={view} title="Appointments" icon={CalendarX2} name="appointments">
      <Rows view={view} rows={[
        ["avoid_days", "Days to avoid", info.avoid_days.length ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-300">
            <Ban className="size-3.5" aria-hidden /> {weekdayList(info.avoid_days, { plural: true })}
          </span>
        ) : null],
        ["min_employees", "Minimum employees", info.min_employees != null ? <span className="tabular-nums">{info.min_employees}</span> : null],
        ["personal_lines", "Personal home/auto", yesNoOf(info.personal_lines)],
        ["wc_mono", "Work comp only", yesWith(info.wc_mono, info.wc_min_employees, "employees")],
        ["auto_mono", "Commercial auto only", yesWith(info.auto_mono, info.auto_min_autos, "autos")],
        ["health_only", "Group health only", yesWith(info.health_only, info.health_min_lives, "covered lives")],
        ["quote_time", "Time to put a quote together", info.quote_time],
        ["quote_min_time", "Least time needed to quote", info.quote_min_time],
      ]} />
    </Section>
  );

  const producers = (
    <Section view={view} title="Producers taking appointments" icon={Users} name="producers">
      {info.producers.length ? (
        <ul className="divide-y divide-[var(--panel-border)]">
          {info.producers.map((p, i) => (
            <li key={i} data-producer-row={p.email || i} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-sm odd:bg-muted/30">
              <span className="min-w-0">
                <span className="font-medium">{producerName(p) || <span className="text-muted-foreground">No name</span>}</span>
                {p.email ? <a href={`mailto:${p.email}`} className="block break-all text-xs text-muted-foreground hover:text-primary">{p.email}</a> : null}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {p.leads ? <ToneBadge tone="emerald" className="normal-case tracking-normal"><span data-gets-leads>{GETS[p.gets] ?? GETS.both}</span></ToneBadge> : null}
                {p.texts ? <ToneBadge tone="cyan" className="normal-case tracking-normal"><span data-gets-texts>Texts to {formatPhone(p.mobile)}</span></ToneBadge> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-3 text-sm text-muted-foreground">None listed yet.</p>
      )}
    </Section>
  );

  const carriers = (
    <Section view={view} title="Carriers" icon={Landmark} name="carriers">
      <Rows view={view} rows={[
        ["top_carriers", "Top carriers", info.top_carriers.join(", ")],
        ["avoid_carriers", "Can't compete with", info.avoid_carriers.join(", ")],
      ]} />
    </Section>
  );

  // The campaign type's own questions, answered (Nov 2026).
  const own = view.infoCustom.length ? (
    <Section view={view} title={view.name} icon={ListChecks} name="custom">
      <Rows rows={view.infoCustom.map((f) => [`custom_${f.id}`, f.label, customText(f, info.custom?.[f.id])])} />
    </Section>
  ) : null;

  const about = (
    <Section view={view} title="About the agency" icon={MessageSquareText} name="about">
      <Rows view={view} rows={[
        ["special_programs", "Special programs & services", info.special_programs],
        ["value_added", "Value-added services", info.value_added],
        ["exclusive_program", "Exclusive programs", info.exclusive_program],
        ["industry_notes", "In the industry", info.industry_notes],
      ]} />
    </Section>
  );

  return (
    <div data-project-info={info.project_id}>
      {action || shared || stamp ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--panel-border)] px-4 py-2">
          <div className="min-w-0 text-xs text-muted-foreground">
            {shared ? <p data-info-shared>{shared}</p> : null}
            {stamp ? <p data-info-stamp>{stamp}</p> : null}
          </div>
          {action ? <div className="ml-auto flex flex-wrap items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      {anything ? null : (
        <p className="border-b border-[var(--panel-border)] px-4 py-3 text-sm text-muted-foreground" data-info-empty>
          No Project Info yet.{emptyHint ? ` ${emptyHint}` : ""}
        </p>
      )}
      {/* Agent & office, Producers, Carriers, Appointments, About the agency; on a wide screen the first three, then the last two beside them. */}
      <div className={cn("space-y-3 p-3", wide && "lg:grid lg:grid-cols-2 lg:items-start lg:gap-3 lg:space-y-0")}>
        <div className="space-y-3">{agent}{producers}{carriers}</div>
        <div className="space-y-3">{appointments}{about}{own}</div>
      </div>
    </div>
  );
}

/**
 * The area code calls for this project should come from. On staff pages (`callerLines`: the local lines and the
 * company number), whether a line has it (Sean, Dec 2026: it said "262" while no 262 line was listed, and the call
 * showed the company number): the line, or plainly that there is none yet. Elsewhere (the client's), the area code.
 */
function CallerIdBadge({ code, callerLines }) {
  if (!callerLines) {
    return <ToneBadge tone="cyan" className="normal-case tracking-normal"><span data-area-code={code}>Caller ID area code {code}</span></ToneBadge>;
  }
  const line = callerLines.lines.find((l) => l.area_code === code) ?? callerLines.lines.find((l) => l.serves === code);
  return line ? (
    <ToneBadge tone="cyan" className="normal-case tracking-normal">
      <span data-area-code={code} data-caller-line={line.number}>Caller ID {lineNumberLabel(line.number)}</span>
    </ToneBadge>
  ) : (
    <ToneBadge tone="amber" className="normal-case tracking-normal">
      <span data-area-code={code} data-caller-line="none" title="Add a local number with this area code in Settings → Phone Lines">
        No {code} caller ID yet · calls show {lineNumberLabel(callerLines.fallback)}
      </span>
    </ToneBadge>
  );
}
