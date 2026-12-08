-- =====================================================================
-- ArkClinic v0.2 — complete database setup (tables, rules, security, demo data)
-- Paste the whole file into Supabase > SQL Editor > New query, then press Run. Run once, on a new project.
-- =====================================================================

-- =====================================================================
-- ArkClinic v0.2 — tables
-- Single location per clinic, fixed roles (owner, doctor, reception),
-- ARKdev platform admins. Money in piasters (1 EGP = 100).
-- =====================================================================
create extension if not exists pg_trgm with schema extensions;
create extension if not exists btree_gist with schema extensions;

create type public.staff_role     as enum ('owner', 'doctor', 'reception');
create type public.clinic_status  as enum ('pending', 'active', 'suspended');
create type public.appt_status    as enum ('reserved', 'waiting', 'in_consultation', 'completed', 'cancelled', 'no_show');
create type public.pay_method     as enum ('cash', 'pos', 'instapay', 'bank_transfer');
create type public.package_status as enum ('active', 'completed', 'stopped');
create type public.consult_status as enum ('open', 'locked');
create type public.msg_kind       as enum ('confirmation', 'reminder', 'cancellation', 'reschedule');
create type public.msg_status     as enum ('sent', 'delivered', 'read', 'failed');
create type public.alert_level    as enum ('high', 'medium', 'info');

-- Arabic-friendly normalisation for name search (أ إ آ → ا, ى → ي, ة → ه, no tashkeel)
create or replace function public.normalize_ar(t text)
returns text language sql immutable parallel safe as $$
  select lower(translate(regexp_replace(coalesce(t, ''), '[ً-ْـ]', '', 'g'),
                         'أإآىة', 'اايه'))
$$;

-- ---------- Platform ----------
create table public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.clinics (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null,
  name_ar                 text,
  specialty               text not null default 'physiotherapy',
  logo_path               text,
  address                 text,
  address_ar              text,
  map_url                 text,
  latitude                numeric(9,6),
  longitude               numeric(9,6),
  phone                   text,
  whatsapp_phone          text,
  working_hours           jsonb not null default '{}'::jsonb,  -- {"sat":["12:00","21:00"], "fri":null, ...}
  license_no              text,
  license_verified        boolean not null default false,
  status                  public.clinic_status not null default 'pending',
  subscription_expires_on date,
  next_file_no            int not null default 1001,
  next_invoice_no         int not null default 1,
  created_at              timestamptz not null default now()
);

create table public.subscription_payments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  amount_piasters bigint not null check (amount_piasters > 0),
  method          public.pay_method not null,
  paid_on         date not null default current_date,
  covers_until    date,
  note            text,
  recorded_by     uuid references auth.users(id),
  created_at      timestamptz not null default now()
);

-- ---------- Clinic setup ----------
create table public.staff (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references public.clinics(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  full_name     text not null,
  full_name_ar  text,
  role          public.staff_role not null,
  email         text,
  phone         text,
  license_no    text,
  license_verified boolean not null default false,
  can_prescribe boolean not null default false,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (clinic_id, user_id)
);
create index staff_user_idx on public.staff (user_id) where active;

create table public.services (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  name            text not null,
  name_ar         text,
  description     text,
  price_piasters  bigint not null check (price_piasters >= 0),
  duration_min    int not null default 30 check (duration_min > 0),
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

create table public.doctor_schedules (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics(id) on delete cascade,
  doctor_id  uuid not null references public.staff(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),  -- 0 = Sunday
  starts_at  time not null,
  ends_at    time not null,
  check (ends_at > starts_at)
);

create table public.time_off (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics(id) on delete cascade,
  doctor_id  uuid references public.staff(id) on delete cascade,  -- null = whole clinic holiday
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  reason     text,
  check (ends_at > starts_at)
);

create table public.expense_categories (
  id        uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name      text not null,
  unique (clinic_id, name)
);

-- clinic_id null = default template for every clinic
create table public.message_templates (
  id        uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics(id) on delete cascade,
  kind      public.msg_kind not null,
  lang      text not null check (lang in ('en', 'ar')),
  body      text not null
);
create unique index message_templates_uq on public.message_templates (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, lang);

-- ---------- Patients ----------
create table public.patients (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references public.clinics(id) on delete cascade,
  file_no          int not null,
  full_name        text not null,
  gender           text check (gender in ('female', 'male')),
  birth_date       date,
  phone            text,
  phone2           text,
  address          text,
  preferred_lang   text not null default 'ar' check (preferred_lang in ('en', 'ar')),
  whatsapp_consent boolean not null default false,
  consent_at       timestamptz,
  notes            text,
  archived_at      timestamptz,
  created_by       uuid references public.staff(id),
  created_at       timestamptz not null default now(),
  search_text      text generated always as (
                     public.normalize_ar(full_name) || ' ' || coalesce(phone, '') || ' ' || coalesce(phone2, '') || ' ' || file_no::text
                   ) stored,
  unique (clinic_id, file_no)
);
create index patients_search_idx on public.patients using gin (search_text extensions.gin_trgm_ops);
create index patients_phone_idx on public.patients (clinic_id, phone);

create table public.medical_alerts (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  label      text not null,
  level      public.alert_level not null default 'medium',
  created_at timestamptz not null default now()
);

-- ---------- Packages and reservations ----------
create table public.packages (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  patient_id      uuid not null references public.patients(id),
  doctor_id       uuid references public.staff(id),
  service_id      uuid references public.services(id),
  name            text not null,
  sessions_total  int not null check (sessions_total > 0),
  sessions_used   int not null default 0,
  price_piasters  bigint not null check (price_piasters >= 0),
  status          public.package_status not null default 'active',
  started_on      date not null default current_date,
  created_at      timestamptz not null default now()
);

create table public.appointments (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics(id) on delete cascade,
  patient_id   uuid not null references public.patients(id),
  doctor_id    uuid not null references public.staff(id),
  service_id   uuid references public.services(id),
  package_id   uuid references public.packages(id),
  starts_at    timestamptz not null,
  ends_at      timestamptz,
  is_walk_in   boolean not null default false,
  status       public.appt_status not null default 'reserved',
  queue_pos    int,
  arrived_at   timestamptz,
  called_at    timestamptz,
  completed_at timestamptz,
  notes        text,
  created_by   uuid references public.staff(id),
  created_at   timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  -- Timed bookings for the same doctor can't overlap (walk-ins and cancelled/no-show are ignored)
  constraint no_double_booking exclude using gist (
    doctor_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (not is_walk_in and ends_at is not null and status not in ('cancelled', 'no_show'))
);
create index appointments_day_idx on public.appointments (clinic_id, starts_at);
create index appointments_patient_idx on public.appointments (patient_id, starts_at desc);

-- ---------- Clinical ----------
create table public.consultations (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  patient_id      uuid not null references public.patients(id),
  doctor_id       uuid not null references public.staff(id),
  appointment_id  uuid references public.appointments(id),
  package_id      uuid references public.packages(id),
  complaint       text,
  history         text,
  examination     text,
  diagnosis       text,
  treatment       text,
  vitals          jsonb not null default '{}'::jsonb,   -- {"bp":"120/80","pulse":72,"weight":70}
  specialty_data  jsonb not null default '{}'::jsonb,   -- physio: pain, rom[], exercises[], home_program, outcome
  follow_up_on    date,
  status          public.consult_status not null default 'open',
  locked_at       timestamptz,
  created_at      timestamptz not null default now()
);
create index consultations_patient_idx on public.consultations (patient_id, created_at desc);
create unique index consultations_appt_uq on public.consultations (appointment_id) where appointment_id is not null;

create table public.consultation_corrections (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  consultation_id uuid not null references public.consultations(id),
  note            text not null,
  created_by      uuid references public.staff(id),
  created_at      timestamptz not null default now()
);

create table public.prescriptions (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  consultation_id uuid references public.consultations(id),
  patient_id      uuid not null references public.patients(id),
  doctor_id       uuid not null references public.staff(id),
  items           jsonb not null default '[]'::jsonb,  -- [{medicine,dose,frequency,duration,instructions}]
  notes           text,
  created_at      timestamptz not null default now()
);

create table public.attachments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  patient_id      uuid not null references public.patients(id),
  consultation_id uuid references public.consultations(id),
  file_name       text not null,
  storage_path    text not null,
  mime_type       text,
  size_bytes      bigint,
  uploaded_by     uuid references public.staff(id),
  created_at      timestamptz not null default now()
);

-- ---------- Money ----------
create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  invoice_no      int not null,
  patient_id      uuid not null references public.patients(id),
  appointment_id  uuid references public.appointments(id),
  package_id      uuid references public.packages(id),
  service_id      uuid references public.services(id),
  description     text not null,
  total_piasters  bigint not null check (total_piasters >= 0),
  voided_at       timestamptz,
  void_reason     text,
  created_by      uuid references public.staff(id),
  created_at      timestamptz not null default now(),
  unique (clinic_id, invoice_no)
);

-- Refunds are negative amounts. Rows are never edited or deleted.
create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  invoice_id      uuid not null references public.invoices(id),
  patient_id      uuid not null references public.patients(id),
  method          public.pay_method not null,
  amount_piasters bigint not null check (amount_piasters <> 0),
  is_refund       boolean not null default false,
  reference       text,
  note            text,
  received_by     uuid references public.staff(id),
  paid_at         timestamptz not null default now(),
  check ((is_refund and amount_piasters < 0) or (not is_refund and amount_piasters > 0))
);
create index payments_day_idx on public.payments (clinic_id, paid_at);

create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  category        text not null,
  description     text,
  method          public.pay_method not null default 'cash',
  amount_piasters bigint not null check (amount_piasters > 0),
  spent_on        date not null default current_date,
  created_by      uuid references public.staff(id),
  created_at      timestamptz not null default now()
);

-- ---------- Messages and history ----------
-- Only the template kind is stored, never the message text.
create table public.messages (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics(id) on delete cascade,
  patient_id     uuid not null references public.patients(id),
  appointment_id uuid references public.appointments(id),
  kind           public.msg_kind not null,
  lang           text not null default 'ar',
  status         public.msg_status not null default 'sent',
  sent_by        uuid references public.staff(id),
  sent_at        timestamptz not null default now()
);

create table public.audit_log (
  id        bigserial primary key,
  clinic_id uuid references public.clinics(id) on delete cascade,
  user_id   uuid,
  staff_id  uuid,
  action    text not null,          -- view, insert, update, delete
  entity    text not null,
  entity_id uuid,
  detail    jsonb,
  at        timestamptz not null default now()
);
create index audit_entity_idx on public.audit_log (clinic_id, entity, entity_id, at desc);

-- ---------- Views (respect the caller's security rules) ----------
create view public.invoice_balances with (security_invoker = true) as
select i.id as invoice_id, i.clinic_id, i.patient_id, i.package_id, i.appointment_id, i.invoice_no, i.description, i.created_at,
       case when i.voided_at is null then i.total_piasters else 0 end as total_piasters,
       coalesce(sum(p.amount_piasters), 0) as paid_piasters,
       case when i.voided_at is null then i.total_piasters else 0 end - coalesce(sum(p.amount_piasters), 0) as due_piasters,
       i.voided_at
from public.invoices i
left join public.payments p on p.invoice_id = i.id
group by i.id;

create view public.patient_balances with (security_invoker = true) as
select patient_id, clinic_id, sum(total_piasters) as billed_piasters, sum(paid_piasters) as paid_piasters, sum(due_piasters) as due_piasters
from public.invoice_balances
group by patient_id, clinic_id;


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


-- =====================================================================
-- ArkClinic v0.2 — security rules (Row Level Security)
--   ARKdev admin  clinics, subscriptions, staff accounts. No medical records.
--   owner         everything in their clinic (owner is also a doctor)
--   doctor        patients, bookings, packages, medical records; sees money totals per patient
--   reception     patients, bookings, queue, packages, invoices, payments, messages. Never medical records.
--   Suspended clinics and deactivated staff lose access.
-- =====================================================================

do $$
declare t text;
begin
  foreach t in array array[
    'platform_admins','clinics','subscription_payments','staff','services','doctor_schedules','time_off',
    'expense_categories','message_templates','patients','medical_alerts','packages','appointments',
    'consultations','consultation_corrections','prescriptions','attachments','invoices','payments',
    'expenses','messages','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Signed-in users reach tables only through the rules below; signed-out visitors get nothing
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- ---------- Platform ----------
create policy admins_self on public.platform_admins for select to authenticated
  using (user_id = auth.uid());

create policy clinics_read on public.clinics for select to authenticated
  using (public.is_platform_admin() or public.is_member(id));
create policy clinics_admin on public.clinics for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy clinics_owner_update on public.clinics for update to authenticated
  using (public.has_role(id, array['owner']::public.staff_role[]))
  with check (public.has_role(id, array['owner']::public.staff_role[]));

-- Owners must not change their own status, licence check or subscription
create or replace function public.tg_clinic_owner_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is null then return new; end if;  -- setup scripts and server jobs
  if not public.is_platform_admin() and (
       new.status is distinct from old.status or new.license_verified is distinct from old.license_verified
       or new.subscription_expires_on is distinct from old.subscription_expires_on or new.license_no is distinct from old.license_no) then
    raise exception 'only ARKdev can change clinic status, licence or subscription';
  end if;
  return new;
end $$;
create trigger clinics_owner_guard before update on public.clinics
for each row execute function public.tg_clinic_owner_guard();

create policy subs_admin on public.subscription_payments for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy subs_owner_read on public.subscription_payments for select to authenticated
  using (public.has_role(clinic_id, array['owner']::public.staff_role[]));

-- ---------- Staff ----------
create policy staff_read on public.staff for select to authenticated
  using (public.is_platform_admin() or public.is_member(clinic_id));
create policy staff_admin on public.staff for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy staff_owner on public.staff for all to authenticated
  using (public.has_role(clinic_id, array['owner']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner']::public.staff_role[]));

-- An owner can't remove the last active owner or verify licences
create or replace function public.tg_staff_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_platform_admin() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then raise exception 'deactivate staff instead of deleting'; end if;
  if tg_op = 'UPDATE' and new.license_verified is distinct from old.license_verified then
    raise exception 'only ARKdev verifies licences';
  end if;
  if tg_op = 'INSERT' and (new.license_verified or new.role = 'owner') then
    raise exception 'only ARKdev adds owners and verifies licences';
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and (new.role <> 'owner' or not new.active)
     and not exists (select 1 from public.staff where clinic_id = old.clinic_id and role = 'owner' and active and id <> old.id) then
    raise exception 'a clinic needs at least one active owner';
  end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and old.role <> 'owner' then
    raise exception 'only ARKdev adds owners';
  end if;
  if new.can_prescribe and new.role = 'reception' then
    raise exception 'reception cannot prescribe';
  end if;
  return new;
end $$;
create trigger staff_guard before insert or update or delete on public.staff
for each row execute function public.tg_staff_guard();

-- ---------- Clinic setup: everyone in the clinic reads, owner manages ----------
do $$
declare t text;
begin
  foreach t in array array['services','doctor_schedules','time_off','expense_categories'] loop
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using (public.is_member(clinic_id))', t);
    execute format('create policy %1$s_owner on public.%1$I for all to authenticated
                      using (public.has_role(clinic_id, array[''owner'']::public.staff_role[]))
                      with check (public.has_role(clinic_id, array[''owner'']::public.staff_role[]))', t);
  end loop;
end $$;

create policy templates_read on public.message_templates for select to authenticated
  using (clinic_id is null or public.is_member(clinic_id));
create policy templates_owner on public.message_templates for all to authenticated
  using (clinic_id is not null and public.has_role(clinic_id, array['owner']::public.staff_role[]))
  with check (clinic_id is not null and public.has_role(clinic_id, array['owner']::public.staff_role[]));

-- ---------- Front desk data: owner, doctor, reception ----------
-- No DELETE policies: records are archived, cancelled or voided instead.
create policy patients_read on public.patients for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy patients_insert on public.patients for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy patients_update on public.patients for update to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));

create policy packages_read on public.packages for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy packages_insert on public.packages for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[])
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and public.same_clinic('public.staff', doctor_id, clinic_id)
              and public.same_clinic('public.services', service_id, clinic_id));
create policy packages_update on public.packages for update to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[])
              and public.same_clinic('public.staff', doctor_id, clinic_id));

create policy appts_read on public.appointments for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy appts_insert on public.appointments for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[])
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and public.same_clinic('public.staff', doctor_id, clinic_id)
              and public.same_clinic('public.services', service_id, clinic_id)
              and public.same_clinic('public.packages', package_id, clinic_id));
create policy appts_update on public.appointments for update to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[])
              and public.same_clinic('public.staff', doctor_id, clinic_id)
              and public.same_clinic('public.services', service_id, clinic_id)
              and public.same_clinic('public.packages', package_id, clinic_id));

create policy messages_read on public.messages for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy messages_insert on public.messages for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[])
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and exists (select 1 from public.patients p where p.id = patient_id and p.whatsapp_consent));
create policy messages_update on public.messages for update to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));

-- ---------- Medical record: owner and doctor only ----------
create policy alerts_rw on public.medical_alerts for all to authenticated
  using (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[])
              and public.same_clinic('public.patients', patient_id, clinic_id));

create policy consult_read on public.consultations for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[]));
create policy consult_insert on public.consultations for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[])
              and doctor_id = public.my_staff_id(clinic_id)
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and public.same_clinic('public.appointments', appointment_id, clinic_id)
              and public.same_clinic('public.packages', package_id, clinic_id));
-- Only the doctor who started it can edit an open consultation
create policy consult_update on public.consultations for update to authenticated
  using (doctor_id = public.my_staff_id(clinic_id) and public.has_role(clinic_id, array['owner','doctor']::public.staff_role[]))
  with check (doctor_id = public.my_staff_id(clinic_id));

create policy corrections_read on public.consultation_corrections for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[]));
create policy corrections_insert on public.consultation_corrections for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[])
              and created_by = public.my_staff_id(clinic_id)
              and public.same_clinic('public.consultations', consultation_id, clinic_id));

create policy rx_read on public.prescriptions for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[]));
-- Only staff marked as allowed to prescribe, as themselves
create policy rx_insert on public.prescriptions for insert to authenticated
  with check (doctor_id = public.my_staff_id(clinic_id)
              and exists (select 1 from public.staff s where s.id = doctor_id and s.can_prescribe and s.role in ('owner','doctor'))
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and public.same_clinic('public.consultations', consultation_id, clinic_id));

create policy files_read on public.attachments for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[]));
create policy files_insert on public.attachments for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','doctor']::public.staff_role[])
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and public.same_clinic('public.consultations', consultation_id, clinic_id)
              and split_part(storage_path, '/', 1) = clinic_id::text);

-- ---------- Money ----------
create policy invoices_read on public.invoices for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy invoices_insert on public.invoices for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','reception']::public.staff_role[])
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and public.same_clinic('public.appointments', appointment_id, clinic_id)
              and public.same_clinic('public.packages', package_id, clinic_id)
              and public.same_clinic('public.services', service_id, clinic_id));
create policy invoices_void on public.invoices for update to authenticated
  using (public.has_role(clinic_id, array['owner','reception']::public.staff_role[]))
  with check (public.has_role(clinic_id, array['owner','reception']::public.staff_role[]));

create policy payments_read on public.payments for select to authenticated
  using (public.has_role(clinic_id, array['owner','doctor','reception']::public.staff_role[]));
create policy payments_insert on public.payments for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','reception']::public.staff_role[])
              and public.same_clinic('public.invoices', invoice_id, clinic_id)
              and public.same_clinic('public.patients', patient_id, clinic_id)
              and received_by = public.my_staff_id(clinic_id)
              and (not is_refund or public.has_role(clinic_id, array['owner']::public.staff_role[])));

create policy expenses_read on public.expenses for select to authenticated
  using (public.has_role(clinic_id, array['owner']::public.staff_role[]));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.has_role(clinic_id, array['owner','reception']::public.staff_role[])
              and created_by = public.my_staff_id(clinic_id));

-- ---------- History: readable by owner, written only by the system ----------
create policy audit_owner_read on public.audit_log for select to authenticated
  using (public.has_role(clinic_id, array['owner']::public.staff_role[]));
revoke insert, update, delete on public.audit_log from authenticated;

-- ---------- File storage ----------
-- Private bucket. Paths: <clinic_id>/patients/<patient_id>/<file>  and  <clinic_id>/logo/<file>
insert into storage.buckets (id, name, public)
values ('clinic-files', 'clinic-files', false)
on conflict (id) do nothing;

create policy clinic_files_medical on storage.objects for all to authenticated
  using (bucket_id = 'clinic-files' and (storage.foldername(name))[2] = 'patients'
         and public.has_role(((storage.foldername(name))[1])::uuid, array['owner','doctor']::public.staff_role[]))
  with check (bucket_id = 'clinic-files' and (storage.foldername(name))[2] = 'patients'
         and public.has_role(((storage.foldername(name))[1])::uuid, array['owner','doctor']::public.staff_role[]));

create policy clinic_files_logo_read on storage.objects for select to authenticated
  using (bucket_id = 'clinic-files' and (storage.foldername(name))[2] = 'logo'
         and (public.is_member(((storage.foldername(name))[1])::uuid) or public.is_platform_admin()));
create policy clinic_files_logo_write on storage.objects for insert to authenticated
  with check (bucket_id = 'clinic-files' and (storage.foldername(name))[2] = 'logo'
         and public.has_role(((storage.foldername(name))[1])::uuid, array['owner']::public.staff_role[]));


-- =====================================================================
-- ArkClinic v0.2 — default message templates + FAKE demo clinic
-- Nile Physio & Rehab: 2 physiotherapists, 1 receptionist, 8 patients.
-- Demo data only. Never put real patients on the free plan.
-- =====================================================================

-- ---------- WhatsApp templates for every clinic ----------
insert into public.message_templates (clinic_id, kind, lang, body) values
(null, 'confirmation', 'en', 'Hello {patient}, your appointment at {clinic} with {doctor} is confirmed for {date} at {time}.'),
(null, 'confirmation', 'ar', 'أهلاً {patient}، تم تأكيد موعدك في {clinic} مع {doctor} يوم {date} الساعة {time}.'),
(null, 'reminder',     'en', 'Reminder: {patient}, you have an appointment at {clinic} with {doctor} on {date} at {time}.'),
(null, 'reminder',     'ar', 'تذكير: {patient}، لديك موعد في {clinic} مع {doctor} يوم {date} الساعة {time}.'),
(null, 'cancellation', 'en', 'Hello {patient}, your appointment at {clinic} on {date} at {time} has been cancelled. Reply to book a new time.'),
(null, 'cancellation', 'ar', 'أهلاً {patient}، تم إلغاء موعدك في {clinic} يوم {date} الساعة {time}. راسلنا لحجز موعد جديد.'),
(null, 'reschedule',   'en', 'Hello {patient}, your appointment at {clinic} with {doctor} has moved to {date} at {time}.'),
(null, 'reschedule',   'ar', 'أهلاً {patient}، تم تغيير موعدك في {clinic} مع {doctor} إلى يوم {date} الساعة {time}.');

-- ---------- Date helpers (Cairo time) ----------
create function pg_temp.d(n int default 0) returns date language sql as $$ select (now() at time zone 'Africa/Cairo')::date - n $$;
create function pg_temp.at(n int, t time) returns timestamptz language sql as $$ select ((pg_temp.d(n) + t)::timestamp at time zone 'Africa/Cairo') $$;

-- ---------- Clinic ----------
insert into public.clinics (id, name, name_ar, specialty, address, address_ar, map_url, latitude, longitude, phone, whatsapp_phone,
                            working_hours, license_no, license_verified, status, subscription_expires_on) values
('c0000000-0000-4000-8000-000000000001', 'Nile Physio & Rehab', 'نايل للعلاج الطبيعي والتأهيل', 'physiotherapy',
 '14 El-Merghany St, Heliopolis, Cairo', '١٤ شارع الميرغني، مصر الجديدة، القاهرة',
 'https://maps.google.com/?q=30.0911,31.3226', 30.091100, 31.322600, '0222900000', '201000000000',
 '{"sat":["12:00","21:00"],"sun":["12:00","21:00"],"mon":["12:00","21:00"],"tue":["12:00","21:00"],"wed":["12:00","21:00"],"thu":["12:00","18:00"],"fri":null}',
 'DEMO-CL-0001', true, 'active', pg_temp.d(0) + 365);

insert into public.subscription_payments (clinic_id, amount_piasters, method, paid_on, covers_until, note) values
('c0000000-0000-4000-8000-000000000001', 1299 * 100 * 12, 'bank_transfer', pg_temp.d(20), pg_temp.d(0) + 365, 'Demo: 12-month subscription');

-- ---------- Staff (logins are created from the app) ----------
insert into public.staff (id, clinic_id, full_name, full_name_ar, role, email, phone, license_no, license_verified, can_prescribe) values
('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Dr. Ahmed Samir',  'د. أحمد سمير',  'owner',     'ahmed.demo@example.com', '01000000001', 'DEMO-PT-1001', true,  true),
('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Dr. Rana Mostafa', 'د. رنا مصطفى', 'doctor',    'rana.demo@example.com',  '01000000002', 'DEMO-PT-1002', true,  true),
('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Aya Mahmoud',      'آية محمود',    'reception', 'aya.demo@example.com',   '01000000003', null,           false, false);

insert into public.services (id, clinic_id, name, name_ar, description, price_piasters, duration_min) values
('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Initial assessment', 'تقييم أولي',       'Full physiotherapy assessment and plan', 60000, 45),
('b0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Physio session',     'جلسة علاج طبيعي', 'Standard treatment session',            35000, 45),
('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Shockwave',          'موجات تصادمية',    'Shockwave therapy',                     70000, 30),
('b0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'Dry needling',       'إبر جافة',         'Dry needling session',                  40000, 30),
('b0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'Home visit',         'زيارة منزلية',     'Session at the patient''s home',        80000, 60);

-- Sunday = 0 … Saturday = 6. Friday off.
insert into public.doctor_schedules (clinic_id, doctor_id, weekday, starts_at, ends_at)
select 'c0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, w::smallint, '12:00'::time, case when w = 4 then '18:00'::time else '20:00'::time end
from unnest(array[6,0,1,2,3,4]) w
union all
select 'c0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, w::smallint, '12:00'::time, case when w = 4 then '18:00'::time else '21:00'::time end
from unnest(array[6,0,1,2,3,4]) w;

insert into public.time_off (clinic_id, doctor_id, starts_at, ends_at, reason) values
('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', pg_temp.at(-10, '00:00'), pg_temp.at(-12, '00:00'), 'Conference');

insert into public.expense_categories (clinic_id, name)
select 'c0000000-0000-4000-8000-000000000001'::uuid, n from unnest(array['Rent','Salaries','Supplies','Utilities','Maintenance','Marketing']) n
on conflict do nothing;

-- ---------- Patients ----------
insert into public.patients (id, clinic_id, full_name, gender, birth_date, phone, preferred_lang, whatsapp_consent, consent_at, created_at) values
('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'منى عادل',      'female', '1985-03-12', '01011110001', 'ar', true,  now() - interval '30 days', now() - interval '30 days'),
('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Karim Fathy',   'male',   '1996-07-02', '01011110002', 'en', true,  now() - interval '40 days', now() - interval '40 days'),
('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'نور حسن',       'female', '1971-11-20', '01011110003', 'ar', true,  now() - interval '25 days', now() - interval '25 days'),
('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'Youssef Ibrahim','male',  '2001-05-09', '01011110004', 'en', true,  now() - interval '10 days', now() - interval '10 days'),
('d0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'سلمى إبراهيم',  'female', '2004-09-15', '01011110004', 'ar', true,  now() - interval '10 days', now() - interval '10 days'),
('d0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000001', 'مصطفى كمال',    'male',   '1958-01-30', '01011110006', 'ar', true,  now() - interval '50 days', now() - interval '50 days'),
('d0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000001', 'ليلى عبد الله', 'female', '1966-06-18', '01011110007', 'ar', false, null,                      now() - interval '2 days'),
('d0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000001', 'Omar Nabil',    'male',   '1990-02-25', '01011110008', 'en', true,  now(),                     now());

insert into public.medical_alerts (clinic_id, patient_id, label, level) values
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000006', 'On blood thinner (warfarin): no dry needling', 'high'),
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'ACL reconstruction 6 weeks ago: follow surgeon limits', 'medium'),
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', 'Type 2 diabetes', 'medium'),
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', 'Allergic to penicillin', 'high');

-- ---------- Packages ----------
insert into public.packages (id, clinic_id, patient_id, doctor_id, service_id, name, sessions_total, price_piasters, started_on) values
('70000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Low back pain — 10 sessions', 10, 300000, pg_temp.d(14)),
('70000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'Knee rehab after ACL — 12 sessions', 12, 360000, pg_temp.d(30)),
('70000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'Frozen shoulder — 10 sessions', 10, 300000, pg_temp.d(24)),
('70000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Stroke rehab — 12 sessions', 12, 360000, pg_temp.d(40));

-- Past completed sessions (session counts fill in automatically: 3, 7, 5, 9)
insert into public.appointments (clinic_id, patient_id, doctor_id, service_id, package_id, starts_at, ends_at, status, arrived_at, called_at, completed_at)
select 'c0000000-0000-4000-8000-000000000001'::uuid, p.patient, p.doctor, 'b0000000-0000-4000-8000-000000000002'::uuid, p.pkg,
       pg_temp.at(2 + 3 * k, p.t), pg_temp.at(2 + 3 * k, p.t) + interval '45 minutes', 'completed',
       pg_temp.at(2 + 3 * k, p.t), pg_temp.at(2 + 3 * k, p.t), pg_temp.at(2 + 3 * k, p.t) + interval '45 minutes'
from (values
  ('d0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, '70000000-0000-4000-8000-000000000001'::uuid, '13:00'::time, 3),
  ('d0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, '70000000-0000-4000-8000-000000000002'::uuid, '14:00'::time, 7),
  ('d0000000-0000-4000-8000-000000000003'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, '70000000-0000-4000-8000-000000000003'::uuid, '15:00'::time, 5),
  ('d0000000-0000-4000-8000-000000000006'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, '70000000-0000-4000-8000-000000000004'::uuid, '16:00'::time, 9)
) as p(patient, doctor, pkg, t, n)
cross join lateral generate_series(0, p.n - 1) k;

-- Nour's sessions with the physio record (pain 8 → 4, SPADI 72 → 51)
insert into public.consultations (clinic_id, patient_id, doctor_id, appointment_id, package_id, complaint, diagnosis, treatment, vitals, specialty_data, status, locked_at, created_at)
select a.clinic_id, a.patient_id, a.doctor_id, a.id, a.package_id,
       'Right shoulder pain and stiffness', 'Adhesive capsulitis, right shoulder (stage 2)',
       'Hot pack, ultrasound, joint mobilisation, home exercises',
       jsonb_build_object('bp', '130/85', 'pulse', 78),
       jsonb_build_object(
         'pain', v.pain,
         'rom', jsonb_build_array(
            jsonb_build_object('joint', 'Shoulder R', 'movement', 'Flexion', 'degrees', v.flex),
            jsonb_build_object('joint', 'Shoulder R', 'movement', 'External rotation', 'degrees', v.er)),
         'exercises', jsonb_build_array(
            jsonb_build_object('name', 'Pendulum', 'sets', 3, 'reps', 10),
            jsonb_build_object('name', 'Wall climb', 'sets', 3, 'reps', 10)),
         'home_program', 'Pendulum and wall climb, twice a day.',
         'outcome_tool', 'SPADI', 'outcome_score', v.spadi),
       'locked', a.completed_at, a.starts_at
from (select *, row_number() over (order by starts_at) rn from public.appointments
      where package_id = '70000000-0000-4000-8000-000000000003') a
join (values (1, 8, 90, 20, 72), (2, 7, 98, 24, 67), (3, 6, 108, 28, 61), (4, 5, 116, 32, 56), (5, 4, 122, 36, 51))
     as v(rn, pain, flex, er, spadi) on v.rn = a.rn;

-- ---------- Today's schedule ----------
insert into public.appointments (id, clinic_id, patient_id, doctor_id, service_id, package_id, starts_at, ends_at, is_walk_in, status, arrived_at, called_at, completed_at, queue_pos) values
('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', pg_temp.at(0,'12:00'), pg_temp.at(0,'12:45'), false, 'completed', pg_temp.at(0,'11:55'), pg_temp.at(0,'12:00'), pg_temp.at(0,'12:45'), null),
('f0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000003', pg_temp.at(0,'13:00'), pg_temp.at(0,'13:45'), false, 'in_consultation', pg_temp.at(0,'12:50'), pg_temp.at(0,'13:00'), null, null),
('f0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', null,                                    pg_temp.at(0,'14:00'), pg_temp.at(0,'14:45'), false, 'waiting', pg_temp.at(0,'13:40'), null, null, 1),
('f0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', null,                                    pg_temp.at(0,'14:10'), null,                 true,  'waiting', pg_temp.at(0,'14:05'), null, null, 2),
('f0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000001', pg_temp.at(0,'15:00'), pg_temp.at(0,'15:45'), false, 'reserved', null, null, null, null),
('f0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000004', pg_temp.at(0,'16:00'), pg_temp.at(0,'16:45'), false, 'reserved', null, null, null, null),
('f0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', null,                                    pg_temp.at(0,'17:00'), pg_temp.at(0,'17:45'), false, 'reserved', null, null, null, null),
('f0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000004', null,                                    pg_temp.at(0,'18:00'), pg_temp.at(0,'18:30'), false, 'cancelled', null, null, null, null);

-- Next week's follow-ups
insert into public.appointments (clinic_id, patient_id, doctor_id, service_id, package_id, starts_at, ends_at, status) values
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000003', pg_temp.at(-2,'15:00'), pg_temp.at(-2,'15:45'), 'reserved'),
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', pg_temp.at(-2,'14:00'), pg_temp.at(-2,'14:45'), 'reserved');

-- ---------- Money ----------
insert into public.invoices (id, clinic_id, patient_id, package_id, service_id, description, total_piasters, created_at) values
('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'Low back pain — 10 sessions', 300000, pg_temp.at(14,'13:00')),
('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Knee rehab after ACL — 12 sessions', 360000, pg_temp.at(30,'14:00')),
('e0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002', 'Frozen shoulder — 10 sessions', 300000, pg_temp.at(24,'15:00')),
('e0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000006', '70000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000002', 'Stroke rehab — 12 sessions', 360000, pg_temp.at(40,'16:00'));

insert into public.payments (clinic_id, invoice_id, patient_id, method, amount_piasters, paid_at, reference) values
('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'instapay',      150000, pg_temp.at(14,'13:05'), 'IPN-4471'),
('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', 'pos',           360000, pg_temp.at(30,'14:05'), 'POS-88120'),
('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003', 'cash',          150000, pg_temp.at(24,'15:05'), null),
('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000006', 'bank_transfer', 200000, pg_temp.at(40,'16:05'), 'TRX-5521'),
('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000006', 'cash',          100000, pg_temp.at(0,'12:30'),  null);

-- Today's walk-in shockwave, paid by card
insert into public.invoices (id, clinic_id, patient_id, appointment_id, service_id, description, total_piasters, created_at) values
('e0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000008', 'f0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000003', 'Shockwave', 70000, pg_temp.at(0,'14:06'));
insert into public.payments (clinic_id, invoice_id, patient_id, method, amount_piasters, paid_at, reference) values
('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000008', 'pos', 70000, pg_temp.at(0,'14:06'), 'POS-90233');

insert into public.expenses (clinic_id, category, description, method, amount_piasters, spent_on) values
('c0000000-0000-4000-8000-000000000001', 'Rent',      'Monthly rent',               'bank_transfer', 1800000, pg_temp.d(5)),
('c0000000-0000-4000-8000-000000000001', 'Salaries',  'Reception salary',           'bank_transfer',  900000, pg_temp.d(5)),
('c0000000-0000-4000-8000-000000000001', 'Supplies',  'Ultrasound gel and towels',  'cash',            85000, pg_temp.d(3)),
('c0000000-0000-4000-8000-000000000001', 'Utilities', 'Electricity',                'cash',           120000, pg_temp.d(1)),
('c0000000-0000-4000-8000-000000000001', 'Supplies',  'Kinesio tape',               'cash',            45000, pg_temp.d(0));

insert into public.messages (clinic_id, patient_id, appointment_id, kind, lang, status, sent_at) values
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000005', 'reminder', 'ar', 'read',      now() - interval '20 hours'),
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000006', 'f0000000-0000-4000-8000-000000000006', 'reminder', 'ar', 'delivered', now() - interval '20 hours'),
('c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000008', 'cancellation', 'ar', 'sent', now() - interval '3 hours');


