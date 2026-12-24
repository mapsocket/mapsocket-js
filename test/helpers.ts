import { vi } from 'vitest';

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Reply = Response | Error | ((call: Call) => Response | Error | Promise<Response | Error>);

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function apiError(status: number, code: string, message = code, headers: Record<string, string> = {}): Response {
  return json(status, { error: { code, message } }, headers);
}

/** JSON bodies parsed; anything else (a file upload) as it was sent. */
function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A fetch that replies from a script, in order (the last reply repeats), and records every call. */
export function mockFetch(...replies: Reply[]) {
  const calls: Call[] = [];
  let i = 0;
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const call: Call = {
      url,
      method: init.method ?? 'GET',
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? parseBody(init.body) : init.body,
    };
    calls.push(call);
    const r = replies[Math.min(i++, replies.length - 1)];
    const out = typeof r === 'function' ? await r(call) : r;
    if (out instanceof Error) throw out;
    return out!.clone();
  });
  return { fetch: fn, calls };
}
