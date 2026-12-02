-- What a person's commission is made of (Sean, Dec 2026: "add a column so the confirmation pay is sub-totaled along with
-- Appointment pay so we can see the different totals that will add up to their Total Commission… The manager should be
-- able to see these same totals on their own pay summary").
--
--   pay_breakdown(from, to, user)   each person's lead, appointment and confirmation pay earned in the days, and what
--                                   was charged back of the three (a minus amount, and how many): together, the
--                                   commission Pay & Hours shows. The days as pay_report() counts them.
--   As the signed-in person sees pay_events: an administrator everyone's, anyone else their own.
--   Safe to run more than once.

create or replace function public.pay_breakdown(p_from date, p_to date, p_user bigint default null)
returns table (user_id bigint, lead_pay numeric, appointment_pay numeric, confirmation_pay numeric, chargeback_pay numeric, chargebacks bigint)
language sql stable set search_path = public as $$
  select pe.user_id,
         coalesce(sum(pe.amount) filter (where pe.kind = 'lead' and not pe.is_chargeback), 0),
         coalesce(sum(pe.amount) filter (where pe.kind = 'appointment' and not pe.is_chargeback), 0),
         coalesce(sum(pe.amount) filter (where pe.kind = 'confirmation' and not pe.is_chargeback), 0),
         coalesce(sum(pe.amount) filter (where pe.is_chargeback), 0),
         count(*) filter (where pe.is_chargeback)
    from public.pay_events pe
   where pe.kind in ('lead', 'appointment', 'confirmation') and pe.user_id is not null
     and pe.created_at >= (p_from::timestamp at time zone public.business_tz())
     and pe.created_at <  ((p_to + 1)::timestamp at time zone public.business_tz())
     and (p_user is null or pe.user_id = p_user)
   group by 1;
$$;
revoke execute on function public.pay_breakdown(date, date, bigint) from public, anon;
grant execute on function public.pay_breakdown(date, date, bigint) to authenticated;

notify pgrst, 'reload schema';
