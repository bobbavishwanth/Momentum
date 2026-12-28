"use client";
import {useLayoutEffect,useRef,type ReactNode} from "react";
import { X } from "lucide-react";
export default function Modal({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{const el=ref.current;el?.showModal();el?.querySelector<HTMLInputElement>("input:not([disabled])")?.focus();return()=>el?.close();},[]);
 return <dialog ref={ref} className="editor-dialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onClick={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><div className="editor-inner"><div className="editor-heading"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose} disabled={busy}><X size={21}/></button></div>{children}</div></dialog>;
}
