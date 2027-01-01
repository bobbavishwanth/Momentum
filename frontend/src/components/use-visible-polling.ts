"use client";
import {useCallback,useEffect,useRef,useState} from "react";

export const IDLE_REFRESH_MS=10*60*1000;

export function useVisiblePolling(refresh:()=>Promise<void>,delay:number,refreshImmediately=false){
 const [visible,setVisible]=useState(false);
 const pending=useRef<{refresh:typeof refresh;promise:Promise<void>}|null>(null);
 const refreshOnce=useCallback(()=>{
  if(pending.current?.refresh===refresh)return pending.current.promise;
  const promise=refresh().finally(()=>{if(pending.current?.promise===promise)pending.current=null;});
  pending.current={refresh,promise};
  return promise;
 },[refresh]);

 useEffect(()=>{
  function onVisibility(){
   const isVisible=document.visibilityState==="visible";
   setVisible(isVisible);
   if(isVisible)void refreshOnce();
  }
  document.addEventListener("visibilitychange",onVisibility);
  onVisibility();
  return()=>{
   document.removeEventListener("visibilitychange",onVisibility);
   if(pending.current?.refresh===refresh)pending.current=null;
  };
 },[refresh,refreshOnce]);

 useEffect(()=>{
  if(!visible)return;
  let timer:ReturnType<typeof setTimeout>;
  let stopped=false;
  async function poll(){
   if(document.visibilityState!=="visible")return;
   await refreshOnce();
   if(!stopped)timer=setTimeout(poll,delay);
  }
  if(refreshImmediately)void poll();
  else timer=setTimeout(poll,delay);
  return()=>{stopped=true;clearTimeout(timer);};
 },[delay,refreshImmediately,refreshOnce,visible]);

 return visible;
}
