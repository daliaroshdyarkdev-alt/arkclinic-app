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
