"use client";
import { createContext, useContext, type ReactNode, useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { 
  ArrowRight, Calendar, CalendarDays, CheckCircle2, ChevronDown, Circle, Clock, 
  Folder, Inbox, Layers, ListTodo, LogOut, Menu, Moon, 
  Repeat2, Settings, Sun, Target, Timer, TrendingUp, X
} from "lucide-react";
import { api, ApiError, type User } from "@/lib/api";
import TaskWorkspace from "@/components/task-workspace";
import HabitsWorkspace from "@/components/habits-workspace";
import {browserTimezone,localDate} from "@/lib/tasks";

import {bootstrap, taskSections, WorkspaceCache} from "@/lib/workspace";

function SectionLoading() {
  return <div className="page-heading muted" role="status">Loading…</div>;
}

// Today uses the tasks and habits modules immediately. Load the other views on demand.
const CalendarWorkspace = dynamic(() => import("@/components/calendar-workspace"), { loading: SectionLoading });
const RecurrenceWorkspace = dynamic(() => import("@/components/recurrence-workspace"), { loading: SectionLoading });
const FocusWorkspace = dynamic(() => import("@/components/focus-workspace"), { loading: SectionLoading });
const GoalsWorkspace = dynamic(() => import("@/components/goals-workspace"), { loading: SectionLoading });
const InsightsWorkspace = dynamic(() => import("@/components/insights-workspace"), { loading: SectionLoading });

const nav = [
  { id:"today", label:"Today", icon: Calendar, description: "Your tasks and schedule for the day.", phase:2 },
  { id:"inbox", label:"Inbox", icon: Inbox, description: "Capture and organize incoming tasks.", phase:2 },
  { id:"upcoming", label:"Upcoming", icon: CalendarDays, description: "See deadlines and planned work in one place.", phase:2 },
  { id:"all", label:"All tasks", icon: ListTodo, description: "Browse all your tasks.", phase:2 },
  { id:"calendar", label:"Calendar", icon: Calendar, description: "Plan work with daily and weekly time blocks.", phase:3 },
  { id:"projects", label:"Projects", icon: Layers, description: "Group tasks around the things that matter.", phase:2 },
  { id:"recurring", label:"Recurring", icon: Repeat2, description: "Repeat work automatically.", phase:3 },
  { id:"focus", label:"Focus", icon: Timer, description: "Track focused work with persistent sessions.", phase:4 },
  { id:"habits", label:"Habits", icon: CheckCircle2, description: "Build consistent routines.", phase:4 },
  { id:"goals", label:"Goals", icon: Target, description: "Track measurable outcomes and milestones.", phase:4 },
  { id:"insights", label:"Insights", icon: TrendingUp, description: "Understand your time and progress.", phase:5 }
];
function Brand() { return <div className="brand"><div className="brand-mark"><span/><span/><span/></div><span>Momentum</span></div>; }
function displayDate() { return new Intl.DateTimeFormat("en", {weekday:"long",month:"long",day:"numeric"}).format(new Date()); }

function Auth({ onSuccess }: { onSuccess: (user:User)=>void }) {
  const [register,setRegister] = useState(false);
  const [name,setName] = useState("");
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(""); setBusy(true);
    try { onSuccess(await api<User>(register?"/auth/register":"/auth/login","POST",register?{name,email,password}:{email,password})); }
    catch(e) { setError(e instanceof Error?e.message:"Something went wrong."); }
    finally { setBusy(false); }
  }
  return <main className="auth-layout">
    <section className="auth-story">
      <Brand/>
    </section>
    <section className="auth-form-area">
      <div className="auth-form">
        <div className="mobile-brand"><Brand/></div>
        <h2>{register?"Create account.":"Welcome back."}</h2>
        <p className="muted">{register?"Start building your personal workspace.":"Sign in to your workspace."}</p>
        <form onSubmit={submit}>
          {register&&<label>Name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={80} placeholder="Your name"/></label>}
          <label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} placeholder="you@example.com"/></label>
          <label>Password<input type="password" autoComplete={register?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} required minLength={register?12:1} maxLength={128} placeholder={register?"At least 12 characters":"Your password"}/></label>
          {error&&<p className="error" role="alert">{error}</p>}
          <button type="submit" className="primary full" disabled={busy}>{busy?"Please wait…":register?"Create account":"Sign in"}<ArrowRight size={17}/></button>
        </form>
        <p className="auth-switch">{register?"Already have an account?":"New to Momentum?"} <button className="text-btn" onClick={()=>{setRegister(!register);setError("");setPassword("");}}>{register?"Sign in":"Create an account"}</button></p>
      </div>
    </section>
  </main>;
}

type PageState = {user:User; timezone:string; settings:ReactNode; cache:WorkspaceCache};
const PageContext = createContext<PageState|null>(null);

// Keep authentication, preferences and navigation mounted between App Router pages.
export function WorkspaceShell({children}:{children:ReactNode}) {
  const path=usePathname();
  const section=path==="/"?"today":path.slice(1);

  const [session,setSession] = useState<{cache:WorkspaceCache; timezone:string}|null>(null);
  const cache=session?.cache;
  const timezone=session?.timezone??"UTC";
  const user=cache?.user;
  const [loading,setLoading] = useState(true);
  const [failure,setFailure] = useState("");
  const [night,setNight] = useState(true);
  const [menu,setMenu] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const narrow = window.matchMedia("(max-width: 640px)");
    const resize = () => { if (!narrow.matches) setMenu(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(false);
    };
    closeButton.current?.focus();
    narrow.addEventListener("change", resize);
    document.addEventListener("keydown", escape);
    return () => {
      narrow.removeEventListener("change", resize);
      document.removeEventListener("keydown", escape);
      if (narrow.matches) opener.current?.focus();
    };
  }, [menu]);
  const [account,setAccount] = useState(false);
  const [signingOut,setSigningOut] = useState(false);
  const [timezoneInput,setTimezoneInput]=useState("UTC"),[savingZone,setSavingZone]=useState(false),[zoneMessage,setZoneMessage]=useState("");
  useEffect(()=>{
    if(!cache)return;
    window.addEventListener("momentum:planning-change",cache.invalidate);
    return ()=>window.removeEventListener("momentum:planning-change",cache.invalidate);
  },[cache]);
  useEffect(()=>{setAccount(false);setMenu(false);setZoneMessage("");setTimezoneInput(timezone);},[section,timezone]);
  async function saveZone(e:FormEvent){e.preventDefault();setSavingZone(true);setZoneMessage("");try{const proposed=timezoneInput.trim();new Intl.DateTimeFormat("en",{timeZone:proposed}).format();const response=await api<{timezone:string}>("/settings","PATCH",{timezone:proposed});cache?.resetTimezone();setSession(current=>current&&current.cache===cache?{cache,timezone:response.timezone}:current);setTimezoneInput(response.timezone);setZoneMessage("Time zone saved.");}catch(e){setZoneMessage(e instanceof Error?e.message:"Unable to save time zone.");}finally{setSavingZone(false);}}
  const opening=useRef(false);
  async function load() {
    if(opening.current)return;
    opening.current=true;
    setLoading(true);setFailure("");setSession(null);
    try {
      const page=new URLSearchParams(window.location.search).get("page");
      const data=await bootstrap(section,page,browserTimezone());
      const cache = new WorkspaceCache(data,
        () => setSession(current => current?.cache === cache ? null : current),
        timezone => setSession(current => current?.cache === cache ? {cache, timezone} : current)
      );
      setSession({cache,timezone:data.timezone});
      setTimezoneInput(data.timezone);
    } catch(e) {
      if(!(e instanceof ApiError)||e.status!==401)
        setFailure("Unable to open your workspace. Please try again.");
    } finally {
      opening.current=false;
      setLoading(false);
    }
  }
  useEffect(()=>{void load();setNight(localStorage.getItem("momentum-theme")!=="light");},[]);
  // A different tab may sign out or switch accounts while this shell stays mounted.
  useEffect(()=>{
    if(!user)return;
    let active=true;
    function checkSession(){
      if(document.visibilityState!=="visible")return;
      api<User>("/auth/me").then(current=>{
        if(!active)return;
        if(current.id!==user?.id)void load();
        else if(taskSections.includes(section))cache?.revalidate(section,timezone,localDate(new Date(),timezone),true);
        else cache?.invalidate();
      }).catch(error=>{
        if(active&&error instanceof ApiError&&error.status===401){setSession(null);}
      });
    }
    document.addEventListener("visibilitychange",checkSession);
    return ()=>{active=false;document.removeEventListener("visibilitychange",checkSession);};
  },[cache,section,timezone]);
  useEffect(()=>{document.documentElement.dataset.theme=night?"dark":"light";},[night]);
  function toggleTheme() { setNight(v=>{localStorage.setItem("momentum-theme",v?"light":"dark");return !v;}); }
  async function signOut() {
    setSigningOut(true); setFailure("");
    try {await api<void>("/auth/logout","POST");setSession(null);setMenu(false);setAccount(false);}
    catch(e){setFailure(e instanceof Error?e.message:"Unable to sign out.");}
    finally{setSigningOut(false);}
  }
  if(loading) return <div className="loading"><Brand/><span>Opening your workspace…</span></div>;
  if(!user&&failure) return <div className="loading"><Brand/><p role="alert">{failure}</p><button className="primary" onClick={load}>Try again</button></div>;
  if(!user||!cache) return <Auth onSuccess={load}/>;
  const initials=user.name.trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join("");
  const settings=<>
          <div className="page-heading"><div><h1>Settings<span className="brand-dot">.</span></h1><p className="muted">Manage your workspace and preferences.</p></div></div>
          <section className="panel settings-panel"><h2>Account</h2><p><strong>{user.name}</strong></p><p className="muted">{user.email}</p><button className="secondary" onClick={signOut} disabled={signingOut}><LogOut size={17}/>{signingOut?"Signing out…":"Sign out"}</button></section>
          <section className="panel settings-panel"><h2>Appearance</h2><p className="muted">Choose a theme for this browser.</p><button className="secondary" onClick={toggleTheme}>{night?<Sun size={17}/>:<Moon size={17}/>}Use {night?"light":"dark"} theme</button></section>
          <section className="panel settings-panel"><h2>Time zone</h2><p className="muted">Used for the calendar, daily task views and recurring tasks.</p><form className="zone-form" onSubmit={saveZone}><label className="zone-label">IANA time zone<input value={timezoneInput} onChange={e=>{setTimezoneInput(e.target.value);setZoneMessage("");}} list="timezone-options" required placeholder="Asia/Kolkata"/></label><datalist id="timezone-options">{[...new Set(["UTC",browserTimezone(),timezone,...(typeof Intl.supportedValuesOf==="function"?Intl.supportedValuesOf("timeZone"):[])])].map(z=><option value={z} key={z}/>)}</datalist><div className="zone-actions"><button type="button" className="secondary" onClick={()=>setTimezoneInput(browserTimezone())}>Use device zone</button><button type="submit" className="primary" disabled={savingZone}>{savingZone?"Saving…":"Save time zone"}</button></div>{zoneMessage&&<p className="muted" role="status">{zoneMessage}</p>}</form></section>
  </>;
  return <div className="workspace">
    {menu&&<button className="scrim" tabIndex={-1} aria-hidden="true" onClick={()=>setMenu(false)}/>}
    <aside id="workspace-nav" className={"sidebar "+(menu?"open":"")}>
      <div className="sidebar-top"><Brand/><button ref={closeButton} className="icon-btn mobile-close" onClick={()=>setMenu(false)} aria-label="Close navigation"><X size={20}/></button></div>
      <nav aria-label="Workspace navigation">
        
        {nav.map(n=><div key={n.id}>
          {n.id==="calendar"&&<p className="nav-heading">PLAN</p>}
          {n.id==="focus"&&<p className="nav-heading">TRACK</p>}
          <Link href={n.id==="today"?"/":"/"+n.id} onClick={()=>setMenu(false)} className={"nav-link "+(section===n.id?"active":"")} aria-current={section===n.id?"page":undefined}><n.icon size={19} strokeWidth={1.8}/>{n.label}</Link></div>)}
      </nav>
      <div className="sidebar-bottom"><Link className={"nav-link "+(section==="settings"?"active":"")} href="/settings" aria-label="Settings" title="Settings" aria-current={section==="settings"?"page":undefined} onClick={()=>setMenu(false)}><Settings size={19} strokeWidth={1.8}/></Link><div className="account-wrap">
       {account&&<div className="account-menu"><button onClick={signOut} disabled={signingOut}><LogOut size={17}/>{signingOut?"Signing out…":"Sign out"}</button></div>}
       <button className="account-btn" onClick={()=>setAccount(!account)} aria-expanded={account}><span className="avatar">{initials}</span><span className="account-info"><strong>{user.name}</strong><small>{user.email}</small></span><ChevronDown size={16}/></button>
      </div></div>
    </aside>
    <main className="workspace-main" inert={menu}>
      <header className="topbar"><div className="breadcrumb"><button ref={opener} aria-expanded={menu} aria-controls="workspace-nav" className="icon-btn mobile-menu" onClick={()=>setMenu(true)} aria-label="Open navigation"><Menu size={23}/></button><Brand/></div><button className="icon-btn" aria-label={night?"Use light theme":"Use dark theme"} onClick={toggleTheme}>{night?<Sun size={20}/>:<Moon size={20}/>}</button></header>
      <PageContext.Provider value={{user,timezone,settings,cache}}>
        <div className="page-content" key={section}>
          <div className="graphite-date">{new Intl.DateTimeFormat("en-GB",{timeZone:timezone,weekday:"long",month:"long",day:"numeric"}).format(new Date())}</div>
          {failure&&<p className="error" role="alert">{failure}</p>}
          {children}
        </div>
      </PageContext.Provider>
    </main>
  </div>;
}

export default function Workspace({section}:{section:string}) {
  const context=useContext(PageContext);
  if(!context)return null;
  const {user,timezone,settings,cache}=context;
  return <>
        {taskSections.includes(section)?<TaskWorkspace section={section} userName={user.name} userId={user.id} timezone={timezone} cache={cache}/>:section==="calendar"?<CalendarWorkspace timezone={timezone}/>:section==="recurring"?<RecurrenceWorkspace timezone={timezone}/>:section==="focus"?<FocusWorkspace timezone={timezone}/>:section==="goals"?<GoalsWorkspace/>:section==="habits"?<HabitsWorkspace timezone={timezone}/>:section==="insights"?<InsightsWorkspace timezone={timezone}/>:settings}
  </>;
}
