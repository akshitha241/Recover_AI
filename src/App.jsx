import React, { useCallback, useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { Activity, AlertTriangle, CalendarDays, CheckCircle2, ClipboardList, FileText, HeartPulse, Home, LogOut, MessageCircle, ShieldCheck, Stethoscope, Users, Upload, LoaderCircle } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from './supabase'
import './app.css'

const today = () => new Date().toISOString().slice(0, 10)
const errorText = (e) => e?.message || 'Something went wrong. Please try again.'

async function callHealthGuru(body) {
  const { data, error } = await supabase.functions.invoke('healthguru', { body })
  if (error) {
    let message = error.message
    try { const payload = await error.context?.clone?.().json(); if (payload?.error) message = payload.error } catch {}
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  return data || {}
}

function App() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState('')
  const navigate = useNavigate()

  const notify = (message) => { setToast(message); window.setTimeout(() => setToast(''), 3500) }

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    let alive = true
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (error) notify(error.message)
      if (!alive) return
      setSession(data.session)
      if (data.session?.user) await loadProfile(data.session.user.id, alive)
      setLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) { setProfile(null); setLoading(false) }
      else { setLoading(true); setTimeout(async () => { if (alive) { await loadProfile(next.user.id, alive); setLoading(false) } }, 0) }
    })
    return () => { alive = false; listener.subscription.unsubscribe() }
  }, [])

  async function loadProfile(id, alive = true) {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', id).single()
    if (!alive) return
    if (error) { notify(`Could not load profile: ${error.message}`); return }
    setProfile(data)
  }

  const signOut = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) notify(error.message)
    else { setProfile(null); setSession(null); navigate('/'); notify('Signed out.') }
  }

  if (!supabase) return <main className="center-page"><section className="auth-card"><h1>RecoverAI setup needed</h1><p>Add your Supabase URL and publishable key to the <code>.env</code> file, then restart the development server.</p><code>VITE_SUPABASE_URL=...<br/>VITE_SUPABASE_ANON_KEY=...</code></section></main>
  if (loading) return <main className="center-page"><LoaderCircle className="spin"/><p>Loading your secure workspace…</p></main>

  return <>
    {!session ? <Routes><Route path="*" element={<AuthPage notify={notify}/>} /></Routes> : !profile ? <main className="center-page"><section className="auth-card"><h2>Setting up your profile</h2><p>Your account exists, but its profile could not be loaded. Check that the database setup SQL ran successfully.</p><button onClick={() => loadProfile(session.user.id)}>Retry</button><button className="secondary" onClick={signOut}>Sign out</button></section></main> : <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-icon"><HeartPulse/></span><span><b>RecoverAI</b><small>RECOVERY, SUPPORTED</small></span></div>
        <div className="workspace-label">{profile.role === 'doctor' ? 'CARE TEAM WORKSPACE' : 'PATIENT WORKSPACE'}</div>
        <nav>
          {profile.role === 'doctor' ? <><NavLink to="/doctor"><Home/>Overview</NavLink><NavLink to="/doctor/patients"><Users/>Patients</NavLink><NavLink to="/doctor/alerts"><AlertTriangle/>Alerts</NavLink></> : <><NavLink to="/patient"><Home/>Overview</NavLink><NavLink to="/patient/plan"><ClipboardList/>Recovery plan</NavLink><NavLink to="/patient/documents"><FileText/>Documents</NavLink><NavLink to="/patient/check-in"><Activity/>Daily check-in</NavLink><NavLink to="/patient/history"><CalendarDays/>History</NavLink><NavLink to="/patient/assistant"><MessageCircle/>Assistant</NavLink></>}
        </nav>
        <div className="sidebar-bottom"><div className="user-mini"><span className="avatar">{(profile.full_name || session.user.email || 'U').slice(0,1).toUpperCase()}</span><span><b>{profile.full_name || 'RecoverAI user'}</b><small>{profile.role === 'doctor' ? 'Care team' : 'Patient'}</small></span></div><button className="logout" onClick={signOut}><LogOut size={17}/> Sign out</button></div>
      </aside>
      <main className="main-area"><header className="topbar"><span>RecoverAI / {profile.role === 'doctor' ? 'Care team' : 'Patient portal'}</span><span className="secure"><ShieldCheck size={16}/> Secure workspace</span></header>
        <Routes>
          {profile.role === 'patient' ? <>
            <Route path="/" element={<Navigate to="/patient" replace/>}/><Route path="/patient" element={<PatientDashboard profile={profile} notify={notify}/>}/><Route path="/patient/plan" element={<PatientPlans profile={profile} notify={notify}/>}/><Route path="/patient/documents" element={<PatientDocuments profile={profile} notify={notify}/>}/><Route path="/patient/check-in" element={<PatientCheckin profile={profile} notify={notify}/>}/><Route path="/patient/history" element={<PatientHistory profile={profile}/>}/><Route path="/patient/assistant" element={<Assistant profile={profile}/>}/><Route path="*" element={<Navigate to="/patient" replace/>}/>
          </> : <>
            <Route path="/" element={<Navigate to="/doctor" replace/>}/><Route path="/doctor" element={<DoctorDashboard notify={notify}/>}/><Route path="/doctor/patients" element={<DoctorPatients/>}/><Route path="/doctor/alerts" element={<DoctorAlerts notify={notify}/>}/><Route path="*" element={<Navigate to="/doctor" replace/>}/>
          </>}
        </Routes>
      </main>
      {toast && <div className="toast">{toast}</div>}
      <div className="safety-footer">RecoverAI supports recovery communication; it does not diagnose, prescribe, or replace professional medical care. This prototype is not continuously monitored.</div>
    </div>}
  </>
}

function AuthPage({ notify }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setMessage('')
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } })
        if (error) throw error
        if (!data.session) setMessage('Account created. Check your email to confirm your address, then sign in.')
        else notify('Your patient account is ready.')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      }
    } catch (e2) { setMessage(errorText(e2)) } finally { setBusy(false) }
  }
  return <main className="auth-layout"><section className="auth-intro"><div className="brand light"><span className="brand-icon"><HeartPulse/></span><span><b>RecoverAI</b><small>RECOVERY, SUPPORTED</small></span></div><p className="eyebrow">CARE THAT CONTINUES AT HOME</p><h1>Recovery deserves support beyond the hospital.</h1><p>Keep discharge information organized, share daily updates, and help your care team stay informed.</p><div className="auth-points"><span><ShieldCheck/> Patient-centred information</span><span><Activity/> Daily recovery check-ins</span><span><Stethoscope/> Clinician review workflow</span></div></section><section className="auth-card"><div className="eyebrow">{mode === 'login' ? 'WELCOME BACK' : 'GET STARTED'}</div><h2>{mode === 'login' ? 'Sign in to RecoverAI' : 'Create your patient account'}</h2><p className="muted">{mode === 'login' ? 'Access your personal recovery workspace.' : 'New registrations are patient accounts. Doctor access is assigned by an administrator.'}</p><form onSubmit={submit}>{mode === 'signup' && <label>Full name<input value={name} onChange={e=>setName(e.target.value)} required autoComplete="name"/></label>}<label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required autoComplete="email"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength="6" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'}/></label><button className="primary-btn full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button></form>{message && <div className="notice">{message}</div>}<p className="auth-switch">{mode === 'login' ? 'New to RecoverAI?' : 'Already have an account?'} <button onClick={()=>{setMode(mode==='login'?'signup':'login');setMessage('')}}>{mode==='login'?'Create an account':'Sign in'}</button></p><small className="fine-print">For prototype use only. Do not use this application for emergency care or as a substitute for your surgical team’s instructions.</small></section></main>
}

function usePatientData(patientId) {
  const [data,setData]=useState({plans:[],checkins:[],alerts:[],loading:true,error:''})
  const refresh=useCallback(async()=>{
    if(!patientId)return
    setData(d=>({...d,loading:true,error:''}))
    const [p,c,a]=await Promise.all([
      supabase.from('recovery_plans').select('*').eq('patient_id',patientId).order('created_at',{ascending:false}),
      supabase.from('checkins').select('*').eq('patient_id',patientId).order('created_at',{ascending:false}),
      supabase.from('alerts').select('*').eq('patient_id',patientId).order('created_at',{ascending:false})
    ])
    const err=p.error||c.error||a.error
    setData({plans:p.data||[],checkins:c.data||[],alerts:a.data||[],loading:false,error:err?.message||''})
  },[patientId])
  useEffect(()=>{refresh()},[refresh])
  return {...data,refresh}
}
function PageHead({eyebrow,title,desc,action}) { return <div className="page-head"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{desc}</p></div>{action}</div> }
function Stat({label,value,sub,icon:Icon}) { return <div className="stat-card"><div className="stat-label">{label}<Icon size={18}/></div><strong>{value}</strong><small>{sub}</small></div> }
function LoadingOrError({loading,error}) { if(loading)return <p className="muted">Loading records…</p>; if(error)return <div className="notice error">{error}</div>; return null }


function PatientDashboard({ profile }) {
  const d = usePatientData(profile.id)

  const approvedPlans = d.plans.filter(p => p.status === 'approved')
  const plan = approvedPlans[0]

  const today = new Date().toLocaleDateString()

  const completedToday = d.checkins.some(c =>
    new Date(c.created_at).toLocaleDateString() === today
  )

  const instructions = Array.isArray(plan?.instructions)
    ? plan.instructions
    : []

  const reminders = Array.isArray(plan?.reminders)
    ? plan.reminders
    : []

  const getInstruction = item => {
    if (typeof item === 'string') return item

    return (
      item.instruction ||
      item.task ||
      item.title ||
      item.description ||
      item.activity ||
      JSON.stringify(item)
    )
  }

  const getTiming = item => {
    if (typeof item === 'string') {
      return 'Follow the timing in your discharge instructions'
    }

    const timing = [
      item.day || item.day_number,
      item.time || item.timing,
      item.frequency
    ].filter(Boolean)

    return timing.length
      ? timing.join(' · ')
      : 'Follow the timing in your discharge instructions'
  }

  const getCategory = item => {
    if (typeof item === 'string') return 'General'

    return item.category || 'General'
  }

  return (
    <div className="content">
      <PageHead
        eyebrow="PATIENT OVERVIEW"
        title={`Welcome, ${(profile.full_name || 'there').split(' ')[0]}`}
        desc="Your personalized recovery reminders and updates."
        action={<span className="status-pill">Personal workspace</span>}
      />

      <div className="hero">
        <div>
          <span className="eyebrow">YOUR RECOVERY COMPANION</span>
          <h2>Small steps. Steady progress.</h2>
          <p>Your reminders are based on the recovery plan reviewed by your doctor.</p>
          <NavLink className="primary-btn" to="/patient/check-in">
            Complete today's check-in
          </NavLink>
        </div>
        <HeartPulse size={76} />
      </div>

      <LoadingOrError loading={d.loading} error={d.error} />

      {!d.loading && (
        <>
          <div className="stats-grid">
            <Stat
              label="CHECK-INS"
              value={d.checkins.length}
              sub="Your submitted updates"
              icon={Activity}
            />
            <Stat
              label="LATEST PAIN SCORE"
              value={d.checkins[0]?.pain_level ?? '—'}
              sub="Self-reported out of 10"
              icon={HeartPulse}
            />
            <Stat
              label="APPROVED PLANS"
              value={approvedPlans.length}
              sub="Doctor-approved recovery plans"
              icon={ClipboardList}
            />
            <Stat
              label="OPEN ALERTS"
              value={d.alerts.filter(a => a.status === 'open').length}
              sub="Visible to your care team"
              icon={AlertTriangle}
            />
          </div>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">PERSONALIZED CARE</span>
                <h3>Today's recovery reminders</h3>
                <p className="muted">
                  Instructions from your doctor's approved recovery plan.
                </p>
              </div>
              <span className="status-pill">
                {plan ? 'Approved plan' : 'Awaiting approval'}
              </span>
            </div>

            {plan && instructions.length > 0 ? (
              instructions.map((item, index) => (
                <div className="record-row" key={index}>
                  <div>
                    <b>{getInstruction(item)}</b>
                    <small style={{ display: 'block', marginTop: 5 }}>
                      {getCategory(item)} · {getTiming(item)}
                    </small>
                  </div>
                  <span className="status-pill">Care task</span>
                </div>
              ))
            ) : (
              <div className="notice warning">
                Your recovery instructions will appear here after your doctor
                reviews and approves your discharge document.
              </div>
            )}

            {plan && reminders.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <span className="eyebrow">EXTRACTED REMINDERS</span>
                <h3>Remember to</h3>

                {reminders.map((item, index) => (
                  <div className="record-row" key={index}>
                    <div>
                      <b>{item.title || 'Recovery reminder'}</b>
                      <p style={{ margin: '5px 0' }}>
                        {item.instruction || ''}
                      </p>
                      <small>
                        {[
                          item.date,
                          item.time,
                          item.frequency
                        ].filter(Boolean).join(' · ') ||
                          'Timing not specified in the document'}
                      </small>
                    </div>
                    <span className="status-pill">Reminder</span>
                  </div>
                ))}
              </div>
            )}

            <p className="fine-print">
              Follow your doctor's approved instructions and original discharge
              paperwork. These reminders are displayed when you open the app;
              they are not background notifications.
            </p>

            <NavLink to="/patient/plan">View complete recovery plan →</NavLink>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">DAILY MONITORING</span>
                <h3>Daily recovery check-in</h3>
              </div>
              <span className="status-pill">
                {completedToday ? 'Completed' : 'Pending'}
              </span>
            </div>

            <p>
              {completedToday
                ? "You've submitted today's recovery update. Keep following your approved plan."
                : 'Remember to report your pain, temperature, swelling and wound condition today.'}
            </p>

            {!completedToday && (
              <NavLink className="primary-btn" to="/patient/check-in">
                Submit today's check-in
              </NavLink>
            )}
          </section>

          <div className="two-col">
            <section className="panel">
              <h3>Recent check-ins</h3>
              {d.checkins.slice(0, 4).map(c => (
                <div className="record-row" key={c.id}>
                  <b>{new Date(c.created_at).toLocaleString()}</b>
                  <span>
                    Pain {c.pain_level}/10 · {c.temperature ?? '—'}°C · {c.swelling || '—'}
                  </span>
                </div>
              ))}
              {!d.checkins.length && (
                <p className="muted">No check-ins yet.</p>
              )}
            </section>

            <section className="panel">
              <h3>Recovery plan status</h3>
              {plan ? (
                <>
                  <span className="status-pill">Approved</span>
                  <h4>{plan.title}</h4>
                  <p className="muted">
                    {instructions.length} instructions and {reminders.length} reminders.
                  </p>
                  <NavLink to="/patient/plan">View plan →</NavLink>
                </>
              ) : (
                <p className="muted">
                  No approved plan is available yet.
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

function PatientCheckin({profile,notify}) {
  const [form,setForm]=useState({pain_level:3,temperature:'',swelling:'No change',wound_status:'No change',symptoms:'',notes:''}); const [busy,setBusy]=useState(false)
  const change=(k,v)=>setForm(f=>({...f,[k]:v}))
  const submit=async(e)=>{e.preventDefault();setBusy(true);const row={patient_id:profile.id,pain_level:Number(form.pain_level),temperature:form.temperature===''?null:Number(form.temperature),swelling:form.swelling,wound_status:form.wound_status,symptoms:form.symptoms.split(',').map(x=>x.trim()).filter(Boolean),notes:form.notes};const {error}=await supabase.from('checkins').insert(row);setBusy(false);if(error)notify(error.message);else{notify('Your check-in has been saved.');setForm({pain_level:3,temperature:'',swelling:'No change',wound_status:'No change',symptoms:'',notes:''})}}
  return <div className="content narrow"><PageHead eyebrow="DAILY CHECK-IN" title="How are you feeling today?" desc="Share what you are experiencing so your care team has an update."/><form className="panel form" onSubmit={submit}><label>Pain level: <b>{form.pain_level}/10</b><input type="range" min="0" max="10" value={form.pain_level} onChange={e=>change('pain_level',e.target.value)}/></label><label>Temperature (°C)<input type="number" step="0.1" min="30" max="45" value={form.temperature} onChange={e=>change('temperature',e.target.value)} placeholder="If measured"/></label><label>Swelling<select value={form.swelling} onChange={e=>change('swelling',e.target.value)}>{['No change','None','Mild','Moderate','Rapidly increasing','Not sure'].map(x=><option key={x}>{x}</option>)}</select></label><label>Wound appearance (your observation)<select value={form.wound_status} onChange={e=>change('wound_status',e.target.value)}>{['No change','Looks better','Redness','Fluid/discharge','Worsening','Not sure'].map(x=><option key={x}>{x}</option>)}</select></label><label>Symptoms (comma separated)<input value={form.symptoms} onChange={e=>change('symptoms',e.target.value)} placeholder="Describe symptoms you noticed"/></label><label>Additional notes<textarea rows="4" value={form.notes} onChange={e=>change('notes',e.target.value)} placeholder="Anything else your care team should know?"/></label><div className="notice warning">This check-in is not monitored continuously and is not an emergency service. For severe, rapidly worsening, or emergency symptoms, seek urgent medical care or contact local emergency services.</div><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Submit check-in'}</button></form></div>
}
function PatientHistory({profile}) { const d=usePatientData(profile.id); const rows=[...d.checkins].reverse().map(c=>({...c,date:new Date(c.created_at).toLocaleDateString()})); return <div className="content"><PageHead eyebrow="RECOVERY TIMELINE" title="Your history" desc="Your submitted recovery updates."/><LoadingOrError loading={d.loading} error={d.error}/><section className="panel"><h3>Check-in history</h3>{rows.length?<div className="table-wrap"><table><thead><tr><th>Date</th><th>Pain</th><th>Temperature</th><th>Swelling</th><th>Wound</th><th>Notes</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.date}</td><td>{r.pain_level}/10</td><td>{r.temperature??'—'}°C</td><td>{r.swelling}</td><td>{r.wound_status}</td><td>{r.notes||'—'}</td></tr>)}</tbody></table></div>:<p className="muted">No check-ins recorded yet.</p>}</section><section className="panel"><h3>Pain score trend</h3><div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={rows}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date"/><YAxis domain={[0,10]}/><Tooltip/><Area dataKey="pain_level" stroke="#397be8" fill="#dceaff"/></AreaChart></ResponsiveContainer></div></section></div> }
function PatientPlans({profile,notify}) { const d=usePatientData(profile.id); return <div className="content"><PageHead eyebrow="YOUR CARE" title="Recovery plans" desc="Plans submitted for your care team to review."/><LoadingOrError loading={d.loading} error={d.error}/>{d.plans.map(p=><section className="panel plan-card" key={p.id}><div className="panel-head"><div><span className="eyebrow">{p.source_document_name||'RECOVERY PLAN'}</span><h3>{p.title}</h3></div><span className="status-pill">{p.status}</span></div>{p.status!=='approved'&&<div className="notice warning">This plan is a draft and has not been approved by your care team. Do not rely on it as medical guidance.</div>}<ol>{(Array.isArray(p.instructions)?p.instructions:[]).map((x,i)=><li key={i}>{typeof x==='string'?x:JSON.stringify(x)}</li>)}</ol></section>)}{!d.plans.length&&!d.loading&&<section className="panel"><p className="muted">No recovery plans yet. You can submit your discharge instructions for clinician review under Documents.</p></section>}</div> }
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.readAsDataURL(file)
  })
}

function PatientDocuments({profile,notify}) {
  const [file,setFile]=useState(null),[text,setText]=useState(''),[busy,setBusy]=useState(false),[uncertainties,setUncertainties]=useState([])
  const d=usePatientData(profile.id)
  const submit=async(e)=>{
    e.preventDefault(); setBusy(true); setUncertainties([])
    try {
      let payload={action:'extract',documentText:text.trim()}
      if(file){
        if(file.size>10*1024*1024) throw new Error('Please choose a PDF under 10 MB.')
        if(file.type==='application/pdf'||file.name.toLowerCase().endsWith('.pdf')) payload={...payload,documentBase64:await fileToBase64(file),mimeType:'application/pdf'}
        else if(file.type==='text/plain'||file.name.toLowerCase().endsWith('.txt')) payload={...payload,documentText:(text.trim()?text+'\n\n':'')+(await file.text())}
        else throw new Error('Automatic reading supports PDF and TXT files. For DOC/DOCX, export as PDF or paste the text.')
      }
      const data=await callHealthGuru(payload)
      if(!Array.isArray(data.instructions)||!data.instructions.length) throw new Error('No clear recovery instructions were found. Please check the document or paste the relevant text.')
     const { error: saveError } = await supabase.from('recovery_plans').insert({
  patient_id: profile.id,
  title: data.title || file?.name || 'Discharge instructions',
  source_document_name: file?.name || 'Pasted discharge text',
  instructions: data.instructions,
  reminders: data.reminders || [],
  uncertainties: data.uncertainties || [],
  status: 'draft'
})
      if(saveError) throw saveError
      setUncertainties(data.uncertainties||[]); setText(''); setFile(null); notify('HealthGuru extracted the instructions and submitted a draft for clinician review.'); d.refresh()
    } catch(err){notify(errorText(err))} finally {setBusy(false)}
  }
  return <div className="content"><PageHead eyebrow="DOCUMENT CENTER" title="Discharge documents" desc="HealthGuru can read a PDF or text file and prepare a draft for your clinician to review."/><div className="two-col"><form className="panel form" onSubmit={submit}><h3>Extract discharge instructions</h3><p className="muted">PDF and TXT are supported. You can also paste text. AI-extracted instructions are always saved as an unapproved draft.</p><label>Choose a PDF or TXT file<input type="file" accept=".pdf,.txt,application/pdf,text/plain" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>{file&&<p className="muted">Selected: {file.name} · {(file.size/1024/1024).toFixed(2)} MB</p>}<label>Or paste discharge instructions<textarea rows="9" value={text} onChange={e=>setText(e.target.value)} placeholder="Paste text from your original discharge paperwork. Keep the original document for verification."/></label><div className="notice warning">Please verify every extracted item against your original paperwork. HealthGuru may miss or misread details; only your clinician can approve this plan.</div><button className="primary-btn" disabled={busy||(!file&&!text.trim())}>{busy?'HealthGuru is reading…':'Extract and submit for clinician review'}</button>{uncertainties.length>0&&<div className="notice warning"><b>Items needing clarification</b><ul>{uncertainties.map((x,i)=><li key={i}>{x}</li>)}</ul></div>}</form><section className="panel"><h3>Submitted plans</h3>{d.plans.map(p=><div className="record-row" key={p.id}><b>{p.title}</b><span>{p.status} · {new Date(p.created_at).toLocaleDateString()}</span></div>)}{!d.plans.length&&<p className="muted">No documents submitted.</p>}</section></div></div>
}

function Assistant({profile}) {
  const [question,setQuestion]=useState(''),[messages,setMessages]=useState([{role:'assistant',text:'Hi, I’m HealthGuru. I can help explain information in your clinician-approved recovery plan and help you prepare questions for your care team.'}]),[busy,setBusy]=useState(false)
  const send=async(e)=>{e?.preventDefault();const q=question.trim();if(!q||busy)return;setQuestion('');setMessages(m=>[...m,{role:'user',text:q}]);setBusy(true)
    try{const data=await callHealthGuru({action:'chat',question:q});setMessages(m=>[...m,{role:'assistant',text:data.answer||'I could not generate a response. Please try again.'}])}
    catch(err){setMessages(m=>[...m,{role:'assistant',text:`I couldn’t connect just now: ${errorText(err)}`}])}finally{setBusy(false)}
  }
  return <div className="content narrow"><PageHead eyebrow="RECOVERY ASSISTANT" title="HealthGuru" desc="Your AI recovery companion, grounded in your approved plan and recent check-ins."/><section className="panel"><div className="notice warning">HealthGuru does not diagnose, prescribe, change your care instructions, or monitor emergencies. For severe or rapidly worsening symptoms, seek urgent medical care or contact local emergency services.</div><div className="healthguru-messages" aria-live="polite">{messages.map((m,i)=><div key={i} className={`healthguru-message ${m.role}`}><b>{m.role==='assistant'?'HealthGuru':'You'}</b><p>{m.text}</p></div>)}{busy&&<div className="healthguru-message assistant"><b>HealthGuru</b><p>Thinking…</p></div>}</div><form className="healthguru-compose" onSubmit={send}><label htmlFor="healthguru-question">Your question</label><textarea id="healthguru-question" rows="3" value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ask about your approved recovery plan or prepare a question for your clinician…"/><button className="primary-btn" disabled={busy||!question.trim()}>{busy?'Sending…':'Send to HealthGuru'}</button></form></section></div>
}


function useDoctorData() {
  const [data, setData] = useState({
    patients: [],
    plans: [],
    checkins: [],
    alerts: [],
    patientsWithoutCheckinToday: [],
    loading: true,
    error: ''
  })

  const refresh = useCallback(async () => {
    setData(d => ({ ...d, loading: true, error: '' }))

    try {
      const { data: auth, error: authError } = await supabase.auth.getUser()

      if (authError || !auth.user) {
        throw new Error('Please sign in again.')
      }

      const { data: assignments, error: assignmentError } = await supabase
        .from('doctor_patient_assignments')
        .select('patient_id')
        .eq('doctor_id', auth.user.id)
        .eq('status', 'approved')

      if (assignmentError) throw assignmentError

      const ids = [...new Set((assignments || []).map(x => x.patient_id))]

      if (!ids.length) {
        setData({
          patients: [],
          plans: [],
          checkins: [],
          alerts: [],
          patientsWithoutCheckinToday: [],
          loading: false,
          error: ''
        })
        return
      }

      const [p, pl, c, a] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name')
          .in('id', ids),

        supabase
          .from('recovery_plans')
          .select('*')
          .in('patient_id', ids)
          .order('created_at', { ascending: false }),

        supabase
          .from('checkins')
          .select('*')
          .in('patient_id', ids)
          .order('created_at', { ascending: false }),

        supabase
          .from('alerts')
          .select('*')
          .in('patient_id', ids)
          .order('created_at', { ascending: false })
      ])

      const err = p.error || pl.error || c.error || a.error

      if (err) throw err

      const patients = p.data || []
      const checkins = c.data || []

      const today = new Date().toLocaleDateString()

      const patientsWithoutCheckinToday = patients.filter(patient => {
        return !checkins.some(checkin =>
          checkin.patient_id === patient.id &&
          new Date(checkin.created_at).toLocaleDateString() === today
        )
      })

      setData({
        patients,
        plans: pl.data || [],
        checkins,
        alerts: a.data || [],
        patientsWithoutCheckinToday,
        loading: false,
        error: ''
      })

    } catch (error) {
      setData(d => ({
        ...d,
        loading: false,
        error: errorText(error)
      }))
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { ...data, refresh }
}

function DoctorDashboard({ notify }) {
  const d = useDoctorData()
  const [requests, setRequests] = useState([])
  const [requestLoading, setRequestLoading] = useState(true)
  const [actionId, setActionId] = useState('')

  const loadRequests = async () => {
    setRequestLoading(true)

    try {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Please sign in again.')

      const { data: assignments, error } = await supabase
        .from('doctor_patient_assignments')
        .select('id, patient_id, created_at')
        .eq('doctor_id', auth.user.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })

      if (error) throw error

      const patientIds = (assignments || []).map(a => a.patient_id)

      let profiles = []

      if (patientIds.length) {
        const { data, error: profileError } = await supabase
          .from('profiles')
          .select('id, full_name')
          .in('id', patientIds)

        if (profileError) throw profileError
        profiles = data || []
      }

      setRequests((assignments || []).map(a => ({
        ...a,
        profiles: profiles.find(p => p.id === a.patient_id)
      })))
    } catch (e) {
      notify(errorText(e))
    } finally {
      setRequestLoading(false)
    }
  }

  useEffect(() => {
    loadRequests()
  }, [])

  const reviewRequest = async (id, status) => {
    setActionId(id)

    try {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Please sign in again.')

      const { error } = await supabase
        .from('doctor_patient_assignments')
        .update({ status })
        .eq('id', id)
        .eq('doctor_id', auth.user.id)
        .eq('status', 'pending')

      if (error) throw error

      notify(status === 'approved'
        ? 'Patient assignment approved.'
        : 'Patient request rejected.')

      await loadRequests()
      d.refresh()
    } catch (e) {
      notify(errorText(e))
    } finally {
      setActionId('')
    }
  }

  const approvePlan = async (planId) => {
    setActionId(planId)

    try {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Please sign in again.')

      const { error } = await supabase
        .from('recovery_plans')
        .update({
          status: 'approved',
          approved_by: auth.user.id,
          approved_at: new Date().toISOString()
        })
        .eq('id', planId)
        .eq('status', 'draft')

      if (error) throw error

      notify('Plan approved. Verify all instructions against the original discharge paperwork.')
      d.refresh()
    } catch (e) {
      notify(errorText(e))
    } finally {
      setActionId('')
    }
  }

  const draftPlans = d.plans.filter(p => p.status === 'draft')

  return (
    <div className="content">
      <PageHead
        eyebrow="CARE TEAM OVERVIEW"
        title="Care team dashboard"
        desc="Review patient requests, recovery plans and updates."
      />

      <LoadingOrError loading={d.loading} error={d.error}/>

      <div className="stats-grid">
        <Stat label="ASSIGNED PATIENTS" value={d.patients.length}
          sub="Authorized assignments" icon={Users}/>
        <Stat label="PENDING REQUESTS" value={requests.length}
          sub="Awaiting your approval" icon={ClipboardList}/>
        <Stat label="OPEN ALERTS"
          value={d.alerts.filter(a => a.status === 'open').length}
          sub="Require review" icon={AlertTriangle}/>
        <Stat label="CHECK-INS" value={d.checkins.length}
          sub="Patient-reported updates" icon={Activity}/>
      </div>

      <section className="panel">
        <h3>Pending patient requests</h3>

        {requestLoading && <p className="muted">Loading requests...</p>}

        {!requestLoading && requests.map(r => (
          <div className="record-row" key={r.id}>
            <div>
              <b>{r.profiles?.full_name || 'New patient'}</b>
              <small>
                Requested {new Date(r.created_at).toLocaleString()}
              </small>
            </div>
            <div className="action-group">
              <button className="primary-btn"
                disabled={actionId === r.id}
                onClick={() => reviewRequest(r.id, 'approved')}>
                Approve
              </button>
              <button className="secondary"
                disabled={actionId === r.id}
                onClick={() => reviewRequest(r.id, 'rejected')}>
                Reject
              </button>
            </div>
          </div>
        ))}

        {!requestLoading && !requests.length &&
          <p className="muted">No pending patient requests.</p>}
      </section>
      
<section className="panel">
  <div className="panel-head">
    <div>
      <span className="eyebrow">DAILY FOLLOW-UP</span>
      <h3>Patients without today's check-in</h3>
      <p className="muted">
        Patients who have not submitted a recovery update today.
      </p>
    </div>
    <span className="status-pill">
      {d.patientsWithoutCheckinToday.length} pending
    </span>
  </div>

  {d.patientsWithoutCheckinToday.length > 0 ? (
    d.patientsWithoutCheckinToday.map(patient => (
      <div className="record-row" key={patient.id}>
        <div>
          <b>{patient.full_name || 'Patient'}</b>
          <small>Today's check-in not received</small>
        </div>
        <span className="status-pill">Pending</span>
      </div>
    ))
  ) : (
    <p className="muted">
      All assigned patients have submitted today's check-in.
    </p>
  )}
</section>

      <div className="two-col">
        <section className="panel">
          <h3>Assigned patients</h3>
          {d.patients.map(p => (
            <div className="record-row" key={p.id}>
              <b>{p.full_name || 'Patient'}</b>
              <span>
                {d.checkins.filter(c => c.patient_id === p.id).length} check-ins
              </span>
            </div>
          ))}
          {!d.patients.length && !d.loading &&
            <p className="muted">No approved patients yet.</p>}
        </section>

        <section className="panel">
          <h3>Recent check-ins</h3>
          {d.checkins.slice(0, 5).map(c => (
            <div className="record-row" key={c.id}>
              <b>
                {d.patients.find(p => p.id === c.patient_id)?.full_name || 'Patient'}
              </b>
              <span>
                Pain {c.pain_level}/10 · {new Date(c.created_at).toLocaleString()}
              </span>
            </div>
          ))}
          {!d.checkins.length && !d.loading &&
            <p className="muted">No patient check-ins yet.</p>}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">CLINICAL REVIEW</span>
            <h3>Draft recovery plans</h3>
            <p className="muted">
              Review extracted instructions and reminders against the original document.
            </p>
          </div>
          <span className="status-pill">
            {draftPlans.length} awaiting review
          </span>
        </div>

        {draftPlans.map(p => {
          const instructions = Array.isArray(p.instructions)
            ? p.instructions
            : []

          const reminders = Array.isArray(p.reminders)
            ? p.reminders
            : []

          return (
            <div className="review-row" key={p.id}>
              <div style={{ width: '100%' }}>
                <h4>{p.title}</h4>

                <small>
                  {d.patients.find(x => x.id === p.patient_id)?.full_name || 'Patient'}
                  {' · '}
                  {p.source_document_name || 'No source name'}
                </small>

                <h4 style={{ marginTop: 16 }}>Extracted instructions</h4>

                {instructions.length ? (
                  <ol>
                    {instructions.map((item, i) => (
                      <li key={i} style={{ marginBottom: 8 }}>
                        {typeof item === 'string'
                          ? item
                          : (
                            <>
                              <b>{item.title || item.category || 'Recovery task'}</b>
                              <p>{item.instruction || item.task || item.description || ''}</p>
                              <small>
                                {[item.day, item.time || item.timing, item.frequency]
                                  .filter(Boolean).join(' · ')}
                              </small>
                            </>
                          )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted">No instructions extracted.</p>
                )}

                <h4 style={{ marginTop: 16 }}>Extracted reminders</h4>

                {reminders.length ? (
                  reminders.map((r, i) => (
                    <div className="record-row" key={i}>
                      <div>
                        <b>{r.title || 'Recovery reminder'}</b>
                        <p>{r.instruction || ''}</p>
                        <small>
                          {[r.date, r.time, r.frequency]
                            .filter(Boolean).join(' · ') ||
                            'Timing not specified in document'}
                        </small>
                      </div>
                      <span className="status-pill">AI extracted</span>
                    </div>
                  ))
                ) : (
                  <p className="muted">No separate reminders extracted.</p>
                )}

                <h4 style={{ marginTop: 16 }}>Uncertainties for clinician review</h4>

                {Array.isArray(p.uncertainties) && p.uncertainties.length ? (
                  <ul>
                    {p.uncertainties.map((u, i) => (
                      <li key={i}>{typeof u === 'string' ? u : JSON.stringify(u)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No uncertainties recorded.</p>
                )}

                <button
                  className="primary-btn"
                  disabled={actionId === p.id}
                  onClick={() => approvePlan(p.id)}
                >
                  {actionId === p.id ? 'Processing...' : 'Approve after clinical review'}
                </button>
              </div>
            </div>
          )
        })}

        {!draftPlans.length && !d.loading &&
          <p className="muted">No draft plans awaiting review.</p>}
      </section>
    </div>
  )
}


function DoctorPatients() {
  const d = useDoctorData();
  const [summaries, setSummaries] = useState({});
  const [busyId, setBusyId] = useState('');
  const [errors, setErrors] = useState({});

  const makeSummary = async (patientId) => {
    setBusyId(patientId);
    setErrors(x => ({ ...x, [patientId]: '' }));
    try {
      const data = await callHealthGuru({
        action: 'doctor_summary',
        patientId
      });
      setSummaries(x => ({
        ...x,
        [patientId]: data.summary || 'No summary returned.'
      }));
    } catch (e) {
      setErrors(x => ({ ...x, [patientId]: errorText(e) }));
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="content">
      <PageHead eyebrow="CARE TEAM" title="Assigned patients"
        desc="Only patients with approved assignments appear here."/>
      <LoadingOrError loading={d.loading} error={d.error}/>

      <section className="panel">
        {d.patients.map(p => (
          <div className="doctor-patient-ai" key={p.id}>
            <div className="record-row">
              <b>{p.full_name || 'Patient'}</b>
              <span>
                {d.checkins.filter(c => c.patient_id === p.id).length} check-ins ·
                {' '}{d.plans.filter(x => x.patient_id === p.id).length} plans
              </span>
            </div>

            <button className="secondary"
              disabled={busyId === p.id}
              onClick={() => makeSummary(p.id)}>
              {busyId === p.id ? 'Generating summary…' : 'Generate AI care summary'}
            </button>

            {errors[p.id] &&
              <div className="notice error">{errors[p.id]}</div>}

            {summaries[p.id] &&
              <div className="healthguru-summary">
                <b>HealthGuru · clinician review summary</b>
                <p>{summaries[p.id]}</p>
                <small>
                  AI-generated summary of available records. Verify against
                  the chart; it is not a diagnosis or clinical recommendation.
                </small>
              </div>}
          </div>
        ))}

        {!d.patients.length && !d.loading &&
          <p className="muted">No approved patients yet.</p>}
      </section>
    </div>
  );
}

function DoctorAlerts({notify}) { const d=useDoctorData();return <div className="content"><PageHead eyebrow="MONITORING" title="Alerts & reviews" desc="Review patient-reported alerts. These are not diagnoses or validated emergency thresholds."/><LoadingOrError loading={d.loading} error={d.error}/><section className="panel">{d.alerts.map(a=><div className="record-row" key={a.id}><div><b>{a.title}</b><p>{a.description||'No additional description.'}</p><small>{d.patients.find(p=>p.id===a.patient_id)?.full_name||'Patient'} · {a.severity} · {a.status}</small></div>{a.status==='open'&&<button className="secondary" onClick={async()=>{const {error}=await supabase.from('alerts').update({status:'reviewed',reviewed_at:new Date().toISOString()}).eq('id',a.id);if(error)notify(error.message);else{notify('Alert marked reviewed.');d.refresh()}}}>Mark reviewed</button>}</div>)}{!d.alerts.length&&!d.loading&&<p className="muted">No alerts found for assigned patients.</p>}</section></div> }

export default App
