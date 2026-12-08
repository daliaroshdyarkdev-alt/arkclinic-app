-- =====================================================================
-- ArkClinic v0.2 — helpers, automatic rules and app functions
-- =====================================================================

-- ---------- Who is signed in ----------
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

-- Active staff row of the signed-in user in clinic c (clinic not suspended)
create or replace function public.my_staff_id(c uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.staff s join public.clinics k on k.id = s.clinic_id
  where s.clinic_id = c and s.user_id = auth.uid() and s.active and k.status <> 'suspended'
  limit 1
$$;

create or replace function public.has_role(c uuid, roles public.staff_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff s join public.clinics k on k.id = s.clinic_id
    where s.clinic_id = c and s.user_id = auth.uid() and s.active and k.status <> 'suspended'
      and s.role = any (roles))
$$;

create or replace function public.is_member(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_staff_id(c) is not null
$$;

-- Row must point at a record of the same clinic
create or replace function public.same_clinic(tbl regclass, row_id uuid, c uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare ok boolean;
begin
  if row_id is null then return true; end if;
  execute format('select exists (select 1 from %s where id = $1 and clinic_id = $2)', tbl) into ok using row_id, c;
  return ok;
end $$;

-- ---------- Numbering ----------
create or replace function public.tg_patient_file_no()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.clinics set next_file_no = next_file_no + 1
  where id = new.clinic_id returning next_file_no - 1 into new.file_no;
  return new;
end $$;
create trigger patients_file_no before insert on public.patients
for each row execute function public.tg_patient_file_no();

create or replace function public.tg_invoice_no()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.clinics set next_invoice_no = next_invoice_no + 1
  where id = new.clinic_id returning next_invoice_no - 1 into new.invoice_no;
  return new;
end $$;
create trigger invoices_no before insert on public.invoices
for each row execute function public.tg_invoice_no();

-- ---------- Packages: count completed sessions exactly once ----------
create or replace function public.refresh_package(p uuid)
returns void language sql security definer set search_path = public as $$
  update public.packages k set
    sessions_used = (select count(*) from public.appointments a where a.package_id = k.id and a.status = 'completed'),
    status = (case when k.status = 'stopped' then 'stopped'
                  when (select count(*) from public.appointments a where a.package_id = k.id and a.status = 'completed') >= k.sessions_total then 'completed'
                  else 'active' end)::public.package_status
  where k.id = p
$$;

create or replace function public.tg_appt_package()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.package_id is not null then perform public.refresh_package(old.package_id); end if;
  if tg_op in ('INSERT', 'UPDATE') and new.package_id is not null then perform public.refresh_package(new.package_id); end if;
  return null;
end $$;
create trigger appointments_package after insert or update of status, package_id or delete on public.appointments
for each row execute function public.tg_appt_package();

-- ---------- Appointment timestamps ----------
create or replace function public.tg_appt_status()
returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'waiting' and new.arrived_at is null then
      new.arrived_at := now();
      if new.queue_pos is null then
        select coalesce(max(queue_pos), 0) + 1 into new.queue_pos from public.appointments
        where clinic_id = new.clinic_id and doctor_id = new.doctor_id and status = 'waiting'
          and (starts_at at time zone 'Africa/Cairo')::date = (new.starts_at at time zone 'Africa/Cairo')::date;
      end if;
    elsif new.status = 'in_consultation' and new.called_at is null then new.called_at := now();
    elsif new.status = 'completed' and new.completed_at is null then new.completed_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger appointments_status before update on public.appointments
for each row execute function public.tg_appt_status();

-- ---------- Consultations: locked means locked ----------
create or replace function public.tg_consult_lock()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'consultations cannot be deleted';
  end if;
  if old.status = 'locked' then
    raise exception 'consultation is completed and locked; add a correction instead';
  end if;
  if new.status = 'locked' then new.locked_at := now(); end if;
  return new;
end $$;
create trigger consultations_lock before update or delete on public.consultations
for each row execute function public.tg_consult_lock();

-- ---------- Money integrity ----------
create or replace function public.tg_invoice_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'invoices cannot be deleted; void them instead'; end if;
  if old.voided_at is not null then raise exception 'invoice is void'; end if;
  if new.total_piasters <> old.total_piasters or new.patient_id <> old.patient_id or new.invoice_no <> old.invoice_no then
    raise exception 'invoice amounts cannot change; void it and issue a new one';
  end if;
  if new.voided_at is not null and exists (
       select 1 from public.payments where invoice_id = new.id group by invoice_id having sum(amount_piasters) <> 0) then
    raise exception 'refund the payments before voiding this invoice';
  end if;
  return new;
end $$;
create trigger invoices_guard before update or delete on public.invoices
for each row execute function public.tg_invoice_guard();

create or replace function public.tg_payment_guard()
returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then raise exception 'payments cannot be changed; record a refund instead'; end if;
  if exists (select 1 from public.invoices where id = new.invoice_id and voided_at is not null) then
    raise exception 'invoice is void';
  end if;
  if new.is_refund and (select coalesce(sum(amount_piasters), 0) from public.payments where invoice_id = new.invoice_id) + new.amount_piasters < 0 then
    raise exception 'refund is larger than the amount paid';
  end if;
  return new;
end $$;
create trigger payments_guard before insert or update or delete on public.payments
for each row execute function public.tg_payment_guard();

-- ---------- History of important changes ----------
create or replace function public.tg_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb; c uuid; d jsonb;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  c := case when tg_table_name = 'clinics' then (r->>'id')::uuid else (r->>'clinic_id')::uuid end;
  if tg_op = 'DELETE' and not exists (select 1 from public.clinics where id = c) then
    return null;  -- the whole clinic is being deleted
  end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, n.value) into d
    from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
    where n.value is distinct from o.value and n.key not in ('search_text', 'next_file_no', 'next_invoice_no', 'queue_pos');
    if d is null then return null; end if;  -- only counters changed
    if tg_table_name in ('consultations', 'patients', 'prescriptions') then
      d := (select jsonb_object_agg(k, 'changed') from jsonb_object_keys(coalesce(d, '{}')) k); -- no medical text in the log
    end if;
  elsif tg_table_name in ('consultations', 'patients', 'prescriptions', 'medical_alerts') then
    d := null;
  else
    d := r;
  end if;
  insert into public.audit_log (clinic_id, user_id, staff_id, action, entity, entity_id, detail)
  values (c, auth.uid(), case when c is not null then public.my_staff_id(c) end, lower(tg_op), tg_table_name, (r->>'id')::uuid, d);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clinics','staff','services','patients','medical_alerts','packages','appointments',
                           'consultations','consultation_corrections','prescriptions','attachments',
                           'invoices','payments','expenses','subscription_payments'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$I
                    for each row execute function public.tg_audit()', t);
  end loop;
end $$;

-- Called by the app when someone opens a patient's medical record
create or replace function public.log_access(c uuid, p_entity text, p_entity_id uuid, p_detail text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(c) then raise exception 'not a member of this clinic'; end if;
  insert into public.audit_log (clinic_id, user_id, staff_id, action, entity, entity_id, detail)
  values (c, auth.uid(), public.my_staff_id(c), 'view', p_entity, p_entity_id,
          case when p_detail is null then null else jsonb_build_object('note', p_detail) end);
end $$;

-- ---------- App functions ----------
-- Clinics the signed-in user can work in
create or replace function public.my_memberships()
returns table (staff_id uuid, clinic_id uuid, clinic_name text, clinic_name_ar text, role public.staff_role,
               full_name text, can_prescribe boolean, clinic_status public.clinic_status, subscription_expires_on date)
language sql stable security definer set search_path = public as $$
  select s.id, k.id, k.name, k.name_ar, s.role, s.full_name, s.can_prescribe, k.status, k.subscription_expires_on
  from public.staff s join public.clinics k on k.id = s.clinic_id
  where s.user_id = auth.uid() and s.active and k.status <> 'suspended'
  order by k.name
$$;

-- Lets an owner or ARKdev admin link a staff record to an existing login (same email at another clinic)
create or replace function public.find_user_id(p_email text, c uuid)
returns uuid language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not (public.is_platform_admin() or public.has_role(c, array['owner']::public.staff_role[])) then
    raise exception 'not allowed';
  end if;
  return (select id from auth.users where lower(email) = lower(trim(p_email)) limit 1);
end $$;

-- Reorder the waiting queue: move one patient up or down
create or replace function public.move_in_queue(p_appt uuid, p_dir int)
returns void language plpgsql security definer set search_path = public as $$
declare a public.appointments; b public.appointments;
begin
  select * into a from public.appointments where id = p_appt;
  if a.id is null or not public.has_role(a.clinic_id, array['owner','doctor','reception']::public.staff_role[]) then
    raise exception 'not allowed';
  end if;
  select * into b from public.appointments
  where clinic_id = a.clinic_id and doctor_id = a.doctor_id and status = 'waiting' and id <> a.id
    and (starts_at at time zone 'Africa/Cairo')::date = (a.starts_at at time zone 'Africa/Cairo')::date
    and case when p_dir < 0 then queue_pos < a.queue_pos else queue_pos > a.queue_pos end
  order by case when p_dir < 0 then -queue_pos else queue_pos end
  limit 1;
  if b.id is null then return; end if;
  update public.appointments set queue_pos = b.queue_pos where id = a.id;
  update public.appointments set queue_pos = a.queue_pos where id = b.id;
end $$;

-- Dashboard numbers for a date range (Cairo days). Money only for owner and reception.
create or replace function public.clinic_stats(c uuid, d_from date, d_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb; money boolean;
  t0 timestamptz := (d_from::timestamp at time zone 'Africa/Cairo');
  t1 timestamptz := ((d_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not public.is_member(c) then raise exception 'not a member of this clinic'; end if;
  money := public.has_role(c, array['owner','reception']::public.staff_role[]);
  select jsonb_build_object(
    'bookings',     count(*) filter (where status <> 'cancelled'),
    'waiting',      count(*) filter (where status = 'waiting'),
    'in_consultation', count(*) filter (where status = 'in_consultation'),
    'completed',    count(*) filter (where status = 'completed'),
    'cancelled',    count(*) filter (where status = 'cancelled'),
    'no_show',      count(*) filter (where status = 'no_show'),
    'walk_ins',     count(*) filter (where is_walk_in)
  ) into res
  from public.appointments where clinic_id = c and starts_at >= t0 and starts_at < t1;

  res := res || jsonb_build_object(
    'new_patients', (select count(*) from public.patients where clinic_id = c and created_at >= t0 and created_at < t1),
    'returning_patients', (select count(distinct a.patient_id) from public.appointments a
                            join public.patients p on p.id = a.patient_id
                            where a.clinic_id = c and a.starts_at >= t0 and a.starts_at < t1
                              and a.status = 'completed' and p.created_at < t0));
  if money then
    res := res || jsonb_build_object(
      'income', (select coalesce(sum(amount_piasters), 0) from public.payments where clinic_id = c and paid_at >= t0 and paid_at < t1),
      'by_method', (select coalesce(jsonb_object_agg(method, total), '{}') from (
                      select method, sum(amount_piasters) total from public.payments
                      where clinic_id = c and paid_at >= t0 and paid_at < t1 group by method) m),
      'outstanding', (select coalesce(sum(due_piasters), 0) from public.invoice_balances where clinic_id = c and due_piasters > 0));
  end if;
  if public.has_role(c, array['owner']::public.staff_role[]) then
    res := res || jsonb_build_object(
      'expenses', (select coalesce(sum(amount_piasters), 0) from public.expenses where clinic_id = c and spent_on between d_from and d_to));
  end if;
  return res;
end $$;

grant execute on function public.is_platform_admin(), public.my_staff_id(uuid), public.has_role(uuid, public.staff_role[]),
  public.is_member(uuid), public.same_clinic(regclass, uuid, uuid), public.log_access(uuid, text, uuid, text),
  public.my_memberships(), public.find_user_id(text, uuid), public.move_in_queue(uuid, int),
  public.clinic_stats(uuid, date, date) to authenticated;
revoke execute on function public.refresh_package(uuid) from public, anon, authenticated;

-- New clinic: add the default expense categories
create or replace function public.tg_clinic_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.expense_categories (clinic_id, name)
  select new.id, n from unnest(array['Rent','Salaries','Supplies','Utilities','Maintenance']) n
  on conflict do nothing;
  return new;
end $$;
create trigger clinic_defaults after insert on public.clinics
for each row execute function public.tg_clinic_defaults();
