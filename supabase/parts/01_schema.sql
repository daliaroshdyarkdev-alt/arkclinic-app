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
