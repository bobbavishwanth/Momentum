import type { Resource } from "./tasks";

export type ResourceDraft = Resource & { index?: number };
export const emptyLink: ResourceDraft = { kind: "link", label: "", value: "" };

export function webLink(input: string) {
  const value = input.trim();
  const explicit = /^https?:\/\//i.test(value);
  if (!value || /[\s\\\u0000-\u001f\u007f]/.test(value)) return null;
  // A bare domain is convenient to paste. Never reinterpret a different scheme.
  if (!explicit && !/^[^/:?#@]+\.[^/:?#@]+(?::\d+)?(?:[/?#]|$)/.test(value)) return null;
  const address = explicit ? value : "https://" + value;
  if (!/^https?:\/\/[^/?#]+/i.test(address) || address.split(/[/?#]/)[2].includes("@")) return null;
  try {
    const url = new URL(address);
    if (!url.hostname || url.port === "0" || url.hostname.startsWith(".") || url.hostname.includes("..")) return null;
    return address.length <= 4096 ? address : null;
  } catch { return null; }
}

export function collectResources(items: Resource[], draft: ResourceDraft): Resource[] {
  const { kind, index } = draft;
  const label = draft.label.trim();
  const value = draft.value.trim();
  if (index === undefined && !label && !value) return items;
  const normalized = kind === "link" ? webLink(value) : value;
  if (!normalized) throw new Error(kind === "link"
    ? "Enter a web address like example.com or https://example.com."
    : "Enter a note or cancel it.");
  const item = { kind, label, value: normalized };
  if (index !== undefined) return items.map((old, i) => i === index ? item : old);
  if (items.length >= 50) throw new Error("Remove a resource before adding another.");
  return [...items, item];
}
