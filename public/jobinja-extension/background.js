// The part that talks to the portal and fetches résumé files. It uses the session HR already has in this browser:
// the extension keeps no password, no token and no applicant.
importScripts('portal.js');

const PORTAL = self.ROYA_PORTAL;

class Refused extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function portal(path, init = {}) {
  let res;
  try {
    res = await fetch(`${PORTAL}/api/recruitment/jobinja${path}`, { ...init, credentials: 'include', cache: 'no-store' });
  } catch {
    throw new Refused('پرتال در دسترس نیست. اگر بیرون شرکت هستید، اول به شبکهٔ شرکت وصل شوید.', 'offline');
  }
  const body = await res.json().catch(() => null);
  if (res.ok && body) return body;
  if (res.status === 401) throw new Refused('در همین مرورگر وارد پرتال شوید و بعد «دوباره» را بزنید.', 'login');
  if (res.status === 404 && path.startsWith('/state')) throw new Refused('«آوردن رزومه از جابینجا» در پرتال برای شما روشن نیست.', 'off');
  throw new Refused(body?.error || `پرتال پاسخ درستی نداد (${res.status}).`, 'portal');
}

/** The type by the first bytes: a page of Jobinja («وارد شوید») must never be saved as somebody's résumé. */
function extensionOf(bytes, url) {
  const starts = (...head) => head.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46)) return '.pdf';
  if (starts(0x50, 0x4b, 0x03, 0x04)) return '.docx';
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return '.doc';
  if (starts(0xff, 0xd8, 0xff)) return '.jpg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return '.png';
  throw new Refused(`فایل رزومه از ${new URL(url).host} خوانده نشد.`, 'file');
}

async function resumeFile(url, name) {
  const { protocol, host } = new URL(url);
  if (protocol !== 'https:') throw new Refused('آدرس فایل رزومه درست نیست.', 'file');
  const origin = `https://${host}/*`;
  if (!(await chrome.permissions.contains({ origins: [origin] }))) {
    await chrome.storage.local.set({ askFor: host });
    throw new Refused(`جابینجا فایل رزومه‌ها را روی ${host} نگه می‌دارد. روی نشان افزونه کنار نوار آدرس بزنید، اجازه بدهید و دوباره بفرستید.`, 'permission');
  }
  let res;
  try {
    res = await fetch(url, { credentials: 'include' });
  } catch {
    throw new Refused(`فایل رزومه از ${host} دانلود نشد.`, 'file');
  }
  if (!res.ok) throw new Refused(`فایل رزومه از ${host} دانلود نشد (${res.status}).`, 'file');
  const buffer = await res.arrayBuffer();
  const ext = extensionOf(new Uint8Array(buffer.slice(0, 8)), url);
  const safe = (name || 'رزومه').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 100);
  return new File([buffer], `${safe}${ext}`);
}

async function send({ requestId, post, applicantId, applicant }) {
  const form = new FormData();
  form.append('requestId', requestId);
  form.append('post', post);
  form.append('applicantId', applicantId);
  form.append('fullName', applicant.name);
  form.append('mobile', applicant.mobile);
  form.append('email', applicant.email);
  if (applicant.resumeUrl) form.append('files', await resumeFile(applicant.resumeUrl, applicant.name));
  else form.append('profile', applicant.profile);
  return portal('/applicants', { method: 'POST', body: form });
}

const HANDLERS = {
  state: async ({ post }) => ({ ...(await portal(`/state?post=${encodeURIComponent(post)}`)), installed: chrome.runtime.getManifest().version }),
  send,
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handler = HANDLERS[message?.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  handler(message).then(
    (data) => reply({ data, portal: PORTAL }),
    (err) => reply({ error: err instanceof Refused ? err.message : 'خطای پیش‌بینی‌نشده در افزونه.', code: err.code || 'error', portal: PORTAL }),
  );
  return true;
});
