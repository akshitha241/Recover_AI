
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

const getEnv = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing environment variable: ${name}`)
  return value
}

async function callGemini(
  prompt: string,
  documentBase64?: string,
  mimeType = 'application/pdf',
) {
  const apiKey = getEnv('GEMINI_API_KEY')
  const model =
    Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash'

  const parts: any[] = [{ text: prompt }]

  if (documentBase64) {
    parts.push({
      inline_data: {
        mime_type: mimeType,
        data: documentBase64,
      },
    })
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096,
        },
      }),
    },
  )

  const result = await response.json()

  if (!response.ok) {
    console.error('Gemini error:', result)
    throw new Error(
      result?.error?.message || 'Gemini could not process the request.',
    )
  }

  const text = result?.candidates?.[0]?.content?.parts
    ?.map((part: any) => part.text || '')
    .join('')

  if (!text) throw new Error('Gemini returned an empty response.')

  return text
}

function parseJSON(text: string) {
  const cleaned = text
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim()

  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')

  if (start === -1 || end === -1) {
    throw new Error('The AI response was not valid JSON.')
  }

  return JSON.parse(cleaned.substring(start, end + 1))
}

async function generateReply(prompt: string) {
  return await callGemini(prompt)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405)
  }

  try {
    const supabaseUrl = getEnv('SUPABASE_URL')
    const supabaseKey = getEnv('SUPABASE_ANON_KEY')

    const authorization = req.headers.get('Authorization')
    if (!authorization) {
      return json({ error: 'You must sign in first.' }, 401)
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: { Authorization: authorization },
      },
    })

    const token = authorization.replace(/^Bearer\s+/i, '')
    const { data: authData, error: authError } =
      await supabase.auth.getUser(token)

    if (authError || !authData.user) {
      return json({ error: 'Your session is invalid. Please sign in again.' }, 401)
    }

    const user = authData.user

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, role')
      .eq('id', user.id)
      .single()

    if (profileError || !profile) {
      return json({ error: 'Your profile could not be found.' }, 403)
    }

    const body = await req.json()
    const action = body.action

    // --------------------------------------------------
    // 1. EXTRACT DISCHARGE INSTRUCTIONS
    // --------------------------------------------------

    if (action === 'extract') {
      if (profile.role !== 'patient') {
        return json({ error: 'Only patients can upload discharge documents.' }, 403)
      }

      const documentText = body.documentText || ''
      const documentBase64 = body.documentBase64
      const mimeType = body.mimeType || 'application/pdf'

      if (!documentText.trim() && !documentBase64) {
        return json({ error: 'Please upload a document or paste its text.' }, 400)
      }

      const prompt = `
You are HealthGuru, an AI recovery assistant that helps patients understand
their discharge instructions after surgery.

Read the supplied discharge document carefully.

Return ONLY valid JSON in this exact structure:

{
  "title": "Short document title",
  "instructions": [
    {
      "day": "Day 1 or the exact day stated",
      "category": "Medication, Wound Care, Activity, Diet, Follow-up, or General",
      "title": "Short task title",
      "instruction": "Simple patient-friendly explanation",
      "timing": "Exact timing if stated, otherwise null"
    }
  ],
  "reminders": [
    {
      "title": "Reminder title",
      "instruction": "What the patient needs to do",
      "date": null,
      "time": null,
      "frequency": null,
      "source_text": "Relevant wording from the document"
    }
  ],
  "warning_signs": [
    "Warning signs explicitly mentioned in the document"
  ],
  "follow_up": [
    "Follow-up instructions explicitly mentioned"
  ],
  "uncertainties": [
    "Anything unclear, missing, conflicting, or requiring clinician confirmation"
  ]
}

IMPORTANT SAFETY RULES:
- Never invent medicine names, doses, timings, durations, or instructions.
- Never create a medication schedule unless the document explicitly provides it.
- Do not assume a date or time. Use null when it is not specified.
- Preserve the original meaning of all clinical instructions.
- Convert complex wording into simple language without changing its meaning.
- Identify conflicting or unclear instructions in uncertainties.
- Include only information supported by the document.
- Do not diagnose or recommend changing medication.
- Reminders are suggestions for clinician review, not confirmed schedules.
- If a section has no information, return an empty array.
`

      const aiText = await callGemini(
        documentText.trim()
          ? `${prompt}\n\nDOCUMENT TEXT:\n${documentText}`
          : prompt,
        documentBase64,
        mimeType,
      )

      const extracted = parseJSON(aiText)

      if (!Array.isArray(extracted.instructions)) {
        throw new Error('The document could not be converted into recovery instructions.')
      }

      return json({
        title: extracted.title || 'Discharge instructions',
        instructions: extracted.instructions,
        reminders: Array.isArray(extracted.reminders)
          ? extracted.reminders
          : [],
        warning_signs: Array.isArray(extracted.warning_signs)
          ? extracted.warning_signs
          : [],
        follow_up: Array.isArray(extracted.follow_up)
          ? extracted.follow_up
          : [],
        uncertainties: Array.isArray(extracted.uncertainties)
          ? extracted.uncertainties
          : [],
      })
    }

    // --------------------------------------------------
    // 2. PATIENT HEALTHGURU CHAT
    // --------------------------------------------------

    if (action === 'chat') {
      if (profile.role !== 'patient') {
        return json({ error: 'This chat is available to patients only.' }, 403)
      }

      const message = String(body.message || '').trim()

      if (!message) {
        return json({ error: 'Please enter a message.' }, 400)
      }

      const { data: plans } = await supabase
        .from('recovery_plans')
        .select('title, instructions, created_at')
        .eq('patient_id', user.id)
        .eq('status', 'approved')
        .order('created_at', { ascending: false })
        .limit(3)

      const { data: checkins } = await supabase
        .from('checkins')
        .select('*')
        .eq('patient_id', user.id)
        .order('created_at', { ascending: false })
        .limit(5)

      const prompt = `
You are HealthGuru, a supportive post-surgery recovery assistant.

Patient name: ${profile.full_name || 'Patient'}

APPROVED RECOVERY PLANS:
${JSON.stringify(plans || [])}

RECENT PATIENT CHECK-INS:
${JSON.stringify(checkins || [])}

PATIENT MESSAGE:
${message}

Your responsibilities:
- Explain the patient's approved recovery instructions in simple language.
- Be calm, empathetic, respectful, and concise.
- Help the patient understand their recovery plan.
- Never diagnose a medical condition.
- Never prescribe medicines or recommend changing doses.
- Never contradict the clinician's approved instructions.
- If the patient reports severe symptoms, chest pain, difficulty breathing,
  fainting, uncontrolled bleeding, or another potentially urgent problem,
  tell them to seek emergency medical care immediately and contact their
  clinical team.
- For concerning but non-emergency symptoms, advise contacting their
  doctor or care team promptly.
- Never claim that a clinician has been notified unless the application
  explicitly confirms that an alert was created.
- Do not pretend that the chat is continuously monitored.
- If information is missing, say so and recommend asking the care team.

Reply naturally to the patient's message.
`

      const reply = await generateReply(prompt)
      return json({ reply })
    }

    // --------------------------------------------------
    // 3. DOCTOR PATIENT SUMMARY
    // --------------------------------------------------

    if (action === 'doctor_summary') {
      if (profile.role !== 'doctor') {
        return json({ error: 'Only doctors can access patient summaries.' }, 403)
      }

      const patientId = String(body.patientId || '')

      if (!patientId) {
        return json({ error: 'Patient ID is required.' }, 400)
      }

      const { data: assignment, error: assignmentError } = await supabase
        .from('doctor_patient_assignments')
        .select('id')
        .eq('doctor_id', user.id)
        .eq('patient_id', patientId)
        .eq('status', 'approved')
        .maybeSingle()

      if (assignmentError || !assignment) {
        return json({ error: 'You are not approved to access this patient.' }, 403)
      }

      const [patientResult, plansResult, checkinsResult, alertsResult] =
        await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name')
            .eq('id', patientId)
            .single(),

          supabase
            .from('recovery_plans')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .limit(5),

          supabase
            .from('checkins')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .limit(10),

          supabase
            .from('alerts')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .limit(10),
        ])

      if (patientResult.error) {
        throw new Error('Could not load patient information.')
      }

      const prompt = `
You are HealthGuru, an AI clinical-support assistant helping a doctor
review a patient's post-surgery recovery.

PATIENT:
${JSON.stringify(patientResult.data)}

RECOVERY PLANS:
${JSON.stringify(plansResult.data || [])}

RECENT CHECK-INS:
${JSON.stringify(checkinsResult.data || [])}

ALERTS:
${JSON.stringify(alertsResult.data || [])}

Create a concise clinical-support summary with:
1. Overall recovery information available.
2. Recent patient-reported symptoms and trends.
3. Outstanding alerts or concerns.
4. Recovery-plan adherence information, only if supported by the data.
5. Items the doctor may want to review.

Do not diagnose, prescribe, or make unsupported clinical conclusions.
Clearly distinguish patient-reported information from confirmed findings.
If data is missing, mention that it is unavailable.
`

      const summary = await generateReply(prompt)
      return json({ summary })
    }

    // --------------------------------------------------
    // 4. DOCTOR HEALTHGURU CHAT
    // --------------------------------------------------

    if (action === 'doctor_chat') {
      if (profile.role !== 'doctor') {
        return json({ error: 'Only doctors can use this assistant.' }, 403)
      }

      const patientId = String(body.patientId || '')
      const message = String(body.message || '').trim()

      if (!patientId || !message) {
        return json({ error: 'Patient ID and message are required.' }, 400)
      }

      const { data: assignment } = await supabase
        .from('doctor_patient_assignments')
        .select('id')
        .eq('doctor_id', user.id)
        .eq('patient_id', patientId)
        .eq('status', 'approved')
        .maybeSingle()

      if (!assignment) {
        return json({ error: 'You are not approved to access this patient.' }, 403)
      }

      const [patientResult, plansResult, checkinsResult, alertsResult] =
        await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name')
            .eq('id', patientId)
            .single(),

          supabase
            .from('recovery_plans')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .limit(5),

          supabase
            .from('checkins')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .limit(10),

          supabase
            .from('alerts')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .limit(10),
        ])

      const prompt = `
You are HealthGuru, an AI clinical-support assistant for a doctor.

PATIENT:
${JSON.stringify(patientResult.data || {})}

RECOVERY PLANS:
${JSON.stringify(plansResult.data || [])}

RECENT CHECK-INS:
${JSON.stringify(checkinsResult.data || [])}

ALERTS:
${JSON.stringify(alertsResult.data || [])}

DOCTOR'S QUESTION:
${message}

Help the doctor understand the available recovery information.
Be concise and evidence-based.
Identify relevant patient-reported trends and outstanding concerns.
Do not diagnose or prescribe.
Do not invent information or claim an alert has been sent.
Clearly state when the available records do not contain enough information.
`

      const reply = await generateReply(prompt)
      return json({ reply })
    }

    return json({ error: 'Unknown action.' }, 400)
  } catch (error) {
    console.error('HealthGuru function error:', error)

    return json(
      {
        error: error instanceof Error
          ? error.message
          : 'An unexpected server error occurred.',
      },
      500,
    )
  }
})
