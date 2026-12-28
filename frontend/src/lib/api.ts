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
  return response.status === 204 ? undefined as T : response.json();
}
