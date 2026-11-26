export function getToken() {
  return localStorage.getItem('ota_token') || '';
}

export function setAuth(token, user) {
  if (token) {
    localStorage.setItem('ota_token', token);
    localStorage.setItem('ota_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('ota_token');
    localStorage.removeItem('ota_user');
  }
}

export function getSavedUser() {
  try {
    const raw = localStorage.getItem('ota_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function formatPaise(paise) {
  const num = Number(paise || 0);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(Math.round(num));
  const rupees = (abs / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}₹${rupees}`;
}

export function formatBps(bps) {
  const num = Number(bps || 0);
  return `${num > 0 ? '+' : ''}${(num / 100).toFixed(2)}%`;
}
