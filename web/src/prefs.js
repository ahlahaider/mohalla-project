import { useState } from 'react';

const AREA_KEY = 'mohalla.area';

function read(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function write(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

export function useArea() {
  const [area, setAreaState] = useState(() => read(AREA_KEY));
  const setArea = (a) => {
    write(AREA_KEY, a);
    setAreaState(a);
  };
  return [area, setArea];
}

export function safeReturnTo(value, fallback = '/') {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}

// "Rashid Electric Works" -> "Rashid". Used in "Ask Rashid to come".
export const firstName = (name = '') => name.trim().split(/\s+/)[0] || name;

// The team's help line. Leave empty until there is a real number.
export const HELP_PHONE = '';
