"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {api} from "@/lib/api";
import {type FocusState,focusRemaining,errorMessage} from "@/lib/execution";

export function useFocus(timezone:string){
 const query="?"+new URLSearchParams({timezone});
 const [state,setState]=useState<FocusState|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[now,setNow]=useState(0);
 const received=useRef(0),requestSerial=useRef(0),mutating=useRef(false),alive=useRef(true);
 const accept=useCallback((next:FocusState)=>{
   received.current=performance.now();setNow(received.current);setState(next);setError("");
 },[]);
 const sync=useCallback(async()=>{
  if(mutating.current)return;
  const serial=++requestSerial.current;
  try {const next=await api<FocusState>("/focus"+query);if(alive.current&&serial===requestSerial.current&&!mutating.current)accept(next);}
  catch(e){if(alive.current&&serial===requestSerial.current)setError(errorMessage(e));}
 },[accept,query]);
 useEffect(()=>{
   alive.current=true;void sync();
   const poll=setInterval(()=>void sync(),10000),tick=setInterval(()=>setNow(performance.now()),250);
   const visible=()=>{if(document.visibilityState==="visible")void sync();};
   document.addEventListener("visibilitychange",visible);
   return()=>{alive.current=false;++requestSerial.current;clearInterval(poll);clearInterval(tick);document.removeEventListener("visibilitychange",visible);};
 },[sync]);
 const remaining=focusRemaining(state?.active??null,now-received.current);
 const expired=state?.active?.status==="running"&&remaining===0;
 useEffect(()=>{if(!expired)return;void sync();const timer=setInterval(()=>void sync(),2000);return()=>clearInterval(timer);},[expired,sync]);
 async function mutate(path:string,method="POST",body?:object){
  if(mutating.current)return;
  mutating.current=true;++requestSerial.current;setBusy(true);setError("");
  try{
   const next=await api<FocusState>(path+query,method,body);
   if(alive.current)accept(next);
  }catch(e){if(alive.current)setError(errorMessage(e));}
  finally{mutating.current=false;if(alive.current)setBusy(false);}
 }
 return {state,remaining,error,busy,sync,mutate};
}
