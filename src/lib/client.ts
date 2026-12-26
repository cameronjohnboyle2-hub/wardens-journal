import type { Character } from "./journal";
export type DemoSession = { role: "player"; character: Character } | { role: "dm" };
export class ApiError extends Error { constructor(public status:number,message:string,public details:unknown=null) { super(message); } }
export async function api<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch("/api/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: data === undefined ? undefined : { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data), cache: "no-store", signal,
  });
  const result = await res.json();
  if (!res.ok) throw new ApiError(res.status,result.error ?? "Request failed.",result);
  return result as T;
}
