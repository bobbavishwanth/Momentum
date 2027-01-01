import {api, type User} from "./api";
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
