-- Lighthouse, LIVE: the local caller-ID numbers bought in Twilio from Sean's list (Nov 26 and Nov 30, 2026; the APPTS duplicates left out, San Antonio's 726 added; Cincinnati's 513, Dec 2), as
-- Phone Lines. 90 lines, kind 'local', labelled as the list names them; one bought in an overlay (470 for 770)
-- says the area code it calls for (serves), so Auto picks it for a project there.
-- Run it whole in the Supabase SQL editor. Safe to run again: a number already listed keeps its kind and gets the
-- label and area code below.

-- 20270308100000_phone_line_serves.sql
-- A local line's other area code (Sean, Nov 2026: caller IDs by the project's area code). Where Twilio had no number
-- left in an area code, the line was bought in the overlay that shares its map (470 for 770, 929 for 917): `serves`
-- is the area code it calls for besides its own, so Auto picks it for a project there. Its own area code first.
--
-- Safe to run more than once.

alter table public.phone_lines add column if not exists serves text check (serves ~ '^[2-9][0-9]{2}$');
create index if not exists phone_lines_serves on public.phone_lines (serves) where kind = 'local' and serves is not null;

-- The duplicate APPTS lines Sean doesn't need (Nov 30), off the list if an earlier run added them.
delete from public.phone_lines where number in ('+19208069327', '+14148771372', '+16089056991');

insert into public.phone_lines (number, kind, label, serves) values
  ('+12057494003', 'local', 'AL', null),
  ('+12086485842', 'local', 'ID', null),
  ('+17262630358', 'local', 'TX (San Antonio)', '210'),
  ('+16105025066', 'local', 'PA (Southeast)', '215'),
  ('+12193277845', 'local', 'IN (No West)', null),
  ('+12394214946', 'local', 'FL (Fort Myers)', null),
  ('+12622408777', 'local', 'WI (Kenosha/Waukesha)', null),
  ('+12407135410', 'local', 'MD', '301'),
  ('+14246223067', 'local', 'CA (LA)', '310'),
  ('+18723954165', 'local', 'IL (Chicago)', '312'),
  ('+15575579629', 'local', 'MO (St Louis)', '314'),
  ('+13156673688', 'local', 'NY (Syracuse)', null),
  ('+14632752267', 'local', 'IN (Indianapolis)', '317'),
  ('+13305263323', 'local', 'OH (Akron / Cleveland)', null),
  ('+13613167141', 'local', 'TX (South/Gulf)', null),
  ('+15315343162', 'local', 'NE', '402'),
  ('+14057809562', 'local', 'OK (Oklahoma City)', null),
  ('+16895886123', 'local', 'FL (Tampa)', '407'),
  ('+16693324214', 'local', 'CA (Santa Clara/Santa Cruz)', '408'),
  ('+14126348929', 'local', 'PA (West)', null),
  ('+14148009257', 'local', 'WI (Milwaukee area)', null),
  ('+14197076027', 'local', 'OH (TOLEDO - NW AREA)', null),
  ('+14238069204', 'local', 'TN (South East/Knoxville)', null),
  ('+14257327477', 'local', 'WA (Seattle/Bellevue)', null),
  ('+14353510635', 'local', 'UT (S UT, St. George)', null),
  ('+14698176931', 'local', 'TX (Dallas)', null),
  ('+14752656755', 'local', 'CT (S. West)', null),
  ('+15022184067', 'local', 'KY (Louisville)', null),
  ('+19716261278', 'local', 'OR', '503'),
  ('+15074194610', 'local', 'MN (South/West state)', null),
  ('+15094369928', 'local', 'WA (Spokane)', null),
  ('+17373024944', 'local', 'TX (Austin)', '512'),
  ('+15138756050', 'local', 'OH (Cincinnati)', null),
  ('+15206755448', 'local', 'AZ (Tucson)', null),
  ('+15403849696', 'local', 'VA (Roanoke)', null),
  ('+15709841187', 'local', 'PA (Northeast)', null),
  ('+15746359358', 'local', 'IN (North/Central)', null),
  ('+16067663805', 'local', 'KY (Monticello - south KY)', null),
  ('+16086556641', 'local', 'WI (Southwest area)', null),
  ('+16124452592', 'local', 'MN (St Paul)', null),
  ('+13802938580', 'local', 'OH (Columbus)', '614'),
  ('+16292630676', 'local', 'TN (Central TN/Nashville)', '615'),
  ('+18575783959', 'local', 'MA (Boston)', '617'),
  ('+16184485829', 'local', 'IL (Southern IL)', null),
  ('+16199164312', 'local', 'CA (San Diego)', null),
  ('+16205269937', 'local', 'KS (Central)', null),
  ('+16363673310', 'local', 'MO', null),
  ('+16605276132', 'local', 'MO (KC area /central)', null),
  ('+16693224030', 'local', 'CA (San Jose)', null),
  ('+17253617930', 'local', 'NV (Vegas/Henderson)', '702'),
  ('+15716882543', 'local', 'VA (No VA-Alexandria)', '703'),
  ('+19804006116', 'local', 'NC (Charlotte)', '704'),
  ('+13466840640', 'local', 'TX (Houston)', '713'),
  ('+17159089096', 'local', 'WI (Central/North area)', null),
  ('+17179106575', 'local', 'PA (Central-South)', null),
  ('+17198496307', 'local', 'CO (CO Springs)', null),
  ('+17312014305', 'local', 'TN (West TN)', null),
  ('+17343451141', 'local', 'MI (South)', null),
  ('+17697597945', 'local', 'MS (Southern)', null),
  ('+14702292949', 'local', 'GA', '770'),
  ('+17712537235', 'local', 'DC (Wash DC)', null),
  ('+17754524058', 'local', 'NV (Reno)', null),
  ('+17853334372', 'local', 'KS (NORTH)', null),
  ('+13855504284', 'local', 'UT (N UT, Salt Lake City)', '801'),
  ('+18035944767', 'local', 'SC', null),
  ('+18044920412', 'local', 'VA (Richmond)', null),
  ('+18055142148', 'local', 'CA (Central)', null),
  ('+18125946107', 'local', 'IN (Southern part of ST)', null),
  ('+16562543622', 'local', 'FL (Jacksonville)', '813'),
  ('+18147133245', 'local', 'PA (Central-North)', null),
  ('+17479465157', 'local', 'CA (Valley - No of LA)', '818'),
  ('+18456091669', 'local', 'NY (Upstate)', null),
  ('+12244458720', 'local', 'IL (N. Chicago)', '847'),
  ('+18506798198', 'local', 'FL (Pensacola/Panama City)', null),
  ('+18597621539', 'local', 'KY (Lexington)', null),
  ('+18603905063', 'local', 'CT (N. East)', null),
  ('+18648942387', 'local', 'SC (Greenville/Anderson)', null),
  ('+18652349946', 'local', 'TN (Central East/Knoxville)', null),
  ('+19016218868', 'local', 'TN (West TN/Memphis)', null),
  ('+19042041772', 'local', 'FL (N. East - Duval)', null),
  ('+19107144637', 'local', 'NC', null),
  ('+19133723253', 'local', 'KS (EAST KC AREA)', null),
  ('+12792794225', 'local', 'CA (Sacramento)', '916'),
  ('+19294166745', 'local', 'NY', '917'),
  ('+19182964349', 'local', 'OK (TULSA)', null),
  ('+19209560292', 'local', 'WI (Green Bay area)', null),
  ('+19282284454', 'local', 'AZ (Prescott)', null),
  ('+19498944013', 'local', 'CA (So CA OC)', null),
  ('+19525218247', 'local', 'MN (Minneapolis)', null),
  ('+19897124618', 'local', 'MI (North)', null)
on conflict (number) do update set label = excluded.label, serves = excluded.serves;

-- Check: 90 local lines, 26 of them calling for another area code.
select count(*) filter (where kind = 'local') as local_lines, count(serves) as overlay_lines from public.phone_lines;
