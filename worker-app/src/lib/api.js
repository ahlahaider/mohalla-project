import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// on a real phone "localhost" is the phone itself, so set EXPO_PUBLIC_API_URL (see README)
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');
const ORIGIN = API_URL.replace(/\/api$/, '');

// SecureStore is phone-only; the web preview uses localStorage
const web = Platform.OS === 'web';
export const store = {
  get: async (k) => { try { return web ? localStorage.getItem(k) : await SecureStore.getItemAsync(k); } catch { return null; } },
  set: async (k, v) => { try { if (web) localStorage.setItem(k, v); else await SecureStore.setItemAsync(k, v); } catch {} },
  remove: async (k) => { try { if (web) localStorage.removeItem(k); else await SecureStore.deleteItemAsync(k); } catch {} },
};

export async function api(path, { method = 'GET', body } = {}) {
  const token = await store.get('token');
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    const err = new Error(`Can't reach the server at ${API_URL}`);
    err.code = 'offline';
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong');
    Object.assign(err, { status: res.status, code: data.code, data });
    throw err;
  }
  return data;
}

export function errorText(err, { t, has }) {
  if (!err) return '';
  if (err.code === 'offline') return t('noInternet');
  const key = `err_${err.code}`;
  if (err.code && has(key)) return t(key, { n: err.data?.triesLeft ?? err.data?.minutes ?? err.data?.seconds });
  return err.message || t('somethingWentWrong');
}

export const photoUri = (url) => (url && url.startsWith('/') ? ORIGIN + url : url);

export const rupees = (n) => (n == null ? '—' : `Rs ${Number(n).toLocaleString('en-PK')}`);

export const prettyPhone = (p = '') => (p.length === 11 ? `${p.slice(0, 4)} ${p.slice(4)}` : p);

export const firstName = (name = '') => name.trim().split(/\s+/)[0] || name;

export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
