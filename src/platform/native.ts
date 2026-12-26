// Native (Android) vs web differences in one place.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { APP_USER_AGENT, browserGet, type HttpGet } from '../fetch/http';
import { FetchError } from '../games/types';

export const isNative = () => Capacitor.isNativePlatform();

/** Android: native HTTP so our honest User-Agent is really sent (Chess.com asks for one). Web: the browser's fetch. */
export const nativeGet: HttpGet = async (url, headers) => {
  try {
    const r = await CapacitorHttp.get({ url, headers: { ...headers, 'User-Agent': APP_USER_AGENT }, responseType: 'text' });
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.headers ?? {})) h[k.toLowerCase()] = String(v);
    return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data), headers: h };
  } catch (e) {
    throw new FetchError('network', String(e));
  }
};

export const httpGet = (): HttpGet => (isNative() ? nativeGet : browserGet);
