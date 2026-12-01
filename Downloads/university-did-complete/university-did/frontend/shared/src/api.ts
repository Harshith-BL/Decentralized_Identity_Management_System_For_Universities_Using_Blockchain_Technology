export const API_URL: string = (import.meta.env.VITE_API_URL as string) || "http://localhost:4000";
export const WALLET_URL: string = (import.meta.env.VITE_WALLET_URL as string) || "http://localhost:5174";

export class ApiError extends Error {
  constructor(public status: number, message: string, public issues?: { path: string; message: string }[]) {
    super(message);
  }
}

interface Opts {
  method?: "GET" | "POST";
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

/** Small typed fetch wrapper that turns backend errors into ApiError. */
export async function api<T>(path: string, { method = "GET", body, token, headers }: Opts = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers ?? {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, `Cannot reach the backend at ${API_URL}. Is it running?`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.issues?.map((i: any) => `${i.path || "body"}: ${i.message}`).join("; ");
    throw new ApiError(res.status, detail ? `${data.error}: ${detail}` : data.error || `Request failed (${res.status})`, data.issues);
  }
  return data as T;
}
