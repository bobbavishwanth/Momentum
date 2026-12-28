"use client";
import {useEffect,useLayoutEffect,useRef,type ReactNode} from "react";
import {usePathname,useSearchParams} from "next/navigation";
import {ArrowLeft} from "lucide-react";

const sections:Record<string,string>={"/":"Today","/inbox":"Inbox","/all":"All tasks","/upcoming":"Upcoming","/projects":"Projects","/calendar":"Calendar","/recurring":"Recurring","/habits":"Habits","/goals":"Goals","/focus":"Focus"};

export function useEditorRoute(){
 const query=useSearchParams(),path=usePathname();
 const page=query.get("page"),id=query.get("id");
 const origin=useRef<{name:string;scroll:number}|null>(null);
 function open(name:string,values:Record<string,string|undefined>={}){
   const params=new URLSearchParams({page:name});
   for(const [key,value] of Object.entries(values))if(value)params.set(key,value);
   const trigger=document.activeElement;
   origin.current={name:trigger?.getAttribute("aria-label")||trigger?.textContent?.trim()||"",scroll:window.scrollY};
   window.history.pushState({fromWorkspace:true},"",path+"?"+params);
 }
 function close(){
   if(location.pathname!==path||new URLSearchParams(location.search).toString()!==query.toString())return;
   if(window.history.state?.fromWorkspace)window.history.back();
   else window.history.replaceState(null,"",path);
 }
 useLayoutEffect(()=>{
   if(page||!origin.current)return;
   const {name,scroll}=origin.current;
   origin.current=null;
   const buttons=document.querySelectorAll<HTMLButtonElement>(".page-content button");
   Array.from(buttons).find(b=>name&&(b.getAttribute("aria-label")||b.textContent?.trim())===name)?.focus({preventScroll:true});
   window.scrollTo(0,scroll);
 },[page]);
 return {page,id,query,open,close};
}

export function MissingEditor({loading,error,onClose}:{loading:boolean;error:string;onClose:()=>void}){
 return <EditorPage title={loading?"Loading…":"Unavailable"} onClose={onClose}>
   {!loading&&<p role="alert">{error||"This item is no longer available."}</p>}
 </EditorPage>;
}

export default function EditorPage({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}){
 const path=usePathname();
 const ref=useRef<HTMLElement>(null);
 useLayoutEffect(()=>{
   const previous=document.title;
   document.title=title+" · Momentum";
   window.scrollTo(0,0);
   ref.current?.querySelector<HTMLElement>("input:not(:disabled),textarea:not(:disabled),.editor-actions button")?.focus({preventScroll:true});
   return ()=>{document.title=previous};
 },[title]);
 useEffect(()=>{
   function escape(e:KeyboardEvent){if(e.key==="Escape"&&!busy&&!e.defaultPrevented)onClose()}
   document.addEventListener("keydown",escape);
   return ()=>document.removeEventListener("keydown",escape);
 },[onClose,busy]);
 return <section ref={ref} className="editor-page" aria-labelledby="editor-title">
   <header className="page-heading">
     <div><button type="button" className="page-back" onClick={onClose} disabled={busy}><ArrowLeft size={17}/>{sections[path]||"Back"}</button>
     <h1 id="editor-title">{title}</h1></div>
   </header>
   {children}
 </section>;
}
