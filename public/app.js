/* ==========================================================================
   Congix ID — frontend (vanilla ES module, no build step)
   Talks to the existing API with Bearer tokens: access stays in memory,
   refresh token lives in localStorage and is rotated by the server.
   ========================================================================== */

import { bindLangSwitcher, infoSections, langSwitcher, t } from './i18n.js';

const app = document.getElementById('app');
const toastRoot = document.getElementById('toasts');
const modalRoot = document.getElementById('modal-root');

const REFRESH_KEY = 'congix.refresh';
const PENDING_OIDC_KEY = 'congix.oidc.pending';
const PAGE_SIZE = 20;

const state = {
  access: null,
  refresh: readRefresh(),
  user: null,
  scopes: [],
  twoFactorEnabled: false,
  pendingTicket: null,
};

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function readRefresh() {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function storeRefresh(value) {
  try {
    if (value) localStorage.setItem(REFRESH_KEY, value);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* private mode: keep the session for this tab only */
  }
}

function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function timeAgo(value) {
  if (!value) return 'неизвестно';
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return 'неизвестно';
  const diff = Math.round((Date.now() - time) / 1000);
  if (diff < 45) return 'только что';
  if (diff < 3600) {
    const m = Math.max(1, Math.round(diff / 60));
    return `${m} ${plural(m, 'минуту', 'минуты', 'минут')} назад`;
  }
  if (diff < 86400) {
    const h = Math.round(diff / 3600);
    return `${h} ${plural(h, 'час', 'часа', 'часов')} назад`;
  }
  if (diff < 86400 * 30) {
    const d = Math.round(diff / 86400);
    return `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
  }
  return formatDate(value);
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function initials(user) {
  const source = (user?.name || user?.email || '?').trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).slice(0, 2);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/* --------------------------------------------------------------------------
   Icons
   -------------------------------------------------------------------------- */

const ICONS = {
  shield: '<path d="M12 3 4.5 6.2v5.3c0 4.6 3.1 7.9 7.5 9.5 4.4-1.6 7.5-4.9 7.5-9.5V6.2L12 3Z"/>',
  lock: '<rect x="4" y="10.5" width="16" height="10" rx="2.6"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>',
  key: '<circle cx="8" cy="15" r="3.4"/><path d="m10.6 12.6 7-7M15.5 5.5l2.4 2.4M18 3l3 3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.6"/><path d="m4 7.5 8 5.5 8-5.5"/>',
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M9 20.5h6M12 16.5v4"/>',
  smartphone: '<rect x="7" y="2.5" width="10" height="19" rx="2.6"/><path d="M11 18.5h2"/>',
  users: '<circle cx="9" cy="8.5" r="3.4"/><path d="M3 20.2c0-3.1 2.7-5.2 6-5.2s6 2.1 6 5.2"/><path d="M16 5.2a3.3 3.3 0 0 1 0 6.5M17.5 15c2.4.4 4 2.3 4 4.8"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  logout: '<path d="M14.5 8V5.6A1.6 1.6 0 0 0 12.9 4H5.6A1.6 1.6 0 0 0 4 5.6v12.8A1.6 1.6 0 0 0 5.6 20h7.3a1.6 1.6 0 0 0 1.6-1.6V16"/><path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.4"/><path d="M15.5 8.5v-2A2.4 2.4 0 0 0 13.1 4H5.9A2.4 2.4 0 0 0 3.5 6.4v7.2A2.4 2.4 0 0 0 5.9 16h2"/>',
  check: '<path d="m4.5 12.5 5 5 10-11"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 8.5v5M12 17h.01"/><path d="M10.3 3.9 2.6 17.4A2 2 0 0 0 4.3 20.4h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 5.9A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.8 3.6M6.3 8A16.7 16.7 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 3.4-.7"/><path d="M9.9 10.2a3 3 0 0 0 4 4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.6 6.5"/><path d="M20 4.5V11h-6.5"/>',
  trash: '<path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 12.2a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  activity: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  code: '<path d="m9 8-4.5 4L9 16M15 8l4.5 4L15 16"/>',
  arrowRight: '<path d="M4 12h15M14 6.5 19.5 12 14 17.5"/>',
  arrowLeft: '<path d="M20 12H5M10 6.5 4.5 12 10 17.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  sparkles: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M18.5 15.5 19 17l1.5.5L19 18l-.5 1.5L18 18l-1.5-.5L18 17l.5-1.5Z"/>',
  puzzle: '<path d="M9.5 4.5h5v3a2 2 0 1 0 0 4h3v5h-3a2 2 0 1 1-4 0v-3h-5v-5h3a2 2 0 0 0 0-4v0Z"/>',
  book: '<path d="M4 5.5A2 2 0 0 1 6 3.5h5v17H6a2 2 0 0 0-2 2v-17Z"/><path d="M20 5.5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2v-17Z"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
};

function icon(name, className = '') {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="${className}" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}

function logoMark(size = '') {
  return `<span class="mark ${size}">
    <span class="mark__glyph" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 2.6 5 5.8v5.4c0 4.5 2.9 7.7 7 9.3 4.1-1.6 7-4.8 7-9.3V5.8l-7-3.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
        <circle cx="12" cy="11.8" r="2.3" fill="#3b82f6"/>
      </svg>
    </span>
    <span class="mark__name">Congix <span>ID</span></span>
  </span>`;
}

/* --------------------------------------------------------------------------
   API client
   -------------------------------------------------------------------------- */

class ApiError extends Error {
  constructor(message, status, data, retryAfter) {
    super(message);
    this.status = status;
    this.data = data;
    this.retryAfter = retryAfter;
  }
}

const ERROR_MAP = {
  'Invalid email or password.': 'Неверный email или пароль.',
  'Email and password are required.': 'Укажите email и пароль.',
  'Authentication required.': 'Нужно войти в аккаунт.',
  'Invalid or expired token.': 'Ссылка недействительна или истекла.',
  'Invalid or expired refresh token.': 'Сессия истекла. Войдите заново.',
  'Invalid or expired login ticket.': 'Время входа истекло. Начните заново.',
  'Email is already registered.': 'Этот email уже зарегистрирован.',
  'Account is blocked.': 'Аккаунт заблокирован.',
  'A valid email address is required.': 'Введите корректный email.',
  'Password must be at least 8 characters long.': 'Пароль должен быть не короче 8 символов.',
  'Password must be at most 72 bytes long.': 'Пароль слишком длинный.',
  'Name must be at most 100 characters long.': 'Имя не длиннее 100 символов.',
  'Role must be one of: student, teacher.': 'Выберите роль: студент или преподаватель.',
  'Role must be one of: student, teacher, admin.': 'Выберите корректную роль.',
  'Invalid verification code.': 'Неверный код подтверждения.',
  'Two-factor authentication is already enabled.': 'Двухфакторная защита уже включена.',
  'Two-factor authentication is not enabled.': 'Двухфакторная защита не включена.',
  'Start two-factor setup first.': 'Сначала начните настройку двухфакторной защиты.',
  'Invalid password.': 'Неверный пароль.',
  'Invalid session id.': 'Неверный идентификатор сессии.',
  'Session not found.': 'Сессия не найдена.',
  'Invalid user id.': 'Неверный идентификатор пользователя.',
  'User not found.': 'Пользователь не найден.',
  'You cannot change your own role.': 'Нельзя изменить собственную роль.',
  'You cannot block your own account.': 'Нельзя заблокировать собственный аккаунт.',
  'clientId is required.': 'Укажите client_id.',
  'OAuth client not found.': 'OAuth-клиент не найден.',
  'name is required (at most 100 characters).': 'Укажите название клиента (до 100 символов).',
  'At least one redirect URI is required.': 'Добавьте хотя бы один redirect URI.',
  'Redirect URIs must use https (http is allowed for localhost).':
    'Redirect URI должен использовать https (http — только для localhost).',
  'token is required.': 'Укажите токен.',
  'code is required.': 'Введите код.',
  'ticket is required.': 'Не хватает тикета входа. Начните заново.',
  'Password is required.': 'Введите пароль.',
};

// Messages that must follow the selected UI language.
const ERROR_KEYS = {
  'Invalid email or password.': 'errInvalidCredentials',
  'Email is already registered.': 'errEmailRegistered',
  'Account is blocked.': 'errBlocked',
  'Invalid or expired sign-in code.': 'socialExpired',
};

function humanizeError(message, status) {
  if (ERROR_KEYS[message]) return t(ERROR_KEYS[message]);
  if (ERROR_MAP[message]) return ERROR_MAP[message];
  if (!message) return t('errGeneric');
  if (message?.startsWith('Missing required scope')) return 'Недостаточно прав для этого действия.';
  if (message?.startsWith('Invalid redirect URI')) return 'Некорректный redirect URI.';
  if (status === 429) return t('errRateLimited');
  if (status === 503) return t('errGeneric');
  if (status >= 500) return t('errGeneric');
  return message;
}

let refreshPromise = null;
let authorizationInFlight = false;

async function refreshAccess() {
  if (!state.refresh) throw new ApiError('Сессия истекла. Войдите заново.', 401);
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: state.refresh }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        clearSession();
        throw new ApiError(humanizeError(data?.error, response.status), response.status, data);
      }
      setSession(data);
      return data;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

function setSession(payload) {
  if (!payload) return;
  if (payload.token) state.access = payload.token;
  if (payload.refreshToken) {
    state.refresh = payload.refreshToken;
    storeRefresh(payload.refreshToken);
  }
  if (payload.user) state.user = payload.user;
  if (Array.isArray(payload.scopes)) state.scopes = payload.scopes;
}

function clearSession() {
  state.access = null;
  state.refresh = null;
  state.user = null;
  state.scopes = [];
  state.twoFactorEnabled = false;
  state.pendingTicket = null;
  storeRefresh(null);
}

async function api(path, { method = 'GET', body, auth = true, headers: extraHeaders = {} } = {}) {
  const send = () => {
    const headers = { ...extraHeaders };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (auth && state.access) headers.authorization = `Bearer ${state.access}`;
    return fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };

  let response = await send();
  let data = await response.json().catch(() => null);

  if (response.status === 401 && auth && state.refresh) {
    try {
      await refreshAccess();
    } catch {
      /* the session is gone; the caller sees the 401 */
    }
    if (state.access) {
      response = await send();
      data = await response.json().catch(() => null);
    }
  }

  if (!response.ok) {
    throw new ApiError(
      humanizeError(data?.error ?? data?.error_description, response.status),
      response.status,
      data,
      response.headers.get('retry-after'),
    );
  }
  return data;
}

function savePendingAuthorization(params) {
  try {
    sessionStorage.setItem(PENDING_OIDC_KEY, params.toString());
    return true;
  } catch {
    return false;
  }
}

function readPendingAuthorization() {
  try {
    const raw = sessionStorage.getItem(PENDING_OIDC_KEY);
    return raw ? new URLSearchParams(raw) : null;
  } catch {
    return null;
  }
}

function clearPendingAuthorization() {
  try {
    sessionStorage.removeItem(PENDING_OIDC_KEY);
  } catch {
    /* the in-memory route still proceeds when session storage is unavailable */
  }
}

async function continuePendingAuthorization() {
  const params = readPendingAuthorization();
  if (!params) return false;

  try {
    const result = await api(`/oauth/authorize?${params.toString()}`, {
      headers: { accept: 'application/json' },
    });
    clearPendingAuthorization();

    if (result?.consent_required && typeof result.consent_url === 'string') {
      const consentUrl = new URL(result.consent_url, window.location.origin);
      if (consentUrl.origin !== window.location.origin || consentUrl.pathname !== '/oauth/consent') {
        throw new Error('Некорректная ссылка согласия.');
      }
      window.location.assign(consentUrl.toString());
      return true;
    }

    if (typeof result?.redirect_to === 'string') {
      const expected = new URL(params.get('redirect_uri') ?? '');
      const destination = new URL(result.redirect_to);
      if (destination.origin !== expected.origin || destination.pathname !== expected.pathname) {
        throw new Error('Адрес возврата не совпадает с запросом входа.');
      }
      window.location.assign(destination.toString());
      return true;
    }

    throw new Error('Congix ID не вернул адрес завершения входа.');
  } catch (error) {
    if (error.status === 401) {
      window.location.hash = '#/login';
      return true;
    }
    clearPendingAuthorization();
    toast(error.message || t('errGeneric'), 'error');
    window.location.hash = '#/overview';
    return true;
  }
}

async function handleAuthorizationRoute() {
  if (authorizationInFlight) return;
  authorizationInFlight = true;
  try {
    const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (!savePendingAuthorization(params)) {
      toast('Для продолжения входа разрешите хранилище сессии в браузере.', 'error');
      window.location.hash = '#/login';
      return;
    }
    if (!state.access) {
      window.location.hash = '#/login';
      return;
    }
    await continuePendingAuthorization();
  } finally {
    authorizationInFlight = false;
  }
}

function can(scope) {
  return state.scopes.includes(scope);
}

/* --------------------------------------------------------------------------
   UI primitives
   -------------------------------------------------------------------------- */

function toast(message, type = 'success', timeout = 4200) {
  const node = document.createElement('div');
  node.className = `toast toast--${type}`;
  const glyph = type === 'error' ? '!' : type === 'info' ? 'i' : '✓';
  node.innerHTML = `<span class="toast__icon">${glyph}</span><span class="toast__body"></span>`;
  node.querySelector('.toast__body').textContent = message;
  toastRoot.append(node);

  const remove = () => {
    node.classList.add('is-out');
    setTimeout(() => node.remove(), 240);
  };
  const timer = setTimeout(remove, timeout);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
}

function openModal(html) {
  const wrapper = document.createElement('div');
  wrapper.className = 'modal';
  wrapper.setAttribute('role', 'dialog');
  wrapper.setAttribute('aria-modal', 'true');
  wrapper.innerHTML = `<div class="modal__card">${html}</div>`;
  modalRoot.append(wrapper);

  const close = () => {
    wrapper.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  wrapper.addEventListener('mousedown', (event) => {
    if (event.target === wrapper) close();
  });
  wrapper.querySelector('[data-close]')?.addEventListener('click', close);
  wrapper.querySelector('input, button')?.focus();
  return { element: wrapper, close };
}

function confirmDialog({ title, message, confirmLabel = 'Подтвердить', danger = false }) {
  return new Promise((resolve) => {
    const modal = openModal(`
      <h3>${esc(title)}</h3>
      <p>${esc(message)}</p>
      <div class="modal__actions">
        <button class="btn btn--ghost" type="button" data-close>Отмена</button>
        <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" type="button" data-confirm>${esc(confirmLabel)}</button>
      </div>
    `);
    let answered = false;
    modal.element.querySelector('[data-confirm]').addEventListener('click', () => {
      answered = true;
      modal.close();
      resolve(true);
    });
    modal.element.addEventListener('click', (event) => {
      if (event.target === modal.element && !answered) resolve(false);
    });
    modal.element.querySelector('[data-close]').addEventListener('click', () => resolve(false));
  });
}

async function withLoading(button, task) {
  if (!button) return task();
  button.classList.add('is-loading');
  button.disabled = true;
  try {
    return await task();
  } finally {
    button.classList.remove('is-loading');
    button.disabled = false;
  }
}

function showFormError(form, message) {
  let box = form.querySelector('.form__error');
  if (!box) {
    box = document.createElement('div');
    box.className = 'form__error';
    box.setAttribute('role', 'alert');
    box.innerHTML = `${icon('alert')}<span></span>`;
    form.prepend(box);
  }
  box.querySelector('span').textContent = message;
}

function clearFormError(form) {
  form.querySelector('.form__error')?.remove();
}

function fieldError(form, name, message) {
  clearFieldErrors(form);
  const input = form.elements[name];
  if (!input) return;
  input.setAttribute('aria-invalid', 'true');
  const field = input.closest('.field');
  const node = document.createElement('p');
  node.className = 'field__error';
  node.textContent = message;
  field.append(node);
  input.focus();
}

function clearFieldErrors(form) {
  $$('.field__error', form).forEach((node) => node.remove());
  $$('[aria-invalid]', form).forEach((node) => node.removeAttribute('aria-invalid'));
}

function passwordToggle(input) {
  const button = input.parentElement.querySelector('[data-toggle-password]');
  if (!button) return;
  button.addEventListener('click', () => {
    const visible = input.type === 'text';
    input.type = visible ? 'password' : 'text';
    button.innerHTML = icon(visible ? 'eye' : 'eyeOff');
    button.setAttribute('aria-label', visible ? 'Показать пароль' : 'Скрыть пароль');
  });
}

function scorePassword(value) {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[A-ZА-Я]/.test(value) && /[a-zа-я]/.test(value)) score += 1;
  if (/\d/.test(value) && /[^\w\s]/.test(value)) score += 1;
  return Math.min(score, 4);
}

const ROLES = {
  user: { label: 'Пользователь', tone: 'blue' },
  student: { label: 'Студент', tone: 'blue' },
  teacher: { label: 'Преподаватель', tone: 'violet' },
  admin: { label: 'Администратор', tone: 'amber' },
};

function roleBadge(role) {
  const meta = ROLES[role] ?? { label: role, tone: 'muted' };
  return `<span class="badge badge--${meta.tone}">${esc(meta.label)}</span>`;
}

function deviceOf(userAgent) {
  const ua = userAgent ?? '';
  if (!ua) return { title: 'Неизвестное устройство', kind: 'monitor', detail: 'без User-Agent' };

  let os = '';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod|iOS/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/curl|PostmanRuntime|axios|node-fetch|undici/i.test(ua)) browser = 'API-клиент';

  const mobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  const title = [browser, os].filter(Boolean).join(' · ') || 'Другое устройство';
  const detail = ua.length > 64 ? `${ua.slice(0, 64)}…` : ua;
  return { title, kind: mobile ? 'smartphone' : 'monitor', detail };
}

/* --------------------------------------------------------------------------
   Auth layout
   -------------------------------------------------------------------------- */

const BRAND_PANEL = `
  <section class="brand">
    <div>${logoMark()}</div>
    <div>
      <h2 class="brand__headline">Один аккаунт.<br />Все продукты <em>Congix</em>.</h2>
      <p class="brand__lede">
        Единый вход, двухфакторная защита и OAuth 2.0. Меньше паролей — больше контроля
        над тем, кто и что видит.
      </p>
      <ul class="brand__points">
        <li>${icon('shield')} TOTP-защита и одноразовые резервные коды</li>
        <li>${icon('key')} OAuth 2.0 + PKCE для ваших приложений</li>
        <li>${icon('monitor')} Список устройств с мгновенным отзывом</li>
        <li>${icon('activity')} Журнал действий и роли со скоупами</li>
      </ul>
      <div class="mock" aria-hidden="true">
        <div class="mock__top">
          <span class="mock__app">CA</span>
          <div>
            <div class="mock__title">Congix Academy</div>
            <div class="mock__sub">запрашивает доступ к аккаунту</div>
          </div>
        </div>
        <div class="mock__scopes">
          <div class="mock__scope"><i>✓</i> Основные данные профиля</div>
          <div class="mock__scope"><i>✓</i> Адрес электронной почты</div>
        </div>
        <div class="mock__actions">
          <span class="mock__btn">Отклонить</span>
          <span class="mock__btn mock__btn--primary">Разрешить</span>
        </div>
      </div>
    </div>
    <div class="brand__footer">
      <span><i class="brand__pulse"></i> Все системы в норме</span>
      <span>© ${new Date().getFullYear()} Congix</span>
    </div>
  </section>
`;

const SOCIAL_ICONS = {
  google: `<svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z" fill="#4285F4"/>
    <path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z" fill="#34A853"/>
    <path d="M6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9l3.3-2.5Z" fill="#FBBC05"/>
    <path d="M12 6c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6Z" fill="#EA4335"/>
  </svg>`,
  github: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/>
    <path d="M9 18c-4.51 2-5-2-7-2"/>
  </svg>`,
  gitlab: `<svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 21.5 2.5 14l3.2-9.5 3.3 9.5h6L18.3 4.5 21.5 14 12 21.5Z" fill="#FC6D26"/>
    <path d="M12 21.5 8.9 14h6.2L12 21.5Z" fill="#E24329"/>
  </svg>`,
  yandex: `<svg viewBox="0 0 24 24" aria-hidden="true">
    <rect width="24" height="24" rx="7" fill="#FC3F1D"/>
    <path d="M13.6 18h2.3V6h-3.4c-2.4 0-4.1 1.4-4.1 3.7 0 1.8.9 2.9 2.5 3.6l-2.8 4.7h2.5l2.6-4.5h.4V18Zm0-10.3v4.4h-1c-1.3 0-2.1-.8-2.1-2.2 0-1.5.8-2.2 2.1-2.2h1Z" fill="#fff"/>
  </svg>`,
};

function authFooter() {
  return `
    <footer class="auth-bottom">
      <span class="auth-bottom__hint">${t('incognito')}</span>
      <div class="auth-bottom__links">
        ${langSwitcher()}
        <a href="#/help">${t('help')}</a>
        <a href="#/support">${t('support')}</a>
        <a href="#/privacy">${t('privacy')}</a>
        <a href="#/terms">${t('terms')}</a>
        <span class="auth-bottom__copy">© ${new Date().getFullYear()} Congix</span>
      </div>
    </footer>
  `;
}

function authScreen({ title, subtitle, content, wide = false }) {
  document.body.dataset.screen = 'auth';
  app.innerHTML = `
    <div class="auth-bg" aria-hidden="true"><img src="/app/bg.jpg" alt="" /></div>
    <main class="auth-page">
      <section class="login-card ${wide ? 'login-card--wide' : ''}">
        <div class="login-card__brand">${logoMark('mark--sm')}</div>
        <h1>${title}</h1>
        ${subtitle ? `<p class="login-card__sub">${subtitle}</p>` : ''}
        ${content}
      </section>
      <p class="auth-tagline">${t('tagline')}<br /><a href="#/help">${t('learnMore')}</a></p>
      ${authFooter()}
    </main>
  `;
  bindLangSwitcher(app, () => renderRoute());
}

function socialBlock() {
  return `
    <div class="divider">${t('orVia')}</div>
    <div class="social-row" id="social-row">
      ${Object.entries(SOCIAL_ICONS)
        .map(
          ([id, svg]) =>
            `<button class="social-icon" type="button" data-social="${id}" aria-label="${id}" title="${id}">${svg}</button>`,
        )
        .join('')}
    </div>
    <p class="auth-note" id="social-note" hidden></p>
  `;
}

async function bindSocial() {
  const row = $('#social-row');
  if (!row) return;

  try {
    const data = await api('/api/auth/oauth/providers', { auth: false });
    const providers = data.providers ?? [];

    for (const provider of providers) {
      const button = row.querySelector(`[data-social="${provider.id}"]`);
      if (!button) continue;

      if (provider.enabled) {
        button.title = provider.name;
        button.addEventListener('click', () => {
          window.location.href = `/api/auth/oauth/${provider.id}`;
        });
      } else {
        button.classList.add('is-off');
        button.setAttribute('aria-disabled', 'true');
        button.title = t('socialUnavailable', { provider: provider.name });
      }
    }

    const note = $('#social-note');
    if (note && providers.some((provider) => !provider.enabled)) {
      note.hidden = false;
      note.textContent = t('socialSetup');
    }
  } catch {
    /* the icons stay visible; a failed lookup must not break sign-in */
  }
}

function authTabs(active) {
  return `
    <nav class="segmented" aria-label="Вход или регистрация">
      <a class="segmented__btn ${active === 'login' ? 'is-active' : ''}" href="#/login">Вход</a>
      <a class="segmented__btn ${active === 'register' ? 'is-active' : ''}" href="#/register">Регистрация</a>
    </nav>
  `;
}

function passwordField(id, label, { autocomplete = 'current-password', hint = '' } = {}) {
  return `
    <div class="field">
      <label class="field__label" for="${id}">${label}</label>
      <div class="input-wrap">
        <input class="input" id="${id}" name="password" type="password" autocomplete="${autocomplete}" placeholder="••••••••••" required />
        <button class="input-icon" type="button" data-toggle-password aria-label="Показать пароль">${icon('eye')}</button>
      </div>
      ${hint ? `<p class="hint">${hint}</p>` : ''}
    </div>
  `;
}

/* --------------------------------------------------------------------------
   Auth views
   -------------------------------------------------------------------------- */

function loginView() {
  authScreen({
    title: t('loginTitle'),
    subtitle: t('loginSub'),
    content: `
      <form class="form" id="login-form" novalidate>
        <div class="field">
          <label class="field__label" for="login-email">${t('email')}</label>
          <input class="input" id="login-email" name="email" type="email" autocomplete="email"
                 inputmode="email" placeholder="you@example.com" required />
        </div>
        <div class="field">
          <div class="form__meta">
            <label class="field__label" for="login-password">${t('password')}</label>
            <button class="link" type="button" id="forgot-password">${t('forgot')}</button>
          </div>
          <div class="input-wrap">
            <input class="input" id="login-password" name="password" type="password"
                   autocomplete="current-password" placeholder="••••••••••" required />
            <button class="input-icon" type="button" data-toggle-password aria-label="Показать пароль">${icon('eye')}</button>
          </div>
        </div>
        <button class="btn btn--primary btn--block" type="submit">
          ${t('signIn')} ${icon('arrowRight')}
        </button>
      </form>
      ${socialBlock()}
      <p class="auth-switch">${t('noAccount')} <a href="#/register">${t('createId')}</a></p>
    `,
  });

  const form = $('#login-form');
  passwordToggle($('#login-password'));
  bindSocial();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    clearFormError(form);

    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fieldError(form, 'email', t('errEmail'));
    }
    if (!password) return fieldError(form, 'password', t('errPasswordRequired'));

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/login', {
          method: 'POST',
          auth: false,
          body: { email, password },
        });
        if (data?.twoFactorRequired) {
          state.pendingTicket = data.ticket;
          window.location.hash = '#/2fa';
          return;
        }
        setSession(data);
        await hydrateUser();
        if (await continuePendingAuthorization()) return;
        toast(`С возвращением, ${state.user?.name || state.user?.email || ''}`.trim());
        window.location.hash = '#/overview';
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });

  $('#forgot-password').addEventListener('click', () => forgotPasswordDialog(emailValue()));
}

function emailValue() {
  return $('#login-email')?.value.trim() || state.user?.email || '';
}

function forgotPasswordDialog(prefill) {
  const modal = openModal(`
    <h3>${t('resetRequestTitle')}</h3>
    <p>${t('resetRequestSub')}</p>
    <form class="form" id="reset-request-form" style="margin-top:16px" novalidate>
      <div class="field">
        <label class="field__label" for="reset-email">${t('email')}</label>
        <input class="input" id="reset-email" name="email" type="email" autocomplete="email"
               placeholder="you@example.com" value="${esc(prefill)}" required />
      </div>
      <button class="btn btn--primary btn--block" type="submit">${t('sendLink')}</button>
    </form>
  `);

  const form = modal.element.querySelector('#reset-request-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    const email = form.email.value.trim();
    if (!email) return fieldError(form, 'email', 'Введите email.');

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/password/reset/request', {
          method: 'POST',
          auth: false,
          body: { email },
        });
        modal.close();
        toast(data?.message ?? 'Если адрес существует, письмо отправлено.', 'info');
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });
}

function registerView() {
  authScreen({
    title: t('registerTitle'),
    subtitle: t('registerSub'),
    content: `
      <form class="form" id="register-form" novalidate>
        <div class="field">
          <label class="field__label" for="register-name">${t('name')}</label>
          <input class="input" id="register-name" name="name" type="text" autocomplete="name"
                 maxlength="100" placeholder="${t('namePlaceholder')}" required />
        </div>
        <div class="field">
          <label class="field__label" for="register-email">${t('email')}</label>
          <input class="input" id="register-email" name="email" type="email" autocomplete="email"
                 inputmode="email" placeholder="you@example.com" required />
        </div>
        ${passwordField('register-password', t('password'), {
          autocomplete: 'new-password',
          hint: t('passwordHint'),
        })}
        <div class="meter" data-score="0" id="password-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <button class="btn btn--primary btn--block" type="submit">
          ${t('createAccount')} ${icon('arrowRight')}
        </button>
      </form>
      <p class="auth-switch">${t('haveAccount')} <a href="#/login">${t('signInLink')}</a></p>
    `,
  });

  const form = $('#register-form');
  const password = $('#register-password');
  const meter = $('#password-meter');
  passwordToggle(password);

  password.addEventListener('input', () => {
    meter.dataset.score = String(scorePassword(password.value));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    clearFormError(form);

    const email = form.email.value.trim();
    const value = password.value;
    const name = form.name.value.trim();

    if (!name) return fieldError(form, 'name', t('errName'));
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fieldError(form, 'email', t('errEmail'));
    }
    if (value.length < 8) return fieldError(form, 'password', t('errPasswordShort'));
    if (new TextEncoder().encode(value).length > 72) {
      return fieldError(form, 'password', t('errPasswordLong'));
    }

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/register', {
          method: 'POST',
          auth: false,
          body: { email, password: value, name },
        });
        setSession(data);
        state.user = data.user;
        state.scopes = data.scopes ?? [];
        if (await continuePendingAuthorization()) return;
        toast('Аккаунт создан. Проверьте почту, чтобы подтвердить email.', 'success', 6000);
        window.location.hash = '#/overview';
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });
}

function twoFactorView() {
  if (!state.pendingTicket) {
    window.location.hash = '#/login';
    return;
  }

  authScreen({
    title: t('twoFaTitle'),
    subtitle: t('twoFaSub'),
    content: `
      <div class="challenge">
        <span class="challenge__icon">${icon('shield')}</span>
        <p class="muted" style="font-size:13px">${t('twoFaSub')}</p>
      </div>
      <form class="form" id="two-factor-form" novalidate>
        <div class="field">
          <label class="field__label sr-only" for="two-factor-code">${t('codeLabel')}</label>
          <input class="input code-input" id="two-factor-code" name="code" type="text"
                 inputmode="numeric" autocomplete="one-time-code" maxlength="6"
                 placeholder="000000" required autofocus />
          <div class="form__meta">
            <span class="faint">${t('codeHint')}</span>
            <button class="link" type="button" id="use-recovery">${t('useRecovery')}</button>
          </div>
        </div>
        <button class="btn btn--primary btn--block" type="submit">${t('confirm')}</button>
        <a class="btn btn--ghost btn--block" href="#/login" id="cancel-two-factor">${t('otherAccount')}</a>
      </form>
    `,
  });

  const form = $('#two-factor-form');
  const codeInput = $('#two-factor-code');
  let recoveryMode = false;

  $('#use-recovery').addEventListener('click', () => {
    recoveryMode = !recoveryMode;
    codeInput.value = '';
    codeInput.classList.toggle('code-input', !recoveryMode);
    codeInput.maxLength = recoveryMode ? 32 : 6;
    codeInput.inputMode = recoveryMode ? 'text' : 'numeric';
    codeInput.placeholder = recoveryMode ? 'XXXX-XXXX' : '000000';
    $('#use-recovery').textContent = recoveryMode ? t('useApp') : t('useRecovery');
    codeInput.focus();
  });

  $('#cancel-two-factor').addEventListener('click', () => {
    state.pendingTicket = null;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    const code = codeInput.value.trim();
    if (!code) return fieldError(form, 'code', t('errCode'));

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/2fa/verify', {
          method: 'POST',
          auth: false,
          body: { ticket: state.pendingTicket, code },
        });
        state.pendingTicket = null;
        setSession(data);
        await hydrateUser();
        if (await continuePendingAuthorization()) return;
        toast('Вход подтверждён.');
        window.location.hash = '#/overview';
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });
}

/* --------------------------------------------------------------------------
   App shell
   -------------------------------------------------------------------------- */

const NAV = [
  { hash: '#/overview', label: 'Обзор', icon: 'grid' },
  { hash: '#/security', label: 'Безопасность', icon: 'shield' },
  { hash: '#/sessions', label: 'Сессии', icon: 'monitor', count: 'sessions' },
  { hash: '#/admin', label: 'Администрирование', icon: 'users', scope: 'admin:users' },
  { hash: '#/clients', label: 'OAuth-клиенты', icon: 'key', scope: 'admin:clients' },
];

function appShell({ title, eyebrow, active, actions = '', content }) {
  document.body.dataset.screen = 'app';
  const nav = NAV.filter((item) => !item.scope || can(item.scope))
    .map(
      (item) => `
        <a class="nav-item ${active === item.hash ? 'is-active' : ''}" href="${item.hash}">
          ${icon(item.icon)}
          <span>${item.label}</span>
          ${item.count === 'sessions' && state.sessionCount ? `<span class="nav-item__count">${state.sessionCount}</span>` : ''}
        </a>
      `,
    )
    .join('');

  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="sidebar__brand">${logoMark('mark--sm')}</div>
        <nav class="nav" aria-label="Основная навигация">
          <span class="nav__label">Аккаунт</span>
          ${nav}
        </nav>
        <div class="sidebar__spacer"></div>
        <div class="sidebar__card">
          <div class="sidebar__card-title">${icon('sparkles')} Безопасность</div>
          <p>Проверьте устройства и включите двухфакторную защиту — это две минуты.</p>
        </div>
        <div class="sidebar__foot">
          <a class="userbox" href="#/overview">
            <span class="avatar">${esc(initials(state.user))}</span>
            <span class="userbox__meta">
              <span class="userbox__name">${esc(state.user?.name || 'Без имени')}</span>
              <span class="userbox__role">${esc(ROLES[state.user?.role]?.label ?? state.user?.role ?? '')}</span>
            </span>
            ${icon('arrowRight')}
          </a>
          <button class="icon-btn icon-btn--danger" type="button" data-action="logout" aria-label="Выйти" title="Выйти">
            ${icon('logout')}
          </button>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <div class="topbar__titles">
            <div class="topbar__eyebrow">${esc(eyebrow)}</div>
            <h1>${esc(title)}</h1>
          </div>
          <div class="topbar__actions">
            ${
              state.user?.emailVerified
                ? '<span class="badge badge--green"><i></i> Почта подтверждена</span>'
                : '<a class="badge badge--amber" href="#/overview"><i></i> Подтвердите почту</a>'
            }
            ${actions}
            <a class="topbar__user" href="#/overview" aria-label="Профиль">
              <span class="avatar avatar--sm">${esc(initials(state.user))}</span>
            </a>
          </div>
        </header>
        <main class="content">${content}</main>
      </div>
    </div>
  `;
}

async function hydrateUser() {
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
    state.scopes = data.scopes ?? [];
  } catch {
    /* the guard will send the visitor back to the login screen */
  }
}

function go(hash) {
  if (window.location.hash === hash) renderRoute();
  else window.location.hash = hash;
}

/* --------------------------------------------------------------------------
   Overview
   -------------------------------------------------------------------------- */

async function overviewView() {
  appShell({
    eyebrow: 'Аккаунт',
    title: 'Обзор',
    active: '#/overview',
    content: skeletonPanels(),
  });

  let me;
  let sessions;
  let twoFactor;
  try {
    [me, sessions, twoFactor] = await Promise.all([
      api('/api/auth/me'),
      api('/api/auth/sessions').catch(() => ({ sessions: [] })),
      api('/api/auth/2fa').catch(() => ({ enabled: false })),
    ]);
  } catch (error) {
    if (error.status === 401) return;
    appShell({
      eyebrow: 'Аккаунт',
      title: 'Обзор',
      active: '#/overview',
      content: emptyPanel('alert', 'Не удалось загрузить профиль', error.message),
    });
    return;
  }

  state.user = me.user;
  state.scopes = me.scopes ?? [];
  state.twoFactorEnabled = Boolean(twoFactor.enabled);
  state.sessionCount = sessions.sessions?.length ?? 0;

  const user = me.user;
  const scopes = me.scopes ?? [];
  const activeSessions = sessions.sessions ?? [];
  const displayName = user.name || user.email.split('@')[0];
  const checklistDone = Boolean(user.emailVerified) && state.twoFactorEnabled;

  appShell({
    eyebrow: 'Аккаунт',
    title: 'Обзор',
    active: '#/overview',
    actions: '<button class="btn btn--sm btn--ghost" type="button" data-action="logout">' + icon('logout') + ' Выйти</button>',
    content: `
      <section class="hero">
        <span class="hero__grid" aria-hidden="true"></span>
        <div class="hero__inner">
          <span class="avatar avatar--lg">${esc(initials(user))}</span>
          <div class="hero__id">
            <h2 class="hero__name">${esc(displayName)}</h2>
            <span class="hero__email">${esc(user.email)}</span>
            <div class="hero__meta">
              ${roleBadge(user.role)}
              ${
                user.emailVerified
                  ? '<span class="badge badge--green"><i></i> Почта подтверждена</span>'
                  : '<span class="badge badge--amber"><i></i> Почта не подтверждена</span>'
              }
              ${
                state.twoFactorEnabled
                  ? '<span class="badge badge--violet">' + icon('shield') + ' 2FA включена</span>'
                  : '<span class="badge badge--muted">2FA выключена</span>'
              }
            </div>
          </div>
          <div class="hero__actions">
            <a class="btn" href="#/security">${icon('shield')} Безопасность</a>
            <a class="btn btn--outline" href="#/sessions">${icon('monitor')} Сессии</a>
          </div>
        </div>
      </section>

      <section class="grid-3">
        <article class="stat">
          <div class="stat__top"><span class="stat__icon ${user.emailVerified ? 'stat__icon--green' : 'stat__icon--amber'}">${icon('mail')}</span> Почта</div>
          <div class="stat__value">${user.emailVerified ? 'Подтверждена' : 'Не подтверждена'}</div>
          <div class="stat__note">${
            user.emailVerified
              ? 'Адрес можно использовать для восстановления.'
              : 'Подтвердите адрес, чтобы не потерять доступ.'
          }</div>
          ${
            user.emailVerified
              ? ''
              : '<button class="btn btn--sm" type="button" data-action="send-verification">Отправить письмо</button>'
          }
        </article>

        <article class="stat">
          <div class="stat__top"><span class="stat__icon ${state.twoFactorEnabled ? 'stat__icon--violet' : 'stat__icon--amber'}">${icon('shield')}</span> Двухфакторная защита</div>
          <div class="stat__value">${state.twoFactorEnabled ? 'Включена' : 'Выключена'}</div>
          <div class="stat__note">${
            state.twoFactorEnabled
              ? 'Вход подтверждается кодом из приложения.'
              : 'Добавьте второй фактор — пароля недостаточно.'
          }</div>
          <a class="btn btn--sm" href="#/security">${state.twoFactorEnabled ? 'Управлять' : 'Настроить'}</a>
        </article>

        <article class="stat">
          <div class="stat__top"><span class="stat__icon stat__icon--blue">${icon('monitor')}</span> Активные сессии</div>
          <div class="stat__value">${activeSessions.length}</div>
          <div class="stat__note">${plural(activeSessions.length, 'устройство', 'устройства', 'устройств')} с доступом к аккаунту</div>
          <a class="btn btn--sm" href="#/sessions">Открыть список</a>
        </article>
      </section>

      <section class="grid-2">
        <article class="panel">
          <div class="panel__head">
            <div>
              <h3>Доступ и права</h3>
              <p>Скоупы пересчитываются из роли на каждом запросе</p>
            </div>
            ${roleBadge(user.role)}
          </div>
          <div class="panel__body stack">
            <div>
              <div class="field__label">Скоупы</div>
              <div class="chips" style="margin-top:8px">
                ${scopes.map((scope) => `<span class="chip">${esc(scope)}</span>`).join('') || '<span class="faint">—</span>'}
              </div>
            </div>
            <div>
              <div class="field__label">Идентификатор пользователя</div>
              <div class="secret" style="margin-top:8px">
                <code>${esc(user.id)}</code>
                <button class="icon-btn" type="button" data-copy="${esc(user.id)}" aria-label="Скопировать ID">${icon('copy')}</button>
              </div>
            </div>
            <div class="callout">
              ${icon('book')}
              <span>Этот идентификатор — значение <span class="mono">sub</span> в ID-токене. Он не меняется при смене почты или имени.</span>
            </div>
          </div>
        </article>

        <article class="panel">
          <div class="panel__head">
            <div>
              <h3>Чек-лист безопасности</h3>
              <p>${checklistDone ? 'Всё готово — аккаунт защищён' : 'Два шага для полной защиты'}</p>
            </div>
            ${checklistDone ? '<span class="badge badge--green"><i></i> Готово</span>' : '<span class="badge badge--amber">Осталось шагов: ' + (2 - Number(user.emailVerified) - Number(state.twoFactorEnabled)) + '</span>'}
          </div>
          <div class="panel__body checklist">
            <div class="checklist__item ${user.emailVerified ? 'is-done' : ''}">
              <span class="checklist__mark">${icon('check')}</span>
              <span class="checklist__text">
                <strong>Подтверждение почты</strong>
                <span>${user.emailVerified ? 'Адрес подтверждён' : 'Нужно для восстановления пароля'}</span>
              </span>
              ${user.emailVerified ? '' : '<button class="btn btn--sm" type="button" data-action="send-verification">Отправить</button>'}
            </div>
            <div class="checklist__item ${state.twoFactorEnabled ? 'is-done' : ''}">
              <span class="checklist__mark">${icon('check')}</span>
              <span class="checklist__text">
                <strong>Двухфакторная аутентификация</strong>
                <span>${state.twoFactorEnabled ? 'TOTP включён' : 'Защита даже при утечке пароля'}</span>
              </span>
              ${state.twoFactorEnabled ? '' : '<a class="btn btn--sm" href="#/security">Настроить</a>'}
            </div>
            <div class="checklist__item">
              <span class="checklist__mark">${icon('clock')}</span>
              <span class="checklist__text">
                <strong>Резервная смена пароля</strong>
                <span>Отправим ссылку на подтверждённый адрес</span>
              </span>
              <button class="btn btn--sm" type="button" data-action="reset-password">Сбросить</button>
            </div>
          </div>
        </article>
      </section>
    `,
  });

  bindCommonActions();

  $('[data-action="send-verification"]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/verify-email/request', {
          method: 'POST',
          body: { email: user.email },
        });
        toast(data?.message ?? 'Письмо отправлено.', 'info');
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });

  $('[data-action="reset-password"]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/password/reset/request', {
          method: 'POST',
          body: { email: user.email },
        });
        toast(data?.message ?? 'Если адрес существует, письмо отправлено.', 'info');
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });
}

/* --------------------------------------------------------------------------
   Security
   -------------------------------------------------------------------------- */

async function securityView() {
  appShell({
    eyebrow: 'Аккаунт',
    title: 'Безопасность',
    active: '#/security',
    content: skeletonPanels(),
  });

  let twoFactor;
  try {
    [twoFactor] = await Promise.all([api('/api/auth/2fa')]);
  } catch (error) {
    if (error.status === 401) return;
    appShell({
      eyebrow: 'Аккаунт',
      title: 'Безопасность',
      active: '#/security',
      content: emptyPanel('alert', 'Не удалось загрузить настройки', error.message),
    });
    return;
  }

  state.twoFactorEnabled = Boolean(twoFactor.enabled);
  renderSecurity();
}

function renderSecurity() {
  const enabled = state.twoFactorEnabled;

  appShell({
    eyebrow: 'Аккаунт',
    title: 'Безопасность',
    active: '#/security',
    actions: '<button class="btn btn--sm btn--ghost" type="button" data-action="logout">' + icon('logout') + ' Выйти</button>',
    content: `
      <section class="grid-2">
        <article class="panel">
          <div class="panel__head">
            <span class="stat__icon stat__icon--violet">${icon('shield')}</span>
            <div>
              <h3>Двухфакторная аутентификация</h3>
              <p>Приложение-аутентификатор, TOTP</p>
            </div>
            ${enabled ? '<span class="badge badge--green"><i></i> Включена</span>' : '<span class="badge badge--muted">Выключена</span>'}
          </div>

          ${
            enabled
              ? `
            <div class="panel__body stack">
              <p class="muted" style="font-size:13px">
                Вход в аккаунт требует код из приложения. Резервные коды показывались один раз
                при включении — сохраните их заранее.
              </p>
              <div class="callout">
                ${icon('lock')}
                <span>Чтобы выключить защиту, подтвердите пароль и текущий код (или один резервный).</span>
              </div>
              <form class="form" id="disable-2fa-form" novalidate>
                <div class="field">
                  <label class="field__label" for="disable-password">Пароль</label>
                  <input class="input" id="disable-password" name="password" type="password"
                         autocomplete="current-password" required />
                </div>
                <div class="field">
                  <label class="field__label" for="disable-code">Код подтверждения</label>
                  <input class="input" id="disable-code" name="code" type="text"
                         inputmode="numeric" autocomplete="one-time-code" placeholder="000000 или резервный код" required />
                </div>
                <button class="btn btn--danger" type="submit">${icon('shield')} Выключить 2FA</button>
              </form>
            </div>
          `
              : `
            <div class="panel__body stack">
              <p class="muted" style="font-size:13px">
                Пароль можно украсть. Код из аутентификатора — нет. Подключите Google Authenticator,
                1Password, Authy или любое TOTP-приложение.
              </p>
              <div id="setup-2fa"></div>
              <button class="btn btn--primary" type="button" id="start-2fa">${icon('shield')} Начать настройку</button>
            </div>
          `
          }
        </article>

        <div class="stack">
          <article class="panel">
            <div class="panel__head">
              <span class="stat__icon stat__icon--blue">${icon('key')}</span>
              <div>
                <h3>Пароль</h3>
                <p>Сброс по почте — 30 минут на ссылку</p>
              </div>
            </div>
            <div class="panel__body stack">
              <p class="muted" style="font-size:13px">
                После смены пароля все сессии на всех устройствах завершаются.
              </p>
              <button class="btn" type="button" id="request-reset">${icon('mail')} Отправить ссылку</button>
            </div>
          </article>

          <article class="panel">
            <div class="panel__head">
              <span class="stat__icon stat__icon--green">${icon('activity')}</span>
              <div>
                <h3>Активные сессии</h3>
                <p>Выход действует сразу</p>
              </div>
            </div>
            <div class="panel__body stack">
              <p class="muted" style="font-size:13px">
                Если видите незнакомое устройство — завершите его сессию и смените пароль.
              </p>
              <a class="btn" href="#/sessions">${icon('monitor')} Открыть сессии</a>
            </div>
          </article>
        </div>
      </section>
    `,
  });

  bindCommonActions();

  $('#request-reset')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/password/reset/request', {
          method: 'POST',
          body: { email: state.user?.email },
        });
        toast(data?.message ?? 'Письмо отправлено.', 'info');
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });

  if (enabled) {
    const form = $('#disable-2fa-form');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      const password = form.password.value;
      const code = form.code.value.trim();
      if (!password) return fieldError(form, 'password', 'Введите пароль.');
      if (!code) return fieldError(form, 'code', 'Введите код.');

      const confirmed = await confirmDialog({
        title: 'Выключить двухфакторную защиту?',
        message: 'Аккаунт останется защищён только паролем. Включить защиту снова можно в любой момент.',
        confirmLabel: 'Выключить',
        danger: true,
      });
      if (!confirmed) return;

      const button = form.querySelector('button[type="submit"]');
      await withLoading(button, async () => {
        try {
          await api('/api/auth/2fa/disable', { method: 'POST', body: { password, code } });
          state.twoFactorEnabled = false;
          toast('Двухфакторная защита выключена.');
          renderSecurity();
        } catch (error) {
          showFormError(form, error.message);
        }
      });
    });
    return;
  }

  $('#start-2fa')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withLoading(button, async () => {
      try {
        const data = await api('/api/auth/2fa/setup', { method: 'POST' });
        renderSetup(data);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });
}

function renderSetup(data) {
  const container = $('#setup-2fa');
  if (!container) return;

  const uri = data.otpauthUrl ?? '';
  const account = uri.match(/issuer=([^&]+)/)?.[1] ?? 'Congix ID';

  container.innerHTML = `
    <div class="stack" id="setup-step">
      <div class="callout">
        ${icon('book')}
        <span>Добавьте аккаунт вручную в приложении: имя <b>${esc(decodeURIComponent(account))}</b>,
        тип — по времени (TOTP), 6 цифр, шаг 30 секунд.</span>
      </div>
      <div>
        <div class="field__label">Секретный ключ</div>
        <div class="secret" style="margin-top:8px">
          <code>${esc(data.secret)}</code>
          <button class="icon-btn" type="button" data-copy="${esc(data.secret)}" aria-label="Скопировать ключ">${icon('copy')}</button>
        </div>
      </div>
      <a class="btn btn--sm btn--outline" href="${esc(uri)}">${icon('external')} Открыть в приложении</a>
      <form class="form" id="enable-2fa-form" novalidate>
        <div class="field">
          <label class="field__label" for="enable-code">Код из приложения</label>
          <input class="input code-input" id="enable-code" name="code" type="text" inputmode="numeric"
                 autocomplete="one-time-code" maxlength="6" placeholder="000000" required />
        </div>
        <button class="btn btn--primary" type="submit">${icon('check')} Включить защиту</button>
      </form>
    </div>
  `;

  $('#start-2fa')?.classList.add('hidden');

  const form = $('#enable-2fa-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    const code = form.code.value.trim();
    if (!code) return fieldError(form, 'code', 'Введите код из приложения.');

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const result = await api('/api/auth/2fa/enable', { method: 'POST', body: { code } });
        state.twoFactorEnabled = true;
        renderRecoveryCodes(result.recoveryCodes ?? []);
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });
}

function renderRecoveryCodes(codes) {
  const container = $('#setup-2fa');
  if (!container) return;
  const list = codes.join('\n');

  container.innerHTML = `
    <div class="stack">
      <div class="result" style="padding:6px 0 2px">
        <span class="result__icon result__icon--ok">${icon('check')}</span>
        <h2>Защита включена</h2>
        <p>Сохраните резервные коды. Каждый работает один раз — больше их не показать.</p>
      </div>
      <div class="code-list">${codes.map((code) => `<code>${esc(code)}</code>`).join('')}</div>
      <div class="gap-8">
        <button class="btn btn--sm" type="button" data-copy="${esc(list)}">${icon('copy')} Скопировать все</button>
        <button class="btn btn--sm btn--outline" type="button" id="codes-done">Готово</button>
      </div>
    </div>
  `;

  bindCommonActions();
  $('#codes-done')?.addEventListener('click', () => {
    renderSecurity();
    toast('Резервные коды сохранены? Проверьте, что они у вас.');
  });
}

/* --------------------------------------------------------------------------
   Sessions
   -------------------------------------------------------------------------- */

async function sessionsView() {
  appShell({
    eyebrow: 'Аккаунт',
    title: 'Сессии',
    active: '#/sessions',
    content: skeletonPanels(),
  });

  let data;
  try {
    data = await api('/api/auth/sessions');
  } catch (error) {
    if (error.status === 401) return;
    appShell({
      eyebrow: 'Аккаунт',
      title: 'Сессии',
      active: '#/sessions',
      content: emptyPanel('alert', 'Не удалось загрузить сессии', error.message),
    });
    return;
  }

  const sessions = data.sessions ?? [];
  state.sessionCount = sessions.length;

  appShell({
    eyebrow: 'Аккаунт',
    title: 'Сессии',
    active: '#/sessions',
    actions: '<button class="btn btn--sm btn--ghost" type="button" data-action="logout">' + icon('logout') + ' Выйти</button>',
    content: `
      <section class="panel">
        <div class="panel__head">
          <span class="stat__icon stat__icon--blue">${icon('monitor')}</span>
          <div>
            <h3>Устройства с доступом</h3>
            <p>${sessions.length} ${plural(sessions.length, 'активная сессия', 'активные сессии', 'активных сессий')}</p>
          </div>
          <button class="btn btn--sm btn--outline" type="button" id="refresh-sessions">${icon('refresh')} Обновить</button>
        </div>

        ${
          sessions.length === 0
            ? emptyPanel('monitor', 'Сессий нет', 'Похоже, вы вышли на всех устройствах.')
            : `<div class="rows">${sessions.map(sessionRow).join('')}</div>`
        }

        <div class="panel__footer">
          <span class="faint" style="font-size:12px">Выход из сессии мгновенно лишает её токены силы.</span>
          <button class="btn btn--sm btn--danger" type="button" id="logout-all" style="margin-left:auto">
            ${icon('logout')} Завершить все сессии
          </button>
        </div>
      </section>

      <div class="callout">
        ${icon('shield')}
        <span>Access-токен живёт 15 минут и привязан к сессии. Даже если его перехватят, отзыв сессии
        закрывает доступ сразу, а не после истечения срока.</span>
      </div>
    `,
  });

  bindCommonActions();

  $('#refresh-sessions')?.addEventListener('click', () => sessionsView());

  $$('[data-revoke-session]').forEach((button) => {
    button.addEventListener('click', async () => {
      const confirmed = await confirmDialog({
        title: 'Завершить сессию?',
        message: 'Устройство потеряет доступ к аккаунту и должно будет войти заново.',
        confirmLabel: 'Завершить',
        danger: true,
      });
      if (!confirmed) return;

      await withLoading(button, async () => {
        try {
          await api(`/api/auth/sessions/${button.dataset.revokeSession}`, { method: 'DELETE' });
          toast('Сессия завершена.');
          sessionsView();
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  });

  $('#logout-all')?.addEventListener('click', async (event) => {
    const confirmed = await confirmDialog({
      title: 'Выйти на всех устройствах?',
      message: 'Все сессии, включая текущую, будут завершены. Придётся войти заново.',
      confirmLabel: 'Завершить все',
      danger: true,
    });
    if (!confirmed) return;

    const button = event.currentTarget;
    await withLoading(button, async () => {
      try {
        await api('/api/auth/logout-all', { method: 'POST' });
        clearSession();
        toast('Все сессии завершены.', 'info');
        go('#/login');
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });
}

function sessionRow(session) {
  const device = deviceOf(session.userAgent);
  return `
    <div class="row">
      <span class="row__icon">${icon(device.kind)}</span>
      <div class="row__main">
        <div class="row__title">
          ${esc(device.title)}
          ${session.current ? '<span class="badge badge--green"><i></i> Это устройство</span>' : ''}
        </div>
        <div class="row__sub">
          <span>${session.ip ? esc(session.ip) : 'IP скрыт'}</span>
          <span class="dot">активность ${timeAgo(session.lastUsedAt)}</span>
          <span class="dot">создана ${formatDate(session.createdAt)}</span>
        </div>
        <div class="row__sub faint">${esc(device.detail)}</div>
      </div>
      <div class="row__actions">
        ${
          session.current
            ? ''
            : `<button class="btn btn--sm btn--danger" type="button" data-revoke-session="${esc(session.id)}">Завершить</button>`
        }
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
   Admin
   -------------------------------------------------------------------------- */

function adminView() {
  if (!can('admin:users')) {
    appShell({
      eyebrow: 'Управление',
      title: 'Администрирование',
      active: '#/admin',
      content: emptyPanel('lock', 'Нет доступа', 'Раздел доступен администраторам со скоупом admin:users.'),
    });
    bindCommonActions();
    return;
  }

  let offset = 0;
  let query = '';

  appShell({
    eyebrow: 'Управление',
    title: 'Администрирование',
    active: '#/admin',
    content: `
      <section class="panel">
        <div class="panel__head">
          <span class="stat__icon stat__icon--violet">${icon('users')}</span>
          <div>
            <h3>Пользователи</h3>
            <p>Роли и блокировки применяются к живым сессиям сразу</p>
          </div>
          <span class="badge badge--muted" id="users-total">—</span>
        </div>
        <div class="toolbar">
          <div class="search">
            ${icon('search')}
            <input class="input" id="user-search" type="search" placeholder="Поиск по email или имени" autocomplete="off" />
          </div>
          <div class="toolbar__right">
            <button class="btn btn--sm btn--ghost" type="button" id="users-refresh">${icon('refresh')} Обновить</button>
          </div>
        </div>
        <div class="table-wrap" id="users-table">
          ${skeletonRows(5)}
        </div>
        <div class="pager">
          <span id="users-range">—</span>
          <div class="pager__right">
            <button class="btn btn--sm btn--ghost" type="button" id="users-prev" disabled>${icon('arrowLeft')} Назад</button>
            <button class="btn btn--sm btn--ghost" type="button" id="users-next" disabled>Дальше ${icon('arrowRight')}</button>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="stat__icon stat__icon--amber">${icon('activity')}</span>
          <div>
            <h3>Журнал аудита</h3>
            <p>Входы, роли, блокировки, 2FA и OAuth-клиенты</p>
          </div>
          ${can('audit:read') ? '<button class="btn btn--sm btn--ghost" type="button" id="audit-refresh">' + icon('refresh') + ' Обновить</button>' : ''}
        </div>
        <div class="table-wrap" id="audit-table">
          ${can('audit:read') ? skeletonRows(4) : emptyPanel('lock', 'Нет доступа к журналу', 'Нужен скоуп audit:read.')}
        </div>
      </section>
    `,
  });

  bindCommonActions();

  const table = $('#users-table');
  const prev = $('#users-prev');
  const next = $('#users-next');

  async function loadUsers() {
    table.innerHTML = skeletonRows(5);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
      if (query) params.set('q', query);
      const data = await api(`/api/admin/users?${params}`);
      const users = data.users ?? [];
      $('#users-total').textContent = `${data.total ?? users.length} всего`;
      $('#users-range').textContent =
        users.length === 0
          ? 'Ничего не найдено'
          : `${offset + 1}–${offset + users.length} из ${data.total ?? users.length}`;

      table.innerHTML =
        users.length === 0
          ? emptyPanel('search', 'Пользователи не найдены', 'Попробуйте изменить запрос.')
          : `
            <table class="table">
              <thead>
                <tr>
                  <th>Пользователь</th>
                  <th>Роль</th>
                  <th>Статус</th>
                  <th>Создан</th>
                  <th class="text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                ${users
                  .map(
                    (user) => `
                  <tr>
                    <td>
                      <div class="table__user">
                        <span class="avatar avatar--sm">${esc(initials(user))}</span>
                        <span class="table__user-meta">
                          <strong>${esc(user.name || 'Без имени')}</strong>
                          <span>${esc(user.email)}</span>
                        </span>
                      </div>
                    </td>
                    <td>
                      <select class="input" data-role-user="${esc(user.id)}" aria-label="Роль пользователя" ${user.id === state.user?.id ? 'disabled' : ''}>
                        ${[...new Set([user.role, 'user', 'admin'])]
                          .filter((role) => ROLES[role])
                          .map(
                            (role) =>
                              `<option value="${role}" ${user.role === role ? 'selected' : ''}>${ROLES[role].label}</option>`,
                          )
                          .join('')}
                      </select>
                    </td>
                    <td>
                      ${
                        user.blockedAt
                          ? '<span class="badge badge--red"><i></i> Заблокирован</span>'
                          : '<span class="badge badge--green"><i></i> Активен</span>'
                      }
                      ${user.twoFactorEnabled ? '<span class="badge badge--violet">2FA</span>' : ''}
                      ${user.emailVerified ? '' : '<span class="badge badge--amber">Почта ?</span>'}
                    </td>
                    <td class="nowrap faint">${formatDate(user.createdAt)}</td>
                    <td>
                      <div class="table__actions">
                        ${
                          user.id === state.user?.id
                            ? '<span class="faint" style="font-size:11.5px">это вы</span>'
                            : user.blockedAt
                              ? `<button class="btn btn--sm" type="button" data-unblock="${esc(user.id)}">Разблокировать</button>`
                              : `<button class="btn btn--sm btn--danger" type="button" data-block="${esc(user.id)}">Заблокировать</button>`
                        }
                      </div>
                    </td>
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
            </table>
          `;

      prev.disabled = offset === 0;
      next.disabled = offset + users.length >= (data.total ?? 0);
    } catch (error) {
      table.innerHTML = emptyPanel('alert', 'Не удалось загрузить пользователей', error.message);
    }
  }

  async function changeRole(select) {
    const userId = select.dataset.roleUser;
    const role = select.value;
    select.disabled = true;
    try {
      await api(`/api/admin/users/${userId}/role`, { method: 'PATCH', body: { role } });
      toast(`Роль изменена на «${ROLES[role].label}».`);
    } catch (error) {
      toast(error.message, 'error');
      loadUsers();
    } finally {
      select.disabled = false;
    }
  }

  table.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-role-user]');
    if (select) changeRole(select);
  });

  table.addEventListener('click', async (event) => {
    const blockButton = event.target.closest('[data-block]');
    const unblockButton = event.target.closest('[data-unblock]');
    const button = blockButton ?? unblockButton;
    if (!button) return;

    const blocking = Boolean(blockButton);
    const confirmed = await confirmDialog({
      title: blocking ? 'Заблокировать пользователя?' : 'Разблокировать пользователя?',
      message: blocking
        ? 'Все его сессии будут завершены, а вход закрыт до разблокировки.'
        : 'Пользователь снова сможет входить в аккаунт.',
      confirmLabel: blocking ? 'Заблокировать' : 'Разблокировать',
      danger: blocking,
    });
    if (!confirmed) return;

    const id = button.dataset.block ?? button.dataset.unblock;
    await withLoading(button, async () => {
      try {
        await api(`/api/admin/users/${id}/${blocking ? 'block' : 'unblock'}`, { method: 'POST' });
        toast(blocking ? 'Пользователь заблокирован.' : 'Пользователь разблокирован.');
        loadUsers();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });

  let searchTimer = null;
  $('#user-search').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      query = event.target.value.trim();
      offset = 0;
      loadUsers();
    }, 320);
  });

  prev.addEventListener('click', () => {
    offset = Math.max(0, offset - PAGE_SIZE);
    loadUsers();
  });
  next.addEventListener('click', () => {
    offset += PAGE_SIZE;
    loadUsers();
  });
  $('#users-refresh').addEventListener('click', loadUsers);

  async function loadAudit() {
    const container = $('#audit-table');
    if (!container || !can('audit:read')) return;
    container.innerHTML = skeletonRows(4);
    try {
      const data = await api('/api/admin/audit?limit=25');
      const entries = data.entries ?? [];
      container.innerHTML =
        entries.length === 0
          ? emptyPanel('activity', 'Журнал пуст', 'Здесь появятся входы и административные действия.')
          : `
            <table class="table">
              <thead>
                <tr><th>Событие</th><th>Актор</th><th>IP</th><th>Когда</th></tr>
              </thead>
              <tbody>
                ${entries
                  .map(
                    (entry) => `
                  <tr>
                    <td><span class="badge badge--muted">${esc(AUDIT_LABELS[entry.action] ?? entry.action)}</span></td>
                    <td class="table__mono">${esc(shortId(entry.actorId))}</td>
                    <td class="table__mono">${esc(entry.ip ?? '—')}</td>
                    <td class="nowrap faint">${formatDate(entry.createdAt)}</td>
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
            </table>
          `;
    } catch (error) {
      container.innerHTML = emptyPanel('alert', 'Журнал недоступен', error.message);
    }
  }

  $('#audit-refresh')?.addEventListener('click', loadAudit);

  loadUsers();
  loadAudit();
}

const AUDIT_LABELS = {
  login: 'Вход',
  register: 'Регистрация',
  password_reset: 'Сброс пароля',
  '2fa_enabled': '2FA включена',
  '2fa_disabled': '2FA выключена',
  role_changed: 'Смена роли',
  user_blocked: 'Блокировка',
  user_unblocked: 'Разблокировка',
  oauth_client_created: 'OAuth-клиент создан',
  oauth_client_tokens_revoked: 'Токены отозваны',
};

function shortId(value) {
  return value ? `${String(value).slice(0, 8)}…` : '—';
}

/* --------------------------------------------------------------------------
   OAuth clients
   -------------------------------------------------------------------------- */

function clientsView() {
  if (!can('admin:clients')) {
    appShell({
      eyebrow: 'Управление',
      title: 'OAuth-клиенты',
      active: '#/clients',
      content: emptyPanel('lock', 'Нет доступа', 'Раздел доступен со скоупом admin:clients.'),
    });
    bindCommonActions();
    return;
  }

  appShell({
    eyebrow: 'Управление',
    title: 'OAuth-клиенты',
    active: '#/clients',
    content: `
      <section class="grid-2">
        <article class="panel">
          <div class="panel__head">
            <span class="stat__icon stat__icon--violet">${icon('plus')}</span>
            <div>
              <h3>Новый клиент</h3>
              <p>Authorization code + PKCE S256</p>
            </div>
          </div>
          <div class="panel__body">
            <form class="form" id="client-form" novalidate>
              <div class="field">
                <label class="field__label" for="client-name">Название</label>
                <input class="input" id="client-name" name="name" type="text" maxlength="100"
                       placeholder="Congix Academy" required />
              </div>
              <div class="field">
                <label class="field__label" for="client-redirects">Redirect URI <small>— по одному на строку</small></label>
                <textarea class="textarea" id="client-redirects" name="redirectUris"
                          placeholder="https://academy.example.com/auth/callback" required></textarea>
                <p class="hint">Только https; http разрешён для localhost.</p>
              </div>
              <div class="field">
                <span class="field__label">Скоупы</span>
                <div class="gap-8">
                  ${['openid', 'profile', 'email']
                    .map(
                      (scope) => `
                    <label class="check">
                      <input type="checkbox" name="scopes" value="${scope}" ${scope === 'openid' ? 'checked' : ''} />
                      <span class="mono">${scope}</span>
                    </label>
                  `,
                    )
                    .join('')}
                </div>
              </div>
              <label class="check">
                <input type="checkbox" name="isPublic" />
                <span>Публичный клиент (без секрета, только PKCE)</span>
              </label>
              <button class="btn btn--primary" type="submit">${icon('key')} Зарегистрировать клиента</button>
            </form>
          </div>
        </article>

        <article class="panel">
          <div class="panel__head">
            <span class="stat__icon stat__icon--amber">${icon('shield')}</span>
            <div>
              <h3>Отзыв машинных токенов</h3>
              <p>client_credentials</p>
            </div>
          </div>
          <div class="panel__body stack">
            <p class="muted" style="font-size:13px">
              Токены, выданные клиенту, хранятся в базе. Отзыв действует сразу: следующий запрос
              в <span class="mono">/oauth/userinfo</span> получит 401.
            </p>
            <form class="form" id="revoke-form" novalidate>
              <div class="field">
                <label class="field__label" for="revoke-client">client_id</label>
                <input class="input mono" id="revoke-client" name="clientId" type="text"
                       placeholder="congix_…" required />
              </div>
              <button class="btn btn--danger" type="submit">${icon('trash')} Отозвать все токены</button>
            </form>
          </div>
        </article>
      </section>

      <section id="client-result"></section>
    `,
  });

  bindCommonActions();

  const form = $('#client-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    clearFormError(form);

    const name = form.name.value.trim();
    const redirectUris = form.redirectUris.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const scopes = $$('input[name="scopes"]:checked', form).map((input) => input.value);
    const isPublic = form.isPublic.checked;

    if (!name) return fieldError(form, 'name', 'Укажите название.');
    if (redirectUris.length === 0) return fieldError(form, 'redirectUris', 'Добавьте хотя бы один redirect URI.');
    if (scopes.length === 0) return fieldError(form, 'redirectUris', 'Выберите хотя бы один скоуп.');

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const created = await api('/api/admin/oauth/clients', {
          method: 'POST',
          body: { name, redirectUris, scopes, isPublic },
        });
        $('#client-result').innerHTML = clientResult(created, name);
        form.reset();
        toast('OAuth-клиент создан.');
        bindCommonActions();
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });

  const revokeForm = $('#revoke-form');
  revokeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(revokeForm);
    const clientId = revokeForm.clientId.value.trim();
    if (!clientId) return fieldError(revokeForm, 'clientId', 'Укажите client_id.');

    const button = revokeForm.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        const data = await api(`/api/admin/oauth/clients/${encodeURIComponent(clientId)}/revoke-tokens`, {
          method: 'POST',
        });
        toast(`Отозвано токенов: ${data.revoked ?? 0}.`);
      } catch (error) {
        showFormError(revokeForm, error.message);
      }
    });
  });
}

function clientResult(created, name) {
  return `
    <article class="panel">
      <div class="panel__head">
        <span class="stat__icon stat__icon--green">${icon('check')}</span>
        <div>
          <h3>${esc(name)}</h3>
          <p>Секрет показывается один раз — сохраните его сейчас</p>
        </div>
        <span class="badge ${created.isPublic ? 'badge--blue' : 'badge--green'}">${created.isPublic ? 'Public + PKCE' : 'Confidential'}</span>
      </div>
      <div class="panel__body stack">
        <div>
          <div class="field__label">client_id</div>
          <div class="secret" style="margin-top:8px">
            <code>${esc(created.clientId)}</code>
            <button class="icon-btn" type="button" data-copy="${esc(created.clientId)}" aria-label="Скопировать client_id">${icon('copy')}</button>
          </div>
        </div>
        ${
          created.clientSecret
            ? `
          <div>
            <div class="field__label">client_secret</div>
            <div class="secret" style="margin-top:8px">
              <code>${esc(created.clientSecret)}</code>
              <button class="icon-btn" type="button" data-copy="${esc(created.clientSecret)}" aria-label="Скопировать секрет">${icon('copy')}</button>
            </div>
          </div>`
            : '<div class="callout">' + icon('alert') + '<span>Публичный клиент: секрета нет, при обмене кода обязателен PKCE.</span></div>'
        }
        <div>
          <div class="field__label">Redirect URI</div>
          <div class="chips" style="margin-top:8px">
            ${(created.redirectUris ?? []).map((uri) => `<span class="chip">${esc(uri)}</span>`).join('')}
          </div>
        </div>
        <div>
          <div class="field__label">Скоупы</div>
          <div class="chips" style="margin-top:8px">
            ${(created.scopes ?? []).map((scope) => `<span class="chip">${esc(scope)}</span>`).join('')}
          </div>
        </div>
      </div>
    </article>
  `;
}

/* --------------------------------------------------------------------------
   Email token pages
   -------------------------------------------------------------------------- */

function tokenPage({ title, subtitle, content }) {
  authScreen({ title, subtitle, content });
}

async function emailVerificationPage(token) {
  tokenPage({
    title: t('verifyTitle'),
    subtitle: t('verifyChecking'),
    content: '<div class="result"><span class="boot__mark"></span></div>',
  });

  if (!token) {
    renderTokenFailure(t('verifyTitle'), t('tokenMissing'));
    return;
  }

  try {
    await api('/api/auth/verify-email/confirm', { method: 'POST', auth: false, body: { token } });
    tokenPage({
      title: t('verifyTitle'),
      subtitle: t('verifiedTitle'),
      content: `
        <div class="result">
          <span class="result__icon result__icon--ok">${icon('check')}</span>
          <h2>${t('verifiedTitle')}</h2>
          <p>${t('verifiedText')}</p>
          <a class="btn btn--primary" href="#/overview" style="margin-top:12px">${t('goAccount')}</a>
        </div>
      `,
    });
    if (state.access) hydrateUser();
  } catch (error) {
    renderTokenFailure(t('verifyTitle'), error.message);
  }
}

async function passwordResetPage(token) {
  if (!token) {
    renderTokenFailure(t('resetRequestTitle'), t('tokenMissing'));
    return;
  }

  tokenPage({
    title: t('newPasswordTitle'),
    subtitle: t('newPasswordSub'),
    content: `
      <form class="form" id="password-reset-form" novalidate>
        ${passwordField('new-password', t('newPassword'), { autocomplete: 'new-password', hint: t('passwordHint') })}
        <div class="field">
          <label class="field__label" for="confirm-password">${t('repeatPassword')}</label>
          <input class="input" id="confirm-password" name="confirmPassword" type="password"
                 autocomplete="new-password" placeholder="••••••••••" required />
        </div>
        <button class="btn btn--primary btn--block" type="submit">${t('savePassword')}</button>
      </form>
    `,
  });

  const form = $('#password-reset-form');
  passwordToggle($('#new-password'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    const password = form.password.value;
    const confirm = form.confirmPassword.value;

    if (password.length < 8) return fieldError(form, 'password', t('errPasswordShort'));
    if (password !== confirm) return fieldError(form, 'confirmPassword', t('errMismatch'));

    const button = form.querySelector('button[type="submit"]');
    await withLoading(button, async () => {
      try {
        await api('/api/auth/password/reset/confirm', {
          method: 'POST',
          auth: false,
          body: { token, password },
        });
        clearSession();
        tokenPage({
          title: t('resetDoneTitle'),
          subtitle: t('resetDoneText'),
          content: `
            <div class="result">
              <span class="result__icon result__icon--ok">${icon('check')}</span>
              <h2>${t('resetDoneTitle')}</h2>
              <p>${t('resetDoneText')}</p>
              <a class="btn btn--primary" href="#/login" style="margin-top:12px">${t('signInLink')}</a>
            </div>
          `,
        });
      } catch (error) {
        showFormError(form, error.message);
      }
    });
  });
}

function renderTokenFailure(title, message) {
  tokenPage({
    title,
    subtitle: t('linkFailed'),
    content: `
      <div class="result">
        <span class="result__icon result__icon--bad">${icon('x')}</span>
        <h2>${esc(title)}</h2>
        <p>${esc(message)}</p>
        <a class="btn btn--primary" href="#/login" style="margin-top:12px">${t('backToLogin')}</a>
      </div>
    `,
  });
}

/* --------------------------------------------------------------------------
   Information pages
   -------------------------------------------------------------------------- */

const INFO_TITLES = {
  help: 'helpTitle',
  support: 'supportTitle',
  privacy: 'privacyTitle',
  terms: 'termsTitle',
};

const INFO_INTROS = {
  help: 'helpIntro',
  support: 'supportIntro',
  privacy: 'privacyIntro',
  terms: 'termsIntro',
};

function infoView(kind) {
  const sections = infoSections(kind);
  document.body.dataset.screen = 'auth';
  app.innerHTML = `
    <div class="auth-bg" aria-hidden="true"><img src="/app/bg.jpg" alt="" /></div>
    <main class="auth-page auth-page--doc">
      <article class="doc-card">
        <a class="doc-back" href="#/login">${icon('arrowLeft')} ${t('back')}</a>
        <h1>${t(INFO_TITLES[kind])}</h1>
        <p class="doc-intro">${t(INFO_INTROS[kind])}</p>
        ${sections
          .map((section) => `<section><h2>${esc(section.h)}</h2><p>${esc(section.p)}</p></section>`)
          .join('')}
        ${
          kind === 'support'
            ? `<p class="doc-contact">${t('supportEmail')}: <a href="mailto:support@congix.uz">support@congix.uz</a></p>`
            : ''
        }
      </article>
      ${authFooter()}
    </main>
  `;
  bindLangSwitcher(app, () => infoView(kind));
}

const SOCIAL_ERRORS = {
  provider: 'socialProvider',
  expired: 'socialExpired',
  no_email: 'socialNoEmail',
  email_unverified: 'socialUnverified',
  blocked: 'socialBlocked',
};

async function handleSocialReturn() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const code = params.get('code');
  const error = params.get('error');
  // Drop the code from the address bar before doing anything else.
  window.history.replaceState(null, '', '/app#/login');

  if (code) {
    try {
      const data = await api('/api/auth/oauth/exchange', {
        method: 'POST',
        auth: false,
        body: { code },
      });
      setSession(data);
      await hydrateUser();
      if (await continuePendingAuthorization()) return;
      toast(t('loginSub'));
      window.location.hash = '#/overview';
      return;
    } catch {
      toast(t('socialError'), 'error');
    }
  } else if (error) {
    toast(t(SOCIAL_ERRORS[error] ?? 'socialError'), 'error');
  }

  renderRoute();
}

/* --------------------------------------------------------------------------
   Shared fragments
   -------------------------------------------------------------------------- */

function skeletonPanels() {
  return `
    <div class="panel" style="padding:24px">
      <div class="skeleton" style="height:20px;width:220px"></div>
      <div class="skeleton" style="height:13px;width:320px;margin-top:12px"></div>
    </div>
    <div class="grid-3">
      ${[0, 1, 2]
        .map(
          () => `
        <div class="panel" style="padding:20px">
          <div class="skeleton" style="height:12px;width:40%"></div>
          <div class="skeleton" style="height:24px;width:65%;margin-top:16px"></div>
          <div class="skeleton" style="height:11px;width:80%;margin-top:12px"></div>
        </div>
      `,
        )
        .join('')}
    </div>
  `;
}

function skeletonRows(count) {
  return Array.from({ length: count }, () => '<div class="skeleton skeleton--row"></div>').join('');
}

function emptyPanel(iconName, title, message) {
  return `
    <div class="empty">
      <span class="empty__icon">${icon(iconName)}</span>
      <strong>${esc(title)}</strong>
      <p>${esc(message)}</p>
    </div>
  `;
}

function bindCommonActions() {
  $$('[data-action="logout"]').forEach((button) => {
    button.addEventListener('click', logout);
  });
  $$('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const ok = await copyText(button.dataset.copy);
      toast(ok ? 'Скопировано в буфер обмена.' : 'Не удалось скопировать.', ok ? 'success' : 'error');
    });
  });
}

async function logout() {
  const refreshToken = state.refresh;
  clearSession();
  if (refreshToken) {
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => {});
  }
  toast('Вы вышли из аккаунта.', 'info');
  go('#/login');
}

/* --------------------------------------------------------------------------
   Router & boot
   -------------------------------------------------------------------------- */

const ROUTES = {
  '/login': loginView,
  '/register': registerView,
  '/2fa': twoFactorView,
  '/overview': overviewView,
  '/security': securityView,
  '/sessions': sessionsView,
  '/admin': adminView,
  '/clients': clientsView,
  '/help': () => infoView('help'),
  '/support': () => infoView('support'),
  '/privacy': () => infoView('privacy'),
  '/terms': () => infoView('terms'),
};

const PUBLIC_ROUTES = new Set([
  '/login',
  '/register',
  '/2fa',
  '/help',
  '/support',
  '/privacy',
  '/terms',
]);

function currentRoute() {
  const raw = window.location.hash.replace(/^#/, '');
  return raw && raw.startsWith('/') ? raw : '';
}

function renderRoute() {
  const route = currentRoute() || (state.access ? '/overview' : '/login');

  if (route === '/authorize' || route.startsWith('/authorize?')) {
    void handleAuthorizationRoute();
    return;
  }

  if (!state.access && !PUBLIC_ROUTES.has(route)) {
    go('#/login');
    return;
  }
  if (state.access && (route === '/login' || route === '/register')) {
    go('#/overview');
    return;
  }
  if (route === '/2fa' && !state.pendingTicket) {
    go('#/login');
    return;
  }

  const view = ROUTES[route];
  if (!view) {
    go(state.access ? '#/overview' : '#/login');
    return;
  }
  view();
  window.scrollTo({ top: 0 });
}

async function boot() {
  const path = window.location.pathname.replace(/\/+$/, '');
  window.addEventListener('hashchange', renderRoute);

  // Social providers redirect back with "#/social?code=…"; exchange it before
  // the router sees an unknown route.
  if (window.location.hash.startsWith('#/social')) {
    await handleSocialReturn();
    return;
  }

  if (path === '/verify-email') {
    await emailVerificationPage(new URLSearchParams(window.location.search).get('token'));
    return;
  }
  if (path === '/reset-password') {
    await passwordResetPage(new URLSearchParams(window.location.search).get('token'));
    return;
  }

  if (state.refresh) {
    try {
      await refreshAccess();
      await hydrateUser();
    } catch {
      /* signed out */
    }
  }

  if (state.access && await continuePendingAuthorization()) return;
  renderRoute();
}

boot();
