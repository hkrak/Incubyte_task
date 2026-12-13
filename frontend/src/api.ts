/** Structured HTTP/validation error returned by the FastAPI backend. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

interface ValidationDetail {
  loc: (string | number)[];
  msg: string;
}

/** Call `/api/*` with optional bearer JWT and parse errors cleanly. */
export async function request<T>(
  path: string,
  token: string | null,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("Unable to connect to the server. Please try again.", 0);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const fields: Record<string, string> = {};
    if (Array.isArray(body.detail)) {
      body.detail.forEach((item: ValidationDetail) => {
        fields[String(item.loc.at(-1))] = item.msg.replace(
          /^Value error, /,
          "",
        );
      });
    }
    if (response.status === 401 && token) {
      window.dispatchEvent(new CustomEvent("session-expired"));
    }
    throw new ApiError(
      typeof body.detail === "string"
        ? body.detail
        : Object.values(fields).join(". ") || "Request could not be completed.",
      response.status,
      fields,
    );
  }

  return response.status === 204 ? (undefined as T) : response.json();
}
