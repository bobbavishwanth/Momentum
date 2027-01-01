"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {api} from "@/lib/api";
import {type FocusState,focusRemaining,errorMessage} from "@/lib/execution";
import {IDLE_REFRESH_MS,useVisiblePolling} from "./use-visible-polling";

const RUNNING_REFRESH_MS=15000;

export function useFocus(timezone:string, summary=false){
 const query="?"+new URLSearchParams({timezone});
 const [state,setState]=useState<FocusState|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[now,setNow]=useState(0);
 const received=useRef(0),requestSerial=useRef(0),mutating=useRef(false),alive=useRef(true);
 const accept=useCallback((next:FocusState)=>{
   received.current=performance.now();setNow(received.current);setState(next);setError("");
 },[]);
 const sync=useCallback(async()=>{
  if(mutating.current)return;
  const serial=++requestSerial.current;
  try {const next=await api<FocusState>("/focus"+query+(summary?"&summary=true":""));if(alive.current&&serial===requestSerial.current&&!mutating.current)accept(next);}
  catch(e){if(alive.current&&serial===requestSerial.current)setError(errorMessage(e));}
 },[accept,query,summary]);
 useEffect(()=>{
   alive.current=true;
   return()=>{alive.current=false;++requestSerial.current;};
 },[query]);
 const remaining=focusRemaining(state?.active??null,now-received.current);
 const running=state?.active?.status==="running";
 const expired=running&&remaining===0;
 const visible=useVisiblePolling(sync,running?RUNNING_REFRESH_MS:IDLE_REFRESH_MS,expired);
 useEffect(()=>{
  if(!visible||!running||expired)return;
  function tick(){if(document.visibilityState==="visible")setNow(performance.now());}
  tick();
  const timer=setInterval(tick,250);
  return()=>clearInterval(timer);
 },[expired,running,visible]);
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
