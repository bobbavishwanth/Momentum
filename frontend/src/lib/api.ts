export type User = { id: string; name: string; email: string };
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch("/api/v1" + path, {
    method, credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Momentum-Client": "web" },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  if (!response.ok) {
    let message = "Unable to complete the request. Please try again.";
    try {
      const data = await response.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (Array.isArray(data.detail)) message = data.detail.map((e: {msg?:string}) => e.msg).filter(Boolean).join(". ");
    } catch { /* proxy or service unavailable */ }
    throw new ApiError(response.status, message);
  }
  const result = response.status === 204 ? undefined : await response.json();
  // Calendar and recurring-rule changes can alter tasks or today's blocks
  // even if the user navigates away before the write completes.
  const unchanged = path === "/recurrence-rules/generate" && result?.generated === 0;
  if (!unchanged && method !== "GET" && /^\/(time-blocks|recurrence-rules)(?:[/?]|$)/.test(path) && typeof window !== "undefined") {
    window.dispatchEvent(new Event("momentum:planning-change"));
  }
  return result as T;
}
