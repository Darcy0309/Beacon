import Topbar from "@/components/layout/topbar";
import ParamSelect from "@/components/shared/param-select";
import { Card } from "@/components/ui/card";
import { ReferralForm, ReferralIntro } from "@/features/work/components/add-referral";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const one = (v) => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/**
 * Workspace › Add a Referral (Sean, Dec 2026: "make this available to Admins too and make it accessible from outside
 * of being in an actual project… a search or drop-down list for the project we want to add it to"). The project
 * first, any of them (active ones at the top); then the referral, as on a call list: on the adder's own list there,
 * with every rule the call list's has (already on the client's lists, or taken off them: turned away).
 * Administrators and account managers (lib/nav.js).
 */
export default async function AddReferralPage({ searchParams }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("projects")
    .select("id, name, status:project_statuses(name), type:project_types(code), company:companies(name)")
    .is("deleted_at", null).order("name");
  const projects = (data ?? []).map((p) => ({
    id: Number(p.id), name: p.name, status: one(p.status)?.name ?? null, type: one(p.type)?.code ?? null, client: one(p.company)?.name ?? null,
  }));
  const active = (p) => p.status === "Active";
  const options = [...projects.filter(active), ...projects.filter((p) => !active(p))]
    .map((p) => ({ value: String(p.id), label: `${p.name}${p.status && !active(p) ? ` (${p.status})` : ""}` }));
  const chosen = /^[1-9]\d{0,17}$/.test(sp?.project ?? "") ? projects.find((p) => p.id === Number(sp.project)) ?? null : null;

  return (
    <>
      <Topbar title="Add a Referral" sub="A business someone passed on, added to a project's list" />
      <div className="flex-1 p-4 sm:p-6">
        <Card className="mx-auto max-w-3xl space-y-5 p-5 sm:p-6" data-referral-page>
          {/* The project first (Sean, Dec 2026), with a box to find it by typing. */}
          <div data-referral-project>
            <ParamSelect name="project" label="Project" value={chosen ? String(chosen.id) : ""} options={options}
              placeholder="Pick the project to add it to" clears={[]} />
          </div>
          {chosen ? (
            <>
              <div className="space-y-1">
                <p className="text-sm font-medium">{chosen.name}{chosen.client ? <span className="text-muted-foreground"> · {chosen.client}</span> : null}</p>
                <ReferralIntro projectName={chosen.name} appointments={chosen.type === "APPT"} />
              </div>
              {/* A fresh form for each project picked. */}
              <ReferralForm key={chosen.id} projectId={chosen.id} scroll={false} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground" data-referral-pick>Pick the project first, then fill in the business.</p>
          )}
        </Card>
      </div>
    </>
  );
}
