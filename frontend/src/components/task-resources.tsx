import { useRef, type KeyboardEvent } from "react";
import { Check, ExternalLink, FileText, Link2, Pencil, Plus, X } from "lucide-react";
import type { Resource } from "@/lib/tasks";
import { emptyLink, webLink, type ResourceDraft } from "@/lib/task-resources";

type Props = {
  items: Resource[];
  change: (items: Resource[]) => void;
  draft: ResourceDraft;
  setDraft: (draft: ResourceDraft) => void;
  commit: () => boolean;
  error: string;
  busy: boolean;
};

export function ResourceEditor({items, change, draft, setDraft, commit, error, busy}: Props) {
  const editor = useRef<HTMLFieldSetElement>(null);
  const link = draft.kind === "link";
  const editing = draft.index !== undefined;
  const started = editing || !link || Boolean(draft.value || draft.label);
  const full = items.length >= 50;
  function focusValue() {
    requestAnimationFrame(() => editor.current?.querySelector<HTMLElement>("[data-resource-value]")?.focus());
  }
  function save() {
    if (commit()) focusValue();
  }
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (draft.value.trim()) save();
    else focusValue();
  }
  return <fieldset disabled={busy} ref={editor} className="resource-editor">
    <legend>Resources</legend>
    {items.map((item, i) => {
      const address = item.kind === "link" && webLink(item.value);
      return <div key={i} className="resource-row">
        {address ? <a href={address} target="_blank" rel="noopener noreferrer" title={address}>
          <ExternalLink size={15}/><span>{item.label || address}</span>
        </a> : <div title={item.value}><FileText size={15}/><span>{item.label || item.value}</span></div>}
        <button type="button" className="icon-btn" disabled={started} aria-label={`Edit resource ${i+1}`}
          onClick={() => {setDraft({...item, index:i}); focusValue();}}><Pencil size={15}/></button>
        <button type="button" className="icon-btn" disabled={editing} aria-label={`Remove resource ${i+1}`}
          onClick={() => change(items.filter((_, j) => j !== i))}><X size={16}/></button>
      </div>;
    })}
    {full && !editing ? <p className="muted">50 resources added. Remove one to add another.</p> : <>
      <div className="resource-input">
        {link ? <><Link2 size={16} aria-hidden="true"/>
          <input data-resource-value aria-label="Link URL" inputMode="url" autoComplete="off"
            autoCapitalize="none" spellCheck={false} placeholder="Paste a link" maxLength={4096}
            value={draft.value} onKeyDown={onKeyDown} aria-invalid={!!error}
            aria-describedby={error ? "resource-error" : undefined}
            onChange={e => setDraft({...draft, value:e.target.value})}/>
        </> : <textarea data-resource-value aria-label="Note" placeholder="Write a note" rows={3}
          maxLength={4096} value={draft.value} aria-invalid={!!error}
          aria-describedby={error ? "resource-error" : undefined}
          onChange={e => setDraft({...draft, value:e.target.value})}/>}
        <button type="button" className="secondary" onClick={save} disabled={!draft.value.trim()}
          aria-label={editing ? "Update resource" : link ? "Add link" : "Save note"}>
          {editing ? <Check size={16}/> : <Plus size={16}/>}{editing ? "Update" : "Add"}
        </button>
      </div>
      {error && <p role="alert" id="resource-error">{error}</p>}
      {started ? <div className="resource-label">
        <input aria-label="Resource name" placeholder={link ? "Link name (optional)" : "Note name (optional)"}
          maxLength={100} value={draft.label} onKeyDown={onKeyDown}
          onChange={e => setDraft({...draft, label:e.target.value})}/>
        <button type="button" className="icon-btn" aria-label="Cancel resource" title="Cancel resource"
          onClick={() => {setDraft(emptyLink); focusValue();}}><X size={17}/></button>
      </div> : <button type="button" className="text-btn add-note"
        onClick={() => {setDraft({...emptyLink, kind:"note"}); focusValue();}}><FileText size={15}/>Add note</button>}
    </>}
  </fieldset>;
}

export function ResourceLinks({items}:{items:Resource[]}){
  if(!items?.length)return null;
  return <div className="resource-links">{items.map((item,i)=>{
    const address=item.kind==="link" ? webLink(item.value) : null;
    return address ? <a key={i} href={address} target="_blank" rel="noopener noreferrer" title={item.value}>
      <ExternalLink size={13}/>{item.label || address.replace(/^https?:\/\//i,"")}</a>:
      <details key={i}><summary><FileText size={13}/>{item.label||"Note"}</summary><p>{item.value}</p></details>;
  })}</div>;
}
