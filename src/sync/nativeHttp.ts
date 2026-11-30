import { NativeModules } from 'react-native';
import { Buffer } from 'buffer';
import { researchRequestFits } from '../services/networkWindow';
let sequence = 0;
/** Unlike fetch's JS abort, this awaits the native cancellation callback. */
export async function researchFetch(
  url: string,
  options: RequestInit,
): Promise<Response> {
  const native = NativeModules.SkyMeasureResearchHttp;
  if (!researchRequestFits(Date.now()))
    throw new Error(
      'Research networking is paused for the M-Lab window; retry afterward.',
    );
  if (options.signal?.aborted)
    throw new Error('Research request cancelled before dispatch');
  if (!native) return fetch(url, options);
  const id = `${Date.now()}:${++sequence}`;
  let encoded: string | null = null;
  if (typeof options.body === 'string')
    encoded = Buffer.from(options.body, 'utf8').toString('base64');
  else if (options.body instanceof ArrayBuffer)
    encoded = Buffer.from(options.body).toString('base64');
  else if (options.body != null)
    throw new Error('Unsupported research request body');
  const headers = Object.fromEntries(new Headers(options.headers).entries());
  const pending = native.request(
    id,
    url,
    (options.method ?? 'GET').toUpperCase(),
    headers,
    encoded,
  );
  const cancel = () => native.cancel(id);
  options.signal?.addEventListener('abort', cancel);
  if (options.signal?.aborted) cancel();
  try {
    const result = await pending;
    return new Response(result.text || null, {
      status: result.status,
      headers: result.headers,
    });
  } finally {
    options.signal?.removeEventListener('abort', cancel);
  }
}
