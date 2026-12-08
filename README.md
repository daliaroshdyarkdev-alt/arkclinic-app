# ArkClinic app (v0.2 pilot)

Clinic management for small Egyptian clinics: bookings and queue, patient files, consultations,
packages, billing, expenses, WhatsApp reminders (manual), Arabic and English.
Built from *ArkClinic_Product_Requirements_v0.2*. Pilot specialty: physiotherapy.

- Front end: React + Vite, hosted on GitHub Pages.
- Back end: Supabase (Postgres, login, file storage). All security rules live in the database.
- Demo data only. Do not enter real patient data before the legal check (Egypt law 151/2020).

## Set up Supabase (once)

1. Create a project at supabase.com, region **Frankfurt (eu-central-1)**.
2. **SQL Editor > New query**: paste all of [`supabase/setup.sql`](supabase/setup.sql) and press **Run**.
   It creates the tables, security rules, file bucket and the demo clinic "Nile Physio & Rehab".
3. **Authentication > Sign In / Providers > Email**: turn **Confirm email** off.
4. **Authentication > URL Configuration**: set **Site URL** to the app address
   (`https://daliaroshdyarkdev-alt.github.io/arkclinic-app/`).
5. **Authentication > Users > Add user**: create your own ARKdev admin login, then in the SQL Editor run:
   ```sql
   insert into public.platform_admins (user_id)
   select id from auth.users where email = 'YOUR-EMAIL';
   ```
6. Copy **Project Settings > API**: the Project URL and the `anon` `public` key.
   Never use the `service_role` key in this app.

## Connect the app

Set two repository variables (GitHub > Settings > Secrets and variables > Actions > Variables):
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Then re-run the **Deploy to GitHub Pages** workflow.

## Demo logins

Sign in as the ARKdev admin, open the demo clinic, and use **Login** next to each staff member
(Dr. Ahmed Samir: owner, Dr. Rana Mostafa: doctor, Aya Mahmoud: reception) to give them an email and password.

## Run locally

```
npm install
npm run dev
```
Put the two values in a `.env.local` file (`VITE_SUPABASE_URL=...`, `VITE_SUPABASE_ANON_KEY=...`).

## Folders

- `supabase/parts/` – the database in four parts (schema, logic, security, demo data);
  `supabase/setup.sql` is all four joined.
- `src/pages/` – one file per screen; `src/lib/ar.js` – Arabic text.
