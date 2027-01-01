import {useEffect, useSyncExternalStore} from "react";
import {localDate} from "./tasks";
import {api, ApiError, type User} from "./api";
import type {Project, Task} from "./tasks";
import type {TimeBlock} from "./planning";

export const taskSections = ["today", "inbox", "upcoming", "all", "projects"];

export type WorkspaceSnapshot = {
  user: User;
  timezone: string;
  projects: Project[];
  tasks: Task[];
  blocks: TimeBlock[];
};

export async function bootstrap(section: string, page: string | null, timezone: string) {
  const view = !taskSections.includes(section) ? "shell"
    : page === "new-task" ? "new-task"
    : section === "today" ? "today" : "tasks";
  const data = await api<WorkspaceSnapshot>("/workspace/bootstrap", "POST", {view, timezone});
  return {...data, section, view};
}

export type InitialWorkspace = Awaited<ReturnType<typeof bootstrap>>;

// One instance per authenticated shell. Never store private snapshots in a
// module singleton, browser storage, or the browser's shared HTTP cache.
export class WorkspaceCache {
  readonly user: User;
  private data: InitialWorkspace | null;
  private day: string;
  private fetched = Date.now();
  private revision = 0;
  private listeners = new Set<() => void>();
  private writes = new Map<string, Promise<void>>();
  private flight?: {day:string; timezone:string; section:string; promise:Promise<void>};

  constructor(initial: InitialWorkspace, private sessionChanged: () => void, private zoneChanged: (zone:string) => void) {
    this.user = initial.user;
    this.day = localDate(new Date(), initial.timezone);
    this.data = initial.view === "shell" ? null : initial;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  version = () => this.revision;
  private publish() {
    const version = ++this.revision;
    // An optimistic edit and its pending flag can share one notification.
    queueMicrotask(() => {
      if (version === this.revision) this.listeners.forEach(listener => listener());
    });
  }

  snapshot(section: string, timezone: string, day: string) {
    if (!this.data || this.day !== day || this.data.timezone !== timezone) return null;
    if (this.data.view === "new-task") return this.data.section === section ? this.data : null;
    // Today contains all tasks plus blocks. Ordinary task lists omit blocks.
    return section === "today" && this.data.view !== "today" ? null : this.data;
  }

  invalidate = () => {
    this.data = null;
    this.publish();
  };

  resetTimezone() {
    this.flight = undefined;
    this.invalidate();
  }

  update(change: (data: InitialWorkspace) => InitialWorkspace) {
    if (!this.data) return;
    this.data = change(this.data);
    this.publish();
  }

  pending(key: string) { return this.writes.has(key); }
  async write(key: string, change: () => Promise<void>) {
    if (this.pending(key)) throw new Error("This change is already being saved.");
    const write = Promise.resolve().then(change);
    this.writes.set(key, write);
    this.publish();
    try {
      await write;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) this.sessionChanged();
      throw error;
    } finally {
      this.writes.delete(key);
      this.publish();
    }
  }

  refresh(section: string, timezone: string): Promise<void> {
    const day = localDate(new Date(), timezone);
    const current = this.flight;
    if (current && current.day === day && current.timezone === timezone &&
        (current.section === "today" || section !== "today")) return current.promise;

    const load = async () => {
      // A write may begin and finish while a read is in flight. Never let
      // that response overwrite an optimistic change or its rollback.
      while (this.flight === flight) {
        if (this.writes.size) {
          await Promise.allSettled(this.writes.values());
          continue;
        }
        const version = this.revision;
        const data = await bootstrap(section, null, timezone);
        if (this.flight !== flight) return;
        if (data.user.id !== this.user.id) {
          this.sessionChanged();
          return;
        }
        if (version !== this.revision) continue;
        if (data.timezone !== timezone) this.zoneChanged(data.timezone);
        this.day = data.timezone === timezone ? day : localDate(new Date(), data.timezone);
        this.data = data;
        this.flight = undefined;
        this.fetched = Date.now();
        this.publish();
        return;
      }
    };
    const flight = {section, day, timezone, promise: Promise.resolve().then(load).catch(error => {
      if (this.flight !== flight) return;
      if (error instanceof ApiError && error.status === 401) this.sessionChanged();
      throw error;
    }).finally(() => {
      if (this.flight === flight) this.flight = undefined;
    })};
    this.flight = flight;
    return flight.promise;
  }

  revalidate(section: string, timezone: string, day: string, force = false) {
    const data = this.snapshot(section, timezone, day);
    if (!data || data.view === "new-task" || (!force && Date.now() - this.fetched < 60_000)) return;
    // A background network failure leaves the last usable snapshot visible.
    void this.refresh(section, timezone).catch(() => {});
  }
}

export function useTaskSnapshot(cache: WorkspaceCache, section: string, timezone: string, day: string) {
  useSyncExternalStore(cache.subscribe, cache.version, cache.version);
  useEffect(() => {
    cache.revalidate(section, timezone, day);
  }, [cache, section, timezone, day]);
  return cache.snapshot(section, timezone, day);
}
