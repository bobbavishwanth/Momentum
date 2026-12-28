import {ExternalLink, FileText, Link2, X} from "lucide-react";
import type {Resource} from "@/lib/tasks";

function safeLink(value:string){
  try{
    const url=new URL(value);
    return /^https?:\/\//i.test(value)&&!/[\s\\]/.test(value)&&!url.username&&!url.password ? url : null;
  }catch{return null}
}

export function ResourceEditor({items,change,busy}:{items:Resource[];change:(items:Resource[])=>void;busy:boolean}){
  function update(index:number,patch:Partial<Resource>){
    change(items.map((item,i)=>i===index?{...item,...patch}:item));
  }
  return <fieldset disabled={busy} className="resource-editor">
    <legend>Resources</legend>
    {items.map((r,i)=>{
      const link=r.kind==="link",name=link?"Link":"Note";
      return <div className="resource-entry" key={items.length+"-"+i}>
        <div>{link?<Link2 size={16}/>:<FileText size={16}/>}
          <input aria-label={name+" label "+(i+1)} placeholder={name+" name (optional)"} maxLength={100}
            value={r.label} onChange={e=>update(i,{label:e.target.value})}/>
          <button className="icon-btn" type="button" aria-label={"Remove resource "+(i+1)} onClick={()=>change(items.filter((_,j)=>j!==i))}><X size={17}/></button>
        </div>
        {link?<input type="url" aria-label={"URL "+(i+1)} required maxLength={4096} placeholder="https://…" value={r.value}
          onChange={e=>{const value=e.target.value.trim();e.target.setCustomValidity(value&&!safeLink(value)?"Enter a valid http:// or https:// URL.":"");update(i,{value})}}/>:
          <textarea aria-label={"Note "+(i+1)} required rows={3} maxLength={4096} placeholder="Reference, file path or notes" value={r.value}
            onChange={e=>{e.target.setCustomValidity(e.target.value.trim()?"":"Enter a note.");update(i,{value:e.target.value})}}/>}
      </div>
    })}
    <div className="resource-buttons">{(["link","note"] as const).map(kind=>
      <button key={kind} className="secondary" type="button" disabled={items.length>=50}
        onClick={()=>change([...items,{kind,label:"",value:""}])}>
        {kind==="link"?<Link2 size={15}/>:<FileText size={15}/>}Add {kind}
      </button>)}</div>
  </fieldset>;
}

export function ResourceLinks({items}:{items:Resource[]}){
  if(!items?.length)return null;
  return <div className="resource-links">{items.map((item,i)=>{
    const url=item.kind==="link"?safeLink(item.value):null;
    return url?<a key={i} href={url.href} target="_blank" rel="noopener noreferrer" title={item.value}>
      <ExternalLink size={13}/>{item.label||url.host}</a>:
      <details key={i}><summary><FileText size={13}/>{item.label||"Note"}</summary><p>{item.value}</p></details>;
  })}</div>;
}
