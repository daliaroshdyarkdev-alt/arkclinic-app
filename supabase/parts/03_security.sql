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
