# RecoverAI + HealthGuru setup

This update keeps the existing Supabase authentication, patient/doctor roles, check-ins, recovery plans, alerts, and clinician approval workflow. It adds a secure Supabase Edge Function for Gemini so the Gemini API key is never sent to the browser.

## What was added

- **HealthGuru patient chat**: answers using the signed-in patient's clinician-approved recovery plans and recent check-ins. Draft plans are deliberately excluded.
- **Discharge document extraction**: reads PDF files (up to 10 MB), TXT files, or pasted text and converts explicit instructions into a structured recovery-plan draft. Every extracted plan is saved with `status: draft` for clinician review.
- **Doctor AI summaries**: assigned doctors can generate a factual summary of a patient's available plans, check-ins, and alerts from the Patients page.
- **Server-side Gemini key**: the key is read only by the Edge Function.
- **No database migration is required** for these additions; the existing `recovery_plans`, `checkins`, `alerts`, `profiles`, and `doctor_patient_assignments` tables are reused.

## 1. Configure the frontend

Copy `.env.example` to `.env` and fill in your Supabase project URL and publishable/anon key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Do not put the Gemini key in `.env`, a `VITE_` variable, or any frontend file.

## 2. Set the Gemini Edge Function secret

In Supabase Dashboard → **Edge Functions → Secrets**, ensure this secret exists:

- `GEMINI_API_KEY` = your Google AI Studio Gemini API key

Optional model override:

- `GEMINI_MODEL` = `gemini-3.8-flash`

The function defaults to `gemini-3.8-flash`. If your Google AI Studio project does not have access to that model, set `GEMINI_MODEL` to a currently available model shown for your key in Google AI Studio.

## 3. Deploy the Edge Function

Install the Supabase CLI if needed, then run these commands from this project folder:

```bash
supabase login
supabase link --project-ref cibwaayebpbuegrbrund
supabase functions deploy healthguru
```

The function configuration in `supabase/config.toml` keeps JWT verification enabled. Requests also verify the signed-in user and role, and doctor summaries check the authenticated doctor's patient assignment before reading records.

To verify the secret is configured (the value is not displayed):

```bash
supabase secrets list
```

If you change the Edge Function code later, deploy it again with `supabase functions deploy healthguru`.

## 4. Run the app

```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal. The `.env` file must be in the same folder as `package.json`; restart Vite after changing it.

## 5. Quick test

1. Sign in as a **patient**.
2. Open **Documents**. Upload a PDF/TXT discharge document or paste its text. Submit it and confirm a draft appears under Recovery plans.
3. Open **Assistant** and ask a question about an approved recovery plan. If there is no approved plan, HealthGuru should say that it cannot find patient-specific information in the approved records.
4. Sign in as the assigned **doctor**.
5. Open **Patients** and select **Generate AI care summary** for an assigned patient.
6. Confirm the existing manual clinician approval workflow still works for draft plans.

## Supported document inputs

- PDF: read by Gemini from the PDF bytes; maximum 10 MB.
- TXT: read as text.
- Pasted text: supported.
- DOC/DOCX: export to PDF or copy/paste the text first.

## Safety and privacy notes

- Gemini is called only from the Supabase Edge Function. Never expose `GEMINI_API_KEY` in React or browser environment variables.
- HealthGuru is not a diagnostic or prescribing system and must not replace the treating clinician's instructions.
- The patient chatbot only receives the signed-in patient's approved plans and recent check-ins. The doctor summary endpoint checks that the authenticated doctor is assigned to the requested patient.
- AI-extracted instructions are drafts only. A clinician must verify them against the original discharge document before approval.
- This is a hackathon prototype. Do not use real patient-identifiable or highly sensitive medical data without completing the appropriate privacy, security, legal, and clinical reviews.

## Troubleshooting

- **Function not found / 404**: deploy it with `supabase functions deploy healthguru` and confirm the function appears in Supabase Dashboard → Edge Functions.
- **GEMINI_API_KEY is not configured**: add it under Edge Functions → Secrets and redeploy the function.
- **Gemini model error**: check model access in Google AI Studio and set `GEMINI_MODEL` to a model your key can use.
- **401 / session error**: sign out and back in, then retry.
- **Doctor cannot summarize**: verify the doctor account has a row in `doctor_patient_assignments` for that patient and the assignment RLS policy allows that doctor to read it.
