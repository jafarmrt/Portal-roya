import { mkdirSync, writeFileSync } from 'node:fs';
import moment from 'moment-jalaali';
import type { EventView } from '../src/components/event/types';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/*
 * The rehearsal of the Yalda night of 1405, played on the real calendar: from the draft the portal's
 * administrator makes on 22 Azar to the memories page on 1 Dey, with the three organizers, the jury of
 * three and twenty colleagues on their phones, and the big screen in the hall. Every step of the program
 * (13 segments, 15:00 to 17:10 on 30 Azar) is played as written, with a picture at each step for the
 * organizers' training guide, and checks that stop at anything that would go wrong on the night.
 *
 * The portal and its database run under libfaketime (e2e/rehearsal.config.ts) and the test moves their
 * clock; the browsers get the same time. Run it alone, against a database whose server runs under the same
 * libfaketime clock file:
 *
 *   REHEARSAL=1 E2E_PORT=4174 E2E_DATABASE_URL=postgresql://portal:portal@127.0.0.1:5433/portal_rehearsal \
 *     REHEARSAL_CLOCK_FILE=/tmp/rehearsal-clock.rc npx playwright test -c e2e/rehearsal.config.ts
 */
test.skip(!process.env.REHEARSAL, 'Only for the rehearsal: REHEARSAL=1');
test.use({ actionTimeout: 15_000 });

const DIR = process.env.REHEARSAL_DIR ?? 'e2e/.rehearsal';
const CLOCK = process.env.REHEARSAL_CLOCK_FILE ?? '/tmp/rehearsal-clock.rc';
const UNTIL = process.env.REHEARSAL_UNTIL ?? '';
const BASE = `http://127.0.0.1:${process.env.E2E_PORT ?? 4174}`;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 };
const TV = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 };
const COMMON = { baseURL: BASE, locale: 'fa-IR', timezoneId: 'Asia/Tehran', serviceWorkers: 'block' as const };

const latin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
/** «1405/09/29 12:00» in Tehran. */
const tehran = (when: string) => moment(when, 'jYYYY/jMM/jDD HH:mm').toDate();

interface Person {
  id: string;
  username: string;
  name: string;
  api: APIRequestContext;
  state: string;
}

/** What went wrong in the rehearsal: written out at the end (the run goes on to find the rest). */
const findings: string[] = [];
const note = (text: string) => {
  findings.push(text);
  console.log(`FINDING: ${text}`);
};

async function ok<T = unknown>(res: Awaited<ReturnType<APIRequestContext['post']>>): Promise<T> {
  if (!res.ok()) throw new Error(`${res.url()} → ${res.status()} ${await res.text()}`);
  return (res.status() === 204 ? null : res.json()) as Promise<T>;
}

/** A request that should work; when it does not, the rehearsal notes it and goes on. */
async function tryOk<T = unknown>(what: string, res: Awaited<ReturnType<APIRequestContext['post']>>): Promise<T | null> {
  if (res.ok()) return (res.status() === 204 ? null : res.json()) as Promise<T>;
  note(`${what}: ${res.status()} ${await res.text()}`);
  return null;
}

let shotCount = 0;
const shots: { file: string; caption: string }[] = [];
/** A picture for the guide. */
async function shot(target: Page | Locator, name: string, caption = '', fullPage = false) {
  const page = 'page' in target && typeof target.page === 'function' ? target.page() : (target as Page);
  await page.addStyleTag({ content: '.portal-toaster{display:none!important}' }).catch(() => null);
  await page.waitForTimeout(500);
  const file = `${String(++shotCount).padStart(3, '0')}-${name}.png`;
  if (fullPage && !('page' in target && typeof target.page === 'function')) await (target as Page).screenshot({ path: `${DIR}/${file}`, fullPage: true, animations: 'disabled' });
  else await target.screenshot({ path: `${DIR}/${file}`, animations: 'disabled' });
  shots.push({ file, caption });
}

/** A square picture drawn in the browser: an emoji on a soft background (photos of people and teams). */
async function picture(page: Page, emoji: string, bg: string, w = 400, h = 400) {
  const data = await page.evaluate(([e, b, width, height]) => {
    const c = document.createElement('canvas');
    c.width = Number(width);
    c.height = Number(height);
    const g = c.getContext('2d')!;
    g.fillStyle = String(b);
    g.fillRect(0, 0, c.width, c.height);
    // Shrink the emoji (a team photo holds three) until it fits the width with a margin.
    let size = Math.round(c.height * 0.55);
    g.font = `${size}px "Noto Color Emoji"`;
    while (size > 20 && g.measureText(String(e)).width > c.width * 0.86) {
      size -= 4;
      g.font = `${size}px "Noto Color Emoji"`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(e), c.width / 2, c.height / 2 + size * 0.05);
    return c.toDataURL('image/png');
  }, [emoji, bg, w, h] as const);
  return Buffer.from(data.split(',')[1], 'base64');
}

async function upload(api: APIRequestContext, buffer: Buffer, name: string) {
  const res = await ok<{ url: string }>(await api.post('/api/uploads', { multipart: { file: { name, mimeType: 'image/png', buffer } } }));
  return res.url;
}

test('rehearsal: the Yalda night of 1405, from the draft to the memories', async ({ browser, playwright }) => {
  test.setTimeout(90 * 60_000);
  mkdirSync(DIR, { recursive: true });
  const contexts: BrowserContext[] = [];
  let now = new Date();
  const stop = (stage: string) => UNTIL !== '' && UNTIL === stage;

  /** Moves the portal's clock (and every open browser's) to a moment in Tehran. */
  const at = async (when: string) => {
    now = tehran(when);
    const offset = Math.round((now.getTime() - Date.now()) / 1000);
    writeFileSync(CLOCK, `${offset >= 0 ? '+' : ''}${offset}`);
    for (const ctx of contexts) await ctx.clock.setSystemTime(now).catch(() => null);
    // libfaketime reads the file on each call; give the portal a moment.
    await new Promise((r) => setTimeout(r, 400));
    console.log(`── ${when} ──`);
  };
  /** Waits for the portal's minute job (the draw after signup, the shortlist at 08:00…). */
  const job = async (what: string, done: () => Promise<boolean>) => {
    for (let i = 0; i < 80; i++) {
      if (await done()) return true;
      await new Promise((r) => setTimeout(r, 1000));
    }
    note(`The portal's scheduled job did not do «${what}» within 80 seconds.`);
    return false;
  };

  const admin = await playwright.request.newContext({ baseURL: BASE, storageState: 'e2e/.auth/admin.json' });
  await ok(await admin.put('/api/settings', { data: { departments: ['فناوری اطلاعات', 'فروش', 'تولید', 'منابع انسانی', 'مالی', 'بازرگانی'] } }));

  // ── The people ──
  const P: Record<string, Person> = {};
  const toursSeen = { main: { state: 'done', step: 12 }, received: 'done', owner: 'done', missions: { hidden: true } };
  const add = async (username: string, firstName: string, lastName: string, department: string, position: string) => {
    const created = await ok<{ employee: { id: string }; temporaryPassword: string }>(
      await admin.post('/api/employees', { data: { username, firstName, lastName, position, department, role: 'employee' } }),
    );
    const api = await playwright.request.newContext({ baseURL: BASE });
    await ok(await api.post('/api/auth/login', { data: { username, password: created.temporaryPassword } }));
    await ok(await api.post('/api/auth/change-password', { data: { currentPassword: created.temporaryPassword, newPassword: `${username}-Pass-123` } }));
    await ok(await api.put('/api/recognitions/tutorial', { data: toursSeen }));
    const state = `e2e/.auth/rehearsal-${username}.json`;
    await api.storageState({ path: state });
    P[username] = { id: created.employee.id, username, name: `${firstName} ${lastName}`, api, state };
  };
  await at('1405/09/22 09:00');
  // The three organizers: the host, the remote, music and catering.
  await add('negar', 'نگار', 'رضایی', 'منابع انسانی', 'کارشناس منابع انسانی');
  await add('reza', 'رضا', 'محمدی', 'فناوری اطلاعات', 'کارشناس شبکه');
  await add('parisa', 'پریسا', 'یزدانی', 'منابع انسانی', 'کارشناس آموزش');
  // The jury: Ali is its head.
  await add('ali', 'علی', 'کریمی', 'مالی', 'مدیر مالی');
  await add('maryam', 'مریم', 'حسینی', 'تولید', 'سرپرست تولید');
  await add('hamid', 'حمید', 'شریفی', 'بازرگانی', 'مدیر بازرگانی');
  // Colleagues.
  for (const [u, f, l, d, p] of [
    ['zahra', 'زهرا', 'کاظمی', 'مالی', 'حسابدار'],
    ['leila', 'لیلا', 'صادقی', 'فروش', 'کارشناس بازاریابی'],
    ['mina', 'مینا', 'اکبری', 'فروش', 'کارشناس فروش'],
    ['hossein', 'حسین', 'موسوی', 'تولید', 'تکنسین'],
    ['mehdi', 'مهدی', 'جعفری', 'فناوری اطلاعات', 'برنامه‌نویس'],
    ['amir', 'امیر', 'نوری', 'فروش', 'کارشناس فروش'],
    ['nima', 'نیما', 'رستمی', 'تولید', 'اپراتور'],
    ['kaveh', 'کاوه', 'مرادی', 'بازرگانی', 'کارشناس خرید'],
    ['elham', 'الهام', 'قاسمی', 'منابع انسانی', 'کارشناس حقوق و دستمزد'],
    ['babak', 'بابک', 'نظری', 'تولید', 'سرپرست شیفت'],
    ['shirin', 'شیرین', 'احمدی‌نژاد', 'مالی', 'کارشناس بودجه'],
    ['farhad', 'فرهاد', 'کریم‌زاده', 'فناوری اطلاعات', 'پشتیبان'],
    ['omid', 'امید', 'طاهری', 'بازرگانی', 'کارشناس فروش خارجی'],
    ['sina', 'سینا', 'بهرامی', 'تولید', 'کنترل کیفیت'],
    ['arash', 'آرش', 'فتحی', 'فروش', 'مدیر فروش'],
    ['tara', 'تارا', 'رحیمی', 'مالی', 'خزانه‌دار'],
  ] as const) await add(u, f, l, d, p);
  const saraApi = await playwright.request.newContext({ baseURL: BASE, storageState: 'e2e/.auth/employee.json' });
  const saraMe = await ok<{ user: { id: string } }>(await saraApi.get('/api/auth/me'));
  P.sara = { id: saraMe.user.id, username: 'sara', name: 'سارا احمدی', api: saraApi, state: 'e2e/.auth/employee.json' };
  const colleagues = Object.keys(P).filter((u) => !['negar', 'reza', 'parisa', 'ali', 'maryam', 'hamid'].includes(u));

  const open = async (b: Browser, state: string, kind: typeof PHONE | typeof DESK | typeof TV, anonymous = false) => {
    const ctx: BrowserContext = await b.newContext({ ...COMMON, ...kind, storageState: anonymous ? { cookies: [], origins: [] } : state });
    await ctx.clock.install({ time: now });
    contexts.push(ctx);
    const page = await ctx.newPage();
    page.on('dialog', (d) => void d.accept());
    page.on('pageerror', (e) => note(`Browser error (${state}): ${e.message}`));
    return page;
  };
  const current = async (api: APIRequestContext = admin) => ok<EventView>(await api.get('/api/special_events/current'));
  const tab = async (page: Page, name: string) => {
    await page.getByRole('tab', { name }).click();
    await page.waitForTimeout(400);
  };

  // ══════════ 1. Sunday 22 Azar: the portal's administrator makes the draft ══════════
  await at('1405/09/22 09:30');
  const boss = await open(browser, 'e2e/.auth/admin.json', DESK);
  await boss.goto('/#event');
  await expect(boss.getByRole('heading', { name: 'رویداد ویژهٔ تازه' })).toBeVisible();
  const createForm = boss.locator('section', { has: boss.getByRole('heading', { name: 'رویداد ویژهٔ تازه' }) });
  await expect(createForm.getByLabel('عنوان رویداد')).toHaveValue('شب یلدا ۱۴۰۵');
  await expect(createForm.getByLabel('روز برنامه')).toHaveValue(/۱۴۰۵\/۰۹\/۳۰|1405\/09\/30/);
  await createForm.getByLabel('محل برنامه').fill('سالن اجتماعات، طبقهٔ پنجم');
  await createForm.getByLabel('آخرین روز ثبت‌نام').fill('1405/09/29');
  await createForm.getByLabel('صفحه تا این روز در منو بماند').fill('1405/10/02');
  await createForm.getByLabel(/چند خط دربارهٔ برنامه/).fill(
    'دوشنبه ۳۰ آذر، ساعت ۱۵، بلندترین شب سال را کنار هم جشن می‌گیریم: پانتومیم گروهی، فینال فیفا، «چوب و انار»، آهنگ‌هایی که خودتان انتخاب می‌کنید، فال حافظ و کلی خنده. تا پایان یکشنبه ۲۹ آذر در مسابقه‌ها ثبت‌نام کنید!',
  );
  await boss.keyboard.press('Escape');
  await shot(createForm, 'admin-create-form', 'مدیر پرتال: فرم ساختن رویداد با تاریخ ۳۰ آذر، ساعت ۱۵، پایان ثبت‌نام ۲۹ آذر و نمایش تا ۲ دی');
  await createForm.getByRole('button', { name: 'ساختن پیش‌نویس' }).click();
  await expect(boss.getByText('پیش‌نویس؛ همکاران هنوز نمی‌بینند')).toBeVisible();

  let view = await current();
  const ev = view.event.id;
  expect.soft(view.event.signupEnd, 'signup ends on 29 Azar').toBe('1405/09/29');
  expect.soft(view.event.programTime).toBe('15:00');
  const adminId = view.event.organizerIds[0];

  // Organizers and the jury, from the settings tab.
  await tab(boss, 'تنظیمات');
  const orgSection = boss.locator('section', { has: boss.getByRole('heading', { name: 'برگزارکنندگان' }) }).last();
  for (const u of ['negar', 'reza', 'parisa']) {
    await orgSection.getByLabel('برگزارکنندگان').fill(P[u].name.split(' ')[0]);
    await orgSection.getByRole('button', { name: new RegExp(P[u].name) }).first().click();
  }
  await shot(orgSection, 'admin-organizers', 'مدیر پرتال: سه برگزارکننده (مجری، مسئول ریموت، مسئول موسیقی و پذیرایی)');
  await orgSection.getByRole('button', { name: 'ذخیره' }).click();
  await expect(boss.getByText('برگزارکنندگان ذخیره شدند.').first()).toBeAttached();
  view = await current();
  expect.soft(view.event.organizerIds.length, 'admin + three organizers').toBe(4);

  const jury = boss.locator('section', { has: boss.getByRole('heading', { name: /هیئت داوران/ }) }).last();
  for (const u of ['ali', 'maryam', 'hamid']) {
    await jury.getByLabel('داوران').fill(P[u].name.split(' ')[0]);
    await jury.getByRole('button', { name: new RegExp(P[u].name) }).first().click();
  }
  await jury.getByRole('radio').first().check();
  await jury.getByRole('button', { name: 'ذخیرهٔ داوران' }).click();
  await expect(boss.getByText('هیئت داوران ذخیره شد.').first()).toBeAttached();
  const juryPhotos: Record<string, string> = {};
  for (const [u, emoji, bg] of [['ali', '🧔', '#fde68a'], ['maryam', '👩', '#fbcfe8'], ['hamid', '👨‍💼', '#bfdbfe']] as const) {
    juryPhotos[P[u].id] = await upload(admin, await picture(boss, emoji, bg), `${u}.png`);
  }
  await ok(await admin.patch(`/api/special_events/${ev}`, { data: { juryPhotos } }));
  await boss.reload();
  await tab(boss, 'تنظیمات');
  await shot(jury, 'admin-jury', 'مدیر پرتال: هیئت داوران سه‌نفره با رئیس و عکس هر داور');
  view = await current();
  expect.soft(view.event.juryHeadId, 'Ali heads the jury').toBe(P.ali.id);
  // The administrator stays an organizer unless taken out; the program has three.
  await ok(await admin.patch(`/api/special_events/${ev}`, { data: { organizerIds: [P.negar.id, P.reza.id, P.parisa.id] } }));

  // ══════════ 2. The organizers set up the three competitions, the night and the categories ══════════
  const negar = await open(browser, P.negar.state, DESK);
  await negar.goto('/#event');
  await expect(negar.getByRole('heading', { name: 'الان چه کنم؟' })).toBeVisible();
  await shot(negar, 'org-first-look', 'برگزارکننده: اولین نگاه به صفحهٔ پیش‌نویس');

  // The pantomime through the form, as the guide shows it.
  await negar.getByRole('button', { name: 'مسابقهٔ تازه' }).click();
  const form = negar.getByRole('dialog', { name: 'مسابقهٔ تازه' });
  await form.getByLabel('نام مسابقه').fill('پانتومیم یلدایی');
  await form.getByRole('button', { name: '🎭' }).click().catch(() => note('No 🎭 icon in the competition form.'));
  await form.getByRole('button', { name: 'حذفی', exact: true }).click();
  await form.getByRole('button', { name: 'تیمی', exact: true }).click();
  await form.getByLabel(/ظرفیت/).fill('4');
  await form.getByLabel('حداقل نفر').fill('3');
  await form.getByLabel('حداکثر نفر').fill('3');
  await form.getByRole('button', { name: 'امتیاز', exact: true }).click();
  await form.getByRole('button', { name: 'دور اضافه', exact: true }).click();
  await form.getByRole('button', { name: 'همه روی صحنه', exact: true }).click();
  await form.getByLabel('قوانین و توضیح').fill(
    'هر گروه ۳ نفر. در هر بازی هر نفر یک بار یک دقیقه و نیم کلمه‌ها را بی‌صدا نشان می‌دهد و دو هم‌گروهی‌اش حدس می‌زنند. دو گروه یکی در میان اجرا می‌کنند و هر کلمهٔ درست یک امتیاز دارد. اگر مساوی شد، هر گروه یک اجرای اضافه دارد.',
  );
  const words = [
    'کرسی', 'انار', 'هندوانه', 'فال حافظ', 'آجیل شب چله', 'مادربزرگ قصه‌گو', 'برف', 'لبو', 'شب‌نشینی', 'شاهنامه‌خوانی',
    'خرمالو', 'چای و نبات', 'زمستان', 'آتش بخاری', 'ماه', 'ستاره‌شماری', 'بلندترین شب', 'تخمه شکستن', 'دیوان حافظ', 'پسته',
    'گردو', 'کشمش', 'سماور', 'لحاف', 'شمع', 'پدربزرگ', 'نیت کردن', 'یلدا مبارک', 'سرما', 'آدم‌برفی',
    'سورتمه', 'دستکش', 'شال‌گردن', 'جاده‌ی برفی', 'نمکدان', 'قندان', 'فانوس', 'خواب زمستانی', 'سفرهٔ یلدا', 'شیرینی',
  ];
  await form.getByLabel(/کلمه‌های کارت/).fill(words.join('\n'));
  await shot(form, 'org-competition-form-pantomime', 'برگزارکننده: فرم مسابقهٔ پانتومیم (تیمی ۳ نفره، ظرفیت ۴، حذفی، امتیاز، دور اضافه، همه روی صحنه، با کلمه‌ها)');
  await form.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(form).toBeHidden();

  await ok(await P.negar.api.post(`/api/special_events/${ev}/competitions`, {
    data: {
      title: 'فیفا', icon: '⚽', kind: 'individual', capacity: 8, scoring: 'goals', tieRule: 'penalties', thirdPlace: false,
      stagePolicy: 'final', format: 'knockout', dayPlace: 'اتاق استراحت، طبقهٔ سوم', dayStart: '10:00', slotMinutes: 20,
      rules: 'فردی و حذفی بین ۸ نفر. یک‌چهارم نهایی عصر ۲۹ آذر و نیمه‌نهایی ۳۰ آذر پیش از برنامه. هر بازی دو نیمهٔ ۴ دقیقه‌ای؛ اگر مساوی شد، پنالتی. فینال روی صحنه و روی صفحهٔ بزرگ سالن.',
    },
  }));
  await ok(await P.negar.api.post(`/api/special_events/${ev}/competitions`, {
    data: {
      title: 'چوب و انار', icon: '🥢', kind: 'individual', capacity: 4, scoring: 'points', format: 'ranking', rankBy: 'high', stagePolicy: 'all',
      tieRule: 'organizer',
      rules: '۴ نفر هم‌زمان ۲ دقیقه با چوب غذاخوری دانهٔ انار را از کاسه برمی‌دارند و در لیوان می‌اندازند. دانه‌ای که با دست جابه‌جا شود شمرده نمی‌شود. بیشترین دانه برنده است؛ اگر دو نفر اول برابر شدند ۳۰ ثانیهٔ دیگر بازی می‌کنند و هیئت داوران قهرمان را انتخاب می‌کند.',
    },
  }));
  view = await current(P.negar.api);
  const pantoId = view.competitions.find((c) => c.title === 'پانتومیم یلدایی')?.id ?? '';
  const fifaId = view.competitions.find((c) => c.title === 'فیفا')!.id;
  const chopId = view.competitions.find((c) => c.title === 'چوب و انار')!.id;
  const pantoC = view.competitions.find((c) => c.id === pantoId);
  expect(pantoC, 'the pantomime was made from the form').toBeTruthy();
  expect.soft(pantoC?.kind).toBe('team');
  expect.soft([pantoC?.teamMin, pantoC?.teamMax, pantoC?.capacity]).toEqual([3, 3, 4]);
  expect.soft([pantoC?.format, pantoC?.scoring, pantoC?.tieRule, pantoC?.stagePolicy]).toEqual(['knockout', 'points', 'extra', 'all']);
  expect.soft(pantoC?.words.length).toBe(words.length);

  // «انتخاب‌های یلدا»: four categories.
  for (const a of [
    { title: 'همکار همیشه پایه', icon: '🙌', description: 'کسی که در هر برنامه‌ای اول از همه می‌گوید «من هستم».' },
    { title: 'خوش‌خنده‌ترین', icon: '😄', description: 'همکاری که خنده‌اش اتاق را روشن می‌کند.' },
    { title: 'کمک‌رسان سال', icon: '🤝', description: 'همیشه وقت دارد دست بقیه را بگیرد.' },
    { title: 'سحرخیزترین', icon: '🌅', description: 'اولین نفری که صبح‌ها می‌رسد.' },
  ]) await ok(await P.negar.api.post(`/api/special_events/${ev}/awards`, { data: a }));

  // «برنامهٔ امشب»: the 13 rows of the program, typed in the schedule card.
  const program = [
    ['15:00', 'ورود و خوش‌آمد، معرفی داوران و گروه‌ها'],
    ['15:08', 'فال حافظ سالن'],
    ['15:12', 'پانتومیم: دو نیمه‌نهایی'],
    ['15:36', 'مسابقهٔ همه‌با‌هم'],
    ['15:44', 'آهنگ‌های شما'],
    ['15:56', 'پذیرایی'],
    ['16:06', 'فیلم طنز'],
    ['16:12', 'چوب و انار'],
    ['16:20', 'فینال فیفا'],
    ['16:35', 'فینال پانتومیم'],
    ['16:47', 'این بچه کیه؟'],
    ['16:54', 'پاکت‌های انتخاب‌های یلدا'],
    ['17:03', 'گردونهٔ شانس و عکس دسته‌جمعی'],
  ];
  const schedule = negar.locator('#event-schedule');
  await schedule.scrollIntoViewIfNeeded();
  await schedule.getByRole('button', { name: /نوشتن برنامه|ویرایش برنامه/ }).click();
  for (let i = 0; i < program.length; i++) {
    const timeBox = schedule.locator('input[inputmode=numeric]').nth(i);
    if (!(await timeBox.count())) await schedule.getByRole('button', { name: /بخش تازه|افزودن|ردیف/ }).first().click();
    await schedule.locator('input[inputmode=numeric]').nth(i).fill(program[i][0]);
    await schedule.locator('input:not([inputmode])').nth(i).fill(program[i][1]);
  }
  await shot(schedule, 'org-schedule-editor', 'برگزارکننده: ۱۳ ردیف «برنامهٔ امشب» با ساعت هر بخش');
  await schedule.getByRole('button', { name: /^ذخیره/ }).click();
  await expect(negar.getByText('برنامه ذخیره شد.').first()).toBeAttached();
  view = await current(P.negar.api);
  expect.soft(view.event.schedule.length, '13 rows in «برنامهٔ امشب»').toBe(13);
  if (view.event.schedule.length !== 13) {
    await ok(await P.negar.api.put(`/api/special_events/${ev}/schedule`, { data: { items: program.map(([time, title]) => ({ time, title })) } }));
  }

  // The six questions of «مسابقهٔ همه‌با‌هم», 20 seconds each.
  const questions = [
    { text: 'شب یلدا بین کدام دو ماه است؟', options: ['آذر و دی', 'آبان و آذر', 'دی و بهمن', 'مهر و آبان'], correct: 0, seconds: 20 },
    { text: 'کدام میوه نماد شب یلداست؟', options: ['سیب', 'انار', 'پرتقال', 'موز'], correct: 1, seconds: 20 },
    { text: '«یلدا» از چه زبانی آمده است؟', options: ['عربی', 'سریانی', 'ترکی', 'یونانی'], correct: 1, seconds: 20 },
    { text: 'شب یلدا چند ساعت از شب‌های معمولی پاییز بلندتر است؟', options: ['حدود ۱ دقیقه', 'حدود ۵ ساعت', 'حدود ۱۲ ساعت', 'برابر است'], correct: 0, seconds: 20 },
    { text: 'دیوان حافظ نزدیک چند غزل دارد؟', options: ['۱۰۰', '۲۵۰', '۵۰۰', '۱۰۰۰'], correct: 2, seconds: 20 },
    { text: 'در کدام شهر آرامگاه حافظ است؟', options: ['اصفهان', 'تبریز', 'شیراز', 'یزد'], correct: 2, seconds: 20 },
  ];
  await ok(await P.negar.api.put(`/api/special_events/${ev}/quiz_questions`, { data: { questions } }));
  await negar.reload();
  await tab(negar, 'میز برگزارکننده');
  const quizEditor = negar.locator('section', { has: negar.getByRole('heading', { name: /مسابقهٔ همه/ }) }).last();
  await quizEditor.scrollIntoViewIfNeeded();
  await quizEditor.getByRole('button', { name: /ویرایش سؤال‌ها/ }).click().catch(() => null);
  await shot(quizEditor, 'org-quiz-editor', 'برگزارکننده: ۶ سؤال «مسابقهٔ همه‌با‌هم»، هر کدام ۲۰ ثانیه');
  await negar.reload();
  await tab(negar, 'میز برگزارکننده');
  await shot(negar, 'org-desk-draft', 'برگزارکننده: «میز برگزارکننده» در پیش‌نویس', true);

  // ══════════ 3. The technical rehearsal in the draft (the only time quiz, wheel and screen can be tried before the night) ══════════
  await tab(boss, 'تنظیمات');
  await boss.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('live');
  await expect(boss.getByLabel('امتحان صفحه در مرحلهٔ')).toHaveValue('live');
  const tv0 = await open(browser, '', TV, true);
  await tv0.goto('/#screen');
  const code0 = tv0.getByText(/^[۰-۹]{4}$/);
  await expect(code0).toBeVisible();
  await shot(tv0, 'tv-code', 'صفحهٔ بزرگ: نشانی پرتال با #screen یک کد ۴ رقمی نشان می‌دهد');
  const remote0 = await open(browser, P.reza.state, PHONE);
  await remote0.goto('/#event');
  await tab(remote0, 'ریموت صفحهٔ بزرگ');
  await remote0.getByLabel('کد صفحهٔ بزرگ').fill(latin(await code0.innerText()));
  await shot(remote0.locator('form', { has: remote0.getByLabel('کد صفحهٔ بزرگ') }), 'remote-pair', 'مسئول ریموت: وارد کردن کد ۴ رقمی صفحهٔ بزرگ');
  await remote0.getByRole('button', { name: 'وصل کن' }).click();
  await expect(tv0.getByRole('heading', { name: /شب یلدا/ })).toBeVisible();
  await shot(tv0, 'tv-welcome-draft', 'صفحهٔ بزرگ بعد از وصل شدن: صحنهٔ «خوش‌آمد»');
  // The quiz and the wheel in the rehearsal, then «از اول».
  view = await current(P.reza.api);
  await tryOk('quiz in the draft rehearsal', await P.reza.api.post(`/api/special_events/${ev}/quiz/next`));
  await tryOk('quiz answer by a juror in the rehearsal', await P.ali.api.put(`/api/event_quiz/${(await current(P.ali.api)).quiz.current?.id ?? 'x'}/answer`, { data: { choice: 0 } }));
  await tryOk('quiz reveal in the rehearsal', await P.reza.api.post(`/api/special_events/${ev}/quiz/reveal`));
  await tv0.waitForTimeout(1200);
  await shot(tv0, 'tv-quiz-rehearsal', 'تمرین در پیش‌نویس: سؤال مسابقه روی صفحهٔ بزرگ');
  await tryOk('quiz reset after the rehearsal', await P.reza.api.post(`/api/special_events/${ev}/quiz/reset`));
  view = await current(P.reza.api);
  expect.soft(view.quiz.asked, 'no question asked after «از اول»').toBe(0);
  await tryOk('screen back to welcome', await P.reza.api.put(`/api/special_events/${ev}/screen`, { data: { scene: 'welcome' } }));
  await tab(boss, 'تنظیمات');
  await boss.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('');
  await tv0.context().close();
  await remote0.context().close();

  // Switched on for everyone.
  await shot(boss.getByRole('button', { name: 'فعال کن' }).locator('xpath=ancestor::section[1]'), 'admin-activate', 'مدیر پرتال: «فعال کن» صفحه را برای همه باز می‌کند');
  await boss.getByRole('button', { name: 'فعال کن' }).click();
  await expect(boss.getByText('فعال: همه می‌بینند')).toBeVisible();
  view = await current();
  expect.soft(view.event.status).toBe('active');
  expect.soft(view.event.phase).toBe('signup');
  if (stop('activate')) return;

  // Twenty colleagues fill twenty-four places here, so some play two competitions: the organizer raises
  // «مسابقهٔ هر نفر» (an event starts with one competition for each colleague).
  await ok(await P.negar.api.put(`/api/special_events/${ev}/limits`, { data: { competitionsPerPerson: 2 } }));


  // ══════════ 4. 23 to 29 Azar: signup on the phones ══════════
  await at('1405/09/23 10:15');
  const sara = await open(browser, P.sara.state, PHONE);
  await sara.goto('/');
  await sara.waitForTimeout(1500);
  await shot(sara, 'phone-dashboard', 'گوشی همکار: صفحهٔ اول پرتال با نوار رویداد یلدا');
  await sara.goto('/#event');
  await expect(sara.getByRole('heading', { name: 'فیفا' })).toBeVisible();
  await shot(sara, 'phone-event-top', 'گوشی همکار: بالای صفحهٔ رویداد و «الان چه کنم؟»');
  // Sara is one of the four «چوب و انار» players.
  const chopCard = sara.locator('article', { has: sara.getByRole('heading', { name: 'چوب و انار' }) });
  await chopCard.scrollIntoViewIfNeeded();
  await shot(chopCard, 'phone-chop-card', 'گوشی همکار: کارت «چوب و انار» پیش از ثبت‌نام');
  await chopCard.getByRole('button', { name: 'ثبت‌نام می‌کنم' }).click();
  await expect(chopCard.getByText('شما ثبت‌نام کرده‌اید')).toBeVisible();
  await shot(chopCard, 'phone-chop-signed', 'گوشی همکار: ثبت‌نام شد');
  for (const u of ['leila', 'elham', 'mina']) await ok(await P[u].api.post(`/api/event_competitions/${chopId}/entries`, { data: {} }));
  // The fifth is on the waiting list.
  const fifthChop = await ok<{ status?: string }>(await P.shirin.api.post(`/api/event_competitions/${chopId}/entries`, { data: {} }));
  view = await current(P.shirin.api);
  const shirinEntry = view.competitions.find((c) => c.id === chopId)!.entries.find((e) => e.members.includes(P.shirin.id));
  expect.soft(shirinEntry?.status, 'the 5th «چوب و انار» player waits').toBe('waitlist');
  void fifthChop;

  // A team captain builds the team on her phone.
  const zahra = await open(browser, P.zahra.state, PHONE);
  await zahra.goto('/#event');
  const pantoCard = zahra.locator('article', { has: zahra.getByRole('heading', { name: 'پانتومیم یلدایی' }) });
  await pantoCard.scrollIntoViewIfNeeded();
  await shot(pantoCard, 'phone-panto-card', 'سرپرست گروه: کارت پانتومیم با دکمهٔ «ساختن تیم و ثبت‌نام»');
  await pantoCard.getByRole('button', { name: /ساختن تیم/ }).click();
  const teamModal = zahra.getByRole('dialog', { name: /ساختن تیم/ });
  await teamModal.getByLabel('نام تیم').fill('انارهای خندان');
  await teamModal.getByRole('button', { name: '🍎' }).click();
  for (const u of ['leila', 'mina']) {
    await teamModal.getByLabel(/هم‌تیمی‌ها/).fill(P[u].name.split(' ')[0]);
    await teamModal.getByRole('button', { name: new RegExp(P[u].name) }).first().click();
  }
  await shot(teamModal, 'phone-team-modal', 'سرپرست گروه: نام تیم، نشان و دو هم‌تیمی');
  await teamModal.getByRole('button', { name: 'ثبت‌نام', exact: true }).click();
  await expect(teamModal).toBeHidden();
  await expect(pantoCard).toContainText('انارهای خندان');
  // The team's photo, from the same phone.
  const teamPhotoBuf = await picture(zahra, '🍎😄😄', '#fecaca', 800, 500);
  const photoInput = pantoCard.locator('input[type=file]').first();
  if (await photoInput.count()) {
    await photoInput.setInputFiles({ name: 'team.png', mimeType: 'image/png', buffer: teamPhotoBuf });
    await zahra.waitForTimeout(1500);
  } else note('No team photo upload on the pantomime card of a team captain.');
  await shot(pantoCard, 'phone-panto-team-photo', 'سرپرست گروه: تیم ثبت شد و عکس گروه گذاشته شد');

  const teams: [string, string, string[], string, string][] = [
    ['hossein', 'کرسی‌نشین‌ها', ['mehdi', 'sara'], '🔥', '🔥🧔😎'],
    ['amir', 'هندوانه‌ها', ['nima', 'kaveh'], '🍉', '🍉🤓🍉'],
    ['elham', 'شب‌نشین‌ها', ['babak', 'shirin'], '🌙', '🌙✨🌙'],
  ];
  for (const [captain, name, members, badge, face] of teams) {
    await ok(await P[captain].api.post(`/api/event_competitions/${pantoId}/entries`, {
      data: { name, image: `emoji:${badge}`, memberIds: members.map((m) => P[m].id) },
    }));
    const id = (await current(P[captain].api)).competitions.find((c) => c.id === pantoId)!.entries.find((e) => e.name === name)!.id;
    const url = await upload(P[captain].api, await picture(zahra, face, '#e0e7ff', 800, 500), `${name}.png`);
    await tryOk(`team photo of ${name}`, await P[captain].api.put(`/api/event_entries/${id}/photo`, { data: { url } }));
  }
  // A fifth team waits.
  await ok(await P.farhad.api.post(`/api/event_competitions/${pantoId}/entries`, { data: { name: 'بلندترین شب', memberIds: [P.omid.id, P.tara.id] } }));
  view = await current(P.negar.api);
  const pantoNow = view.competitions.find((c) => c.id === pantoId)!;
  expect.soft(pantoNow.entries.filter((e) => e.status === 'in').length, 'four teams in').toBe(4);
  expect.soft(pantoNow.entries.find((e) => e.name === 'بلندترین شب')?.status, 'the fifth team waits').toBe('waitlist');
  expect.soft(pantoNow.entries.filter((e) => e.photo).length, 'four team photos').toBe(4);

  // FIFA: eight, and a ninth on the waiting list.
  const fifaPlayers = ['amir', 'mehdi', 'nima', 'kaveh', 'babak', 'farhad', 'omid', 'sina'];
  for (const u of fifaPlayers) await ok(await P[u].api.post(`/api/event_competitions/${fifaId}/entries`, { data: {} }));
  await ok(await P.hossein.api.post(`/api/event_competitions/${fifaId}/entries`, { data: {} }));
  view = await current(P.negar.api);
  expect.soft(view.competitions.find((c) => c.id === fifaId)!.entries.filter((e) => e.status === 'in').length).toBe(8);
  // A juror may not play.
  const jurorTries = await P.maryam.api.post(`/api/event_competitions/${fifaId}/entries`, { data: {} });
  expect.soft(jurorTries.ok(), 'a juror cannot sign up').toBe(false);

  // Songs: Sara suggests three on her phone; the fourth is refused.
  await tab(sara, 'فال، آرزو، آهنگ');
  for (const [title, artist] of [['شب یلدا', 'ابی'], ['گل سنگم', 'بنان'], ['یلدا', 'همایون شجریان']]) {
    await sara.getByLabel('نام آهنگ').fill(title);
    await sara.getByLabel('خواننده').fill(artist);
    await sara.getByRole('button', { name: 'پیشنهاد آهنگ' }).click();
    await expect(sara.getByRole('list', { name: /فهرست آهنگ‌ها/ })).toContainText(title);
  }
  const fourth = await P.sara.api.post(`/api/special_events/${ev}/songs`, { data: { title: 'بوی عیدی', artist: 'فرهاد' } });
  expect.soft(fourth.ok(), 'the 4th song of one colleague is refused (cap 3)').toBe(false);
  const songSuggestions: [string, string, string][] = [
    ['amir', 'سلطان قلبها', 'عارف'],
    ['zahra', 'مرا ببوس', 'حسن گلنراقی'],
    ['leila', 'بهار دلنشین', 'بنان'],
    ['nima', 'جان مریم', 'محمد نوری'],
    ['hossein', 'گل گلدون من', 'هایده'],
    ['kaveh', 'گل‌ سنگم!', 'بنان'],
  ];
  for (const [u, title, artist] of songSuggestions) await P[u].api.post(`/api/special_events/${ev}/songs`, { data: { title, artist } });
  view = await current(P.amir.api);
  expect.soft(view.songs.filter((s) => s.artist === 'بنان' && s.title.includes('سنگم')).length, 'the same song written another way is not a second song').toBe(1);
  // «من هم»: the top three are clear.
  const votes: Record<string, string[]> = {
    'شب یلدا': ['amir', 'zahra', 'leila', 'mina', 'hossein', 'mehdi', 'nima', 'kaveh', 'elham', 'babak', 'shirin'],
    'سلطان قلبها': ['sara', 'zahra', 'leila', 'mina', 'mehdi', 'omid', 'sina', 'arash', 'tara'],
    'گل سنگم': ['amir', 'nima', 'babak', 'farhad', 'omid', 'sina', 'tara'],
    'مرا ببوس': ['sara', 'elham', 'arash', 'tara'],
    'یلدا': ['farhad', 'kaveh'],
  };
  for (const [title, voters] of Object.entries(votes)) {
    const song = view.songs.find((s) => s.title === title);
    if (!song) { note(`song ${title} missing`); continue; }
    for (const u of voters) await P[u].api.put(`/api/event_songs/${song.id}/vote`, { data: { on: true } });
  }
  await sara.reload();
  await tab(sara, 'فال، آرزو، آهنگ');
  const songList = sara.getByRole('list', { name: /فهرست آهنگ‌ها/ });
  await songList.scrollIntoViewIfNeeded();
  await shot(songList.locator('xpath=ancestor::section[1]'), 'phone-songs', 'گوشی همکار: آهنگ‌های پیشنهادی به ترتیب «من هم»');

  // Fal, a wish, a childhood photo, nominations.
  const fal = sara.getByRole('region', { name: 'فال حافظ' });
  await fal.getByRole('button', { name: 'نیت کردم، فال بگیر' }).click();
  await sara.waitForTimeout(900);
  await shot(fal, 'phone-fal', 'گوشی همکار: فال حافظ');
  const wishes = sara.locator('#event-wishes');
  await wishes.getByLabel('آرزوی شما').fill('سالی پر از سلامتی و خنده برای همهٔ همکاران');
  await wishes.getByRole('button', { name: 'ثبت آرزو' }).click();
  await expect(wishes).toContainText('سالی پر از سلامتی');
  const kid = sara.locator('#event-kid');
  await kid.locator('input[type=file]').setInputFiles({ name: 'kid.png', mimeType: 'image/png', buffer: await picture(sara, '👧', '#fecdd3') });
  await expect(kid).toContainText('عکس شما رسیده');
  await shot(kid, 'phone-kid-photo', 'گوشی همکار: فرستادن عکس کودکی برای «این بچه کیه؟»');
  for (const [u, text, anonymous] of [
    ['amir', 'امسال همه به آرزوهایشان برسند', false],
    ['zahra', 'سلامتی خانواده‌ها', true],
    ['leila', 'سالی پر از فروش و موفقیت', false],
    ['mehdi', 'کمتر باگ، بیشتر خنده', false],
    ['nima', 'برف بیاید و جادهٔ شمال باز باشد', false],
    ['kaveh', 'یک متن نامناسب برای امتحان نظارت', false],
  ] as const) await ok(await P[u].api.post(`/api/special_events/${ev}/wishes`, { data: { text, anonymous } }));
  for (const [u, emoji, bg] of [['amir', '👦', '#bae6fd'], ['zahra', '👶', '#fef3c7'], ['mehdi', '🧒', '#d9f99d'], ['leila', '👧', '#e9d5ff'], ['babak', '👶', '#fde68a']] as const) {
    const url = await upload(P[u].api, await picture(sara, emoji, bg), `${u}-kid.png`);
    await ok(await P[u].api.put(`/api/special_events/${ev}/kid_photo`, { data: { url } }));
  }
  view = await current(P.sara.api);
  const awardId = (title: string) => view.awards.find((a) => a.title === title)!.id;
  const nominations: [string, string, string][] = [];
  const pick = (title: string, nominee: string, by: string[]) => by.forEach((b) => nominations.push([b, title, nominee]));
  pick('همکار همیشه پایه', 'elham', ['sara', 'zahra', 'leila', 'mina', 'amir']);
  pick('همکار همیشه پایه', 'babak', ['nima', 'kaveh', 'omid']);
  pick('همکار همیشه پایه', 'tara', ['arash', 'sina']);
  pick('خوش‌خنده‌ترین', 'mehdi', ['sara', 'hossein', 'amir', 'nima']);
  pick('خوش‌خنده‌ترین', 'leila', ['zahra', 'mina', 'elham']);
  pick('خوش‌خنده‌ترین', 'farhad', ['omid', 'sina']);
  pick('کمک‌رسان سال', 'arash', ['sara', 'mehdi', 'tara', 'babak']);
  pick('کمک‌رسان سال', 'zahra', ['leila', 'mina', 'shirin']);
  pick('کمک‌رسان سال', 'elham', ['kaveh', 'farhad']);
  pick('سحرخیزترین', 'hossein', ['zahra', 'nima', 'babak', 'sina']);
  pick('سحرخیزترین', 'shirin', ['elham', 'tara']);
  pick('سحرخیزترین', 'omid', ['amir', 'arash']);
  for (const [by, title, nominee] of nominations) {
    if (by === 'sara' && title === 'همکار همیشه پایه') continue;
    await ok(await P[by].api.put(`/api/event_awards/${awardId(title)}/nomination`, { data: { nomineeId: P[nominee].id, reason: 'همیشه کنار بقیه است' } }));
  }
  await tab(sara, 'مسابقه‌ها');
  const award = sara.getByRole('article', { name: 'همکار همیشه پایه' });
  await award.scrollIntoViewIfNeeded();
  await award.getByRole('button', { name: 'معرفی نامزد' }).click();
  const nominate = sara.getByRole('dialog', { name: /همکار همیشه پایه/ });
  await nominate.getByLabel(/همکار/).fill('الهام');
  await nominate.getByRole('button', { name: /الهام قاسمی/ }).click();
  await nominate.getByLabel(/یک جمله برای داوران/).fill('در هر برنامه‌ای اول داوطلب می‌شود');
  await shot(nominate, 'phone-nominate', 'گوشی همکار: معرفی نامزد «انتخاب‌های یلدا»');
  await nominate.getByRole('button', { name: 'ثبت معرفی' }).click();
  await expect(award).toContainText('معرفی شما: الهام قاسمی');

  // Music and catering lead: wishes to approve, the songs, the caps.
  await at('1405/09/27 11:00');
  const parisa = await open(browser, P.parisa.state, DESK);
  await parisa.goto('/#event');
  await tab(parisa, 'میز برگزارکننده');
  const moderation = parisa.locator('section', { has: parisa.getByRole('heading', { name: /آرزوهای یلدا/ }) }).last();
  await moderation.scrollIntoViewIfNeeded();
  await shot(moderation, 'org-wishes-moderation', 'مسئول موسیقی و پذیرایی: آرزوهای منتظر تأیید');
  view = await current(P.parisa.api);
  for (const w of view.wishes.waiting) {
    await ok(await P.parisa.api.patch(`/api/event_wishes/${w.id}`, { data: { status: w.text.includes('نامناسب') ? 'hidden' : 'approved' } }));
  }
  const settingsCard = parisa.locator('section', { has: parisa.getByRole('heading', { name: 'تنظیم‌های رویداد' }) });
  await settingsCard.scrollIntoViewIfNeeded();
  await shot(settingsCard, 'org-event-limits', 'برگزارکننده: سقف مسابقه، آهنگ، آرزو و ایدهٔ هر نفر (قابل تغییر از ۱ تا ۲۰)');
  view = await current(P.parisa.api);
  expect.soft(view.wishes.wall.length, 'five wishes on the wall').toBe(6);
  if (stop('signup')) return;


  // ══════════ 5. Sunday 29 Azar: the FIFA draw at noon, the quarter-finals in the afternoon ══════════
  await at('1405/09/29 12:00');
  await negar.reload();
  await tab(negar, 'میز برگزارکننده');
  const draws = negar.locator('section', { has: negar.getByRole('heading', { name: 'قرعه و انتشار جدول' }) });
  await draws.scrollIntoViewIfNeeded();
  await shot(draws, 'org-draw-before', 'برگزارکننده (ظهر ۲۹ آذر): قرعه و انتشار جدول، پیش از قرعهٔ فیفا');
  const fifaRow = draws.locator('li', { has: negar.getByText('فیفا', { exact: true }) }).first();
  await fifaRow.getByRole('button', { name: 'قرعه‌کشی' }).click();
  await expect(fifaRow.getByRole('button', { name: 'انتشار جدول' })).toBeVisible();
  await shot(draws, 'org-draw-fifa', 'برگزارکننده: قرعهٔ فیفا کشیده شد؛ پیش از انتشار جدول را نگاه کنید');
  await fifaRow.getByRole('button', { name: 'انتشار جدول' }).click();
  await expect(fifaRow.getByText('جدول منتشر شده')).toBeVisible();
  view = await current(P.negar.api);
  let fifa = view.competitions.find((c) => c.id === fifaId)!;
  const quarters = fifa.matches.filter((m) => m.round === 1).sort((a, b) => a.slot - b.slot);
  const semis = fifa.matches.filter((m) => m.round === 2);
  expect.soft(semis.length, 'two semi-finals').toBe(2);
  const fifaFinal = fifa.matches.find((m) => m.round === 3)!;
  expect.soft(quarters.length, 'four quarter-finals').toBe(4);
  expect.soft(fifaFinal?.onStage, 'only the final on stage').toBe(true);
  expect.soft(quarters.every((m) => m.day === '1405/09/30'), 'the portal puts the quarter-finals on the program day first').toBe(true);
  console.log('FIFA as drawn:', fifa.matches.map((m) => `${m.roundName} ${m.day} ${m.time} ${m.place} ${m.onStage ? 'stage' : ''}`).join(' | '));
  // Signup to FIFA is closed by the draw; the other two stay open until the end of the day.
  const lateFifa = await P.arash.api.post(`/api/event_competitions/${fifaId}/entries`, { data: {} });
  expect.soft(lateFifa.ok(), 'FIFA signup closes with the draw').toBe(false);
  const latePanto = await P.arash.api.post(`/api/event_competitions/${pantoId}/entries`, { data: { name: 'دیرآمده‌ها', memberIds: [P.sina.id] } });
  expect.soft(latePanto.ok(), 'the pantomime still takes signups (waiting list)').toBe(true);
  // One player of a quarter-final sees it on his phone.
  const playerOf = (entryId: string | null) => Object.values(P).find((p) => p.id === fifa.entries.find((e) => e.id === entryId)?.members[0])!;

  // The quarter-finals move to this afternoon, the first one from the desk.
  await negar.reload();
  await tab(negar, 'میز برگزارکننده');
  const consoleMatches = negar.locator('#event-console-matches');
  await consoleMatches.getByRole('button', { name: 'تغییر زمان و محل این بازی' }).first().click();
  const timeModal = negar.getByRole('dialog', { name: 'زمان و محل بازی' });
  await timeModal.getByLabel('روز').fill('1405/09/29');
  await timeModal.getByLabel('ساعت').fill('16:00');
  await timeModal.getByLabel('محل').fill('اتاق استراحت، طبقهٔ سوم');
  await timeModal.getByText('زمان و محل بازی').first().click();
  await shot(timeModal, 'org-match-time', 'برگزارکننده: بردن یک بازی یک‌چهارم نهایی به عصر ۲۹ آذر');
  if (await timeModal.isVisible()) await timeModal.getByRole('button', { name: 'ذخیره' }).click();
  else note('The match time window closed on Escape of the date picker.');
  await expect(timeModal).toBeHidden();
  view = await current(P.negar.api);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  const movedFirst = fifa.matches.filter((m) => m.round === 1 && m.day === '1405/09/29');
  if (movedFirst.length !== 1) note(`After moving one quarter-final from the desk, ${movedFirst.length} are on 29 Azar.`);
  const times = ['16:00', '16:20', '16:40', '17:00'];
  const qfOrder = fifa.matches.filter((m) => m.round === 1).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
  for (const [i, m] of qfOrder.entries()) {
    await ok(await P.negar.api.patch(`/api/event_matches/${m.id}`, { data: { day: '1405/09/29', time: times[i], place: 'اتاق استراحت، طبقهٔ سوم' } }));
  }
  view = await current(P.negar.api);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  const firstQf = fifa.matches.filter((m) => m.round === 1).sort((a, b) => a.time.localeCompare(b.time))[0];
  const qfPlayer = playerOf(firstQf.entryA);
  const notes = await ok<{ title: string; message: string }[]>(await qfPlayer.api.get('/api/notifications'));
  expect.soft(notes.some((n) => n.title.includes('ساعت بازی شما') || n.title.includes('فیفا')), 'a player is told his match moved').toBe(true);
  const qfPhone = await open(browser, qfPlayer.state, PHONE);
  await qfPhone.goto('/#event');
  const qfCard = qfPhone.locator('article', { has: qfPhone.getByRole('heading', { name: 'فیفا' }) });
  await qfCard.scrollIntoViewIfNeeded();
  await shot(qfCard, 'phone-fifa-bracket', 'گوشی بازیکن فیفا: جدول، حریف و ساعت بازی‌اش');

  // Everyone may predict the quarter-finals.
  const predictors = ['sara', 'zahra', 'leila', 'mina', 'elham', 'shirin', 'arash', 'tara', 'hossein'];
  for (const m of fifa.matches.filter((x) => x.round === 1)) {
    for (const [k, u] of predictors.entries()) {
      await tryOk(`prediction of ${u}`, await P[u].api.put(`/api/event_matches/${m.id}/prediction`, { data: { pick: k % 3 === 0 ? m.entryB : m.entryA } }));
    }
  }
  const predictCard = sara.locator('#event-predict');
  await sara.reload();
  if (await predictCard.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
    await predictCard.scrollIntoViewIfNeeded();
    await shot(predictCard, 'phone-predict', 'گوشی همکار: پیش‌بینی برندهٔ بازی‌ها');
  } else note('No «پیش‌بینی برنده» card on a colleague phone after the FIFA bracket was published.');

  // 15:35: the players of the first match are reminded.
  await at('1405/09/29 15:35');
  await job('reminder of the 16:00 quarter-final', async () => {
    const n = await ok<{ title: string }[]>(await qfPlayer.api.get('/api/notifications'));
    return n.some((x) => x.title.includes('بازی شما در «فیفا» ساعت'));
  });

  // 16:00 to 17:20: the quarter-finals; the first is recorded on the remote's desk with penalties.
  await at('1405/09/29 16:12');
  await negar.reload();
  await tab(negar, 'میز برگزارکننده');
  await consoleMatches.locator('button', { hasText: /ثبت|نتیجه|–/ }).first().click().catch(() => null);
  let resultModal = negar.getByRole('dialog', { name: 'ثبت نتیجه' });
  if (!(await resultModal.isVisible().catch(() => false))) {
    await consoleMatches.locator('li').first().locator('button').last().click();
    resultModal = negar.getByRole('dialog', { name: 'ثبت نتیجه' });
  }
  await expect(resultModal).toBeVisible();
  const plusA = resultModal.getByRole('button', { name: 'گل طرف اول: یکی بیشتر' });
  const plusB = resultModal.getByRole('button', { name: 'گل طرف دوم: یکی بیشتر' });
  if (await plusA.count()) {
    await plusA.click(); await plusA.click(); await plusB.click(); await plusB.click();
    for (let i = 0; i < 5; i++) await resultModal.getByRole('button', { name: 'پنالتی طرف اول: یکی بیشتر' }).click().catch(() => null);
    for (let i = 0; i < 3; i++) await resultModal.getByRole('button', { name: 'پنالتی طرف دوم: یکی بیشتر' }).click().catch(() => null);
  } else {
    note('Result window: score steppers not found by their names.');
  }
  await shot(resultModal, 'org-result-penalties', 'برگزارکننده: ثبت نتیجهٔ مساوی ۲–۲ با پنالتی ۵–۳');
  await resultModal.getByRole('button', { name: /^پایان بازی و ثبت/ }).click();
  await expect(resultModal).toBeHidden();
  view = await current(P.negar.api);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  const doneQf = fifa.matches.filter((m) => m.round === 1 && m.done);
  expect.soft(doneQf.length, 'the first quarter-final is recorded').toBe(1);
  expect.soft(doneQf[0]?.tieA, 'penalties kept').toBe(5);
  for (const [i, m] of fifa.matches.filter((x) => x.round === 1 && !x.done).sort((a, b) => a.time.localeCompare(b.time)).entries()) {
    await at(`1405/09/29 ${['16:32', '16:52', '17:12'][i]}`);
    await ok(await P.negar.api.post(`/api/event_matches/${m.id}/result`, { data: { scoreA: [3, 1, 0][i], scoreB: [1, 0, 2][i] } }));
  }
  view = await current(P.negar.api);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  expect.soft(fifa.matches.filter((m) => m.round === 2).every((m) => m.entryA && m.entryB), 'both semi-finals know their players').toBe(true);
  await shot(sara.locator('article', { has: sara.getByRole('heading', { name: 'فیفا' }) }), 'phone-fifa-after-qf', 'گوشی همکار: جدول فیفا بعد از یک‌چهارم نهایی');

  // An objection from a player who lost, decided by the jury.
  const lostQf = fifa.matches.find((m) => m.round === 1 && m.done && m.winnerId)!;
  const loser = playerOf(lostQf.winnerId === lostQf.entryA ? lostQf.entryB : lostQf.entryA);
  await ok(await loser.api.post(`/api/event_matches/${lostQf.id}/objections`, { data: { text: 'دستهٔ من وسط بازی قطع شد؛ لطفاً بررسی کنید.' } }));
  const juror = await open(browser, P.ali.state, DESK);
  await juror.goto('/#event');
  await tab(juror, 'میز برگزارکننده');
  const objections = juror.locator('#event-objections');
  await objections.scrollIntoViewIfNeeded();
  await objections.getByPlaceholder(/پاسخ داوران/).fill('دسته بعد از گل قطع شد؛ نتیجه درست است.');
  await shot(objections, 'jury-objection', 'رئیس هیئت داوران: اعتراض بازیکن و پاسخ داوران');
  await objections.getByRole('button', { name: 'رد' }).click();
  await expect(objections).toContainText('رد شد');

  // Evening: the hall check on the big screen (the page is active, so only what works before the program).
  await at('1405/09/29 17:40');
  const tv = await open(browser, '', TV, true);
  await tv.goto('/#screen');
  const code = tv.getByText(/^[۰-۹]{4}$/);
  await expect(code).toBeVisible();
  const remote = await open(browser, P.reza.state, PHONE);
  await remote.goto('/#event');
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await remote.getByLabel('کد صفحهٔ بزرگ').fill(latin(await code.innerText()));
  await remote.getByRole('button', { name: 'وصل کن' }).click();
  await expect(tv.getByRole('heading', { name: /شب یلدا/ })).toBeVisible();
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await shot(remote, 'remote-top', 'مسئول ریموت: بالای ریموت، انتخاب صحنهٔ صفحهٔ بزرگ');
  await remote.screenshot({ path: `${DIR}/${String(++shotCount).padStart(3, '0')}-remote-full.png`, fullPage: true });
  shots.push({ file: `${String(shotCount).padStart(3, '0')}-remote-full.png`, caption: 'مسئول ریموت: کل ریموت روی گوشی' });
  const scene = async (name: string, file: string, caption: string, wait = 1500) => {
    await remote.getByRole('button', { name, exact: true }).first().click();
    await tv.waitForTimeout(wait);
    await shot(tv, file, caption);
  };
  await scene('عکس گروه‌ها', 'tv-teams', 'صفحهٔ بزرگ: «عکس گروه‌ها»، عکس هر گروه چند ثانیه', 2500);
  await scene('برنامهٔ امشب', 'tv-schedule', 'صفحهٔ بزرگ: «برنامهٔ امشب»');
  await scene('معرفی داوران', 'tv-jury', 'صفحهٔ بزرگ: «معرفی داوران»');
  const songsTry = await P.parisa.api.post(`/api/special_events/${ev}/now_playing`, { data: { songId: (await current(P.parisa.api)).songs[0].id } });
  if (!songsTry.ok()) note(`«پخش» a song before the program: ${songsTry.status()} ${await songsTry.text()}`);
  await tv.waitForTimeout(1200);
  await shot(tv, 'tv-song-strip', 'صفحهٔ بزرگ: نام آهنگ در حال پخش پایین صحنه');
  await ok(await P.parisa.api.post(`/api/special_events/${ev}/now_playing`, { data: { songId: null } }));
  const quizBefore = await P.reza.api.post(`/api/special_events/${ev}/quiz/next`);
  console.log(`quiz before the program on an active event: ${quizBefore.status()} ${(await quizBefore.text()).slice(0, 120)}`);
  if (quizBefore.ok()) await ok(await P.reza.api.post(`/api/special_events/${ev}/quiz/reset`));
  await remote.getByRole('button', { name: 'خوش‌آمد', exact: true }).click();
  if (stop('day29')) return;

  // ══════════ 6. Monday 30 Azar after midnight: the portal draws the pantomime and «چوب و انار» ══════════
  await at('1405/09/30 00:05');
  await job('the draw of the pantomime and «چوب و انار»', async () => {
    const v = await current(P.negar.api);
    return v.competitions.every((c) => c.publishedAt);
  });
  view = await current(P.negar.api);
  const panto = view.competitions.find((c) => c.id === pantoId)!;
  const chop = view.competitions.find((c) => c.id === chopId)!;
  expect.soft(panto.matches.filter((m) => m.round === 1).length, 'two pantomime semi-finals').toBe(2);
  expect.soft(panto.matches.every((m) => m.onStage), 'all pantomime games on stage').toBe(true);
  expect.soft(chop.matches.length, 'four «چوب و انار» turns').toBe(4);
  expect.soft(chop.matches.every((m) => m.onStage), '«چوب و انار» on stage').toBe(true);
  expect.soft(view.event.phase).toBe('matchday');
  console.log('Pantomime:', panto.matches.map((m) => `${m.roundName} ${m.day} ${m.time} ${m.onStage}`).join(' | '));
  console.log('Chop:', chop.matches.map((m) => `${m.slot} ${m.day} ${m.time} ${m.onStage}`).join(' | '));


  if (stop('midnight')) return;

  // ══════════ 7. Monday 30 Azar, morning: the shortlist, the semi-finals, the jury's votes ══════════
  await at('1405/09/30 08:00');
  await job('the shortlist of «انتخاب‌های یلدا» at 08:00', async () => Boolean((await current(P.negar.api)).awardsInfo.shortlistedAt));
  view = await current(P.negar.api);
  for (const a of view.awards) {
    const names = a.nominees.map((n) => Object.values(P).find((x) => x.id === n.id)?.username);
    console.log(`shortlist ${a.title}: ${names.join(', ')}`);
    expect.soft(a.nominees.length, `${a.title}: three on the shortlist`).toBe(3);
  }
  const elhamNotes = await ok<{ title: string }[]>(await P.elham.api.get('/api/notifications'));
  expect.soft(elhamNotes.some((n) => n.title.includes('نامزد')), 'a colleague on a shortlist is told').toBe(true);
  // She may step down until 10:00; one does.
  await tryOk('a nominee steps down', await P.omid.api.post(`/api/special_events/${ev}/awards/step_down`, { data: {} }));

  await at('1405/09/30 10:00');
  await job('publishing the shortlist at 10:00', async () => Boolean((await current(P.negar.api)).awardsInfo.publishedAt));
  await juror.reload();
  await tab(juror, 'مسابقه‌ها');
  const jAward = juror.getByRole('article', { name: 'همکار همیشه پایه' });
  await jAward.scrollIntoViewIfNeeded();
  await shot(jAward, 'jury-vote-before', 'رئیس هیئت داوران: رأی محرمانه بین سه نامزد (۱۰ تا ۱۲ صبح ۳۰ آذر)');
  view = await current(P.ali.api);
  const nomineesOf = (title: string) => view.awards.find((a) => a.title === title)!.nominees.filter((n) => !n.withdrawn && !n.removed).map((n) => n.id);
  const ballots: [string, string, number][] = [
    ['همکار همیشه پایه', 'ali', 0], ['همکار همیشه پایه', 'maryam', 0], ['همکار همیشه پایه', 'hamid', 1],
    // A three-way split: the head's vote decides.
    ['خوش‌خنده‌ترین', 'ali', 1], ['خوش‌خنده‌ترین', 'maryam', 0], ['خوش‌خنده‌ترین', 'hamid', 2],
    ['کمک‌رسان سال', 'ali', 0], ['کمک‌رسان سال', 'maryam', 0], ['کمک‌رسان سال', 'hamid', 0],
    ['سحرخیزترین', 'ali', 0], ['سحرخیزترین', 'maryam', 1], ['سحرخیزترین', 'hamid', 0],
  ];
  for (const [title, u, k] of ballots) {
    const list = nomineesOf(title);
    await tryOk(`vote of ${u} in ${title}`, await P[u].api.put(`/api/event_awards/${awardId(title)}/vote`, { data: { nomineeId: list[k % list.length] } }));
  }
  await juror.reload();
  await jAward.scrollIntoViewIfNeeded();
  await shot(jAward, 'jury-vote-after', 'رئیس هیئت داوران: رأی ثبت شد؛ برنده تا روی صحنه برای هیچ‌کس معلوم نیست');

  // The FIFA semi-finals before noon, with predictions.
  view = await current(P.negar.api);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  for (const m of fifa.matches.filter((x) => x.round === 2)) {
    for (const [k, u] of predictors.entries()) await P[u].api.put(`/api/event_matches/${m.id}/prediction`, { data: { pick: k % 2 ? m.entryA : m.entryB } });
  }
  const semiTimes = fifa.matches.filter((x) => x.round === 2).map((m) => `${m.day} ${m.time}`);
  console.log('semis at', semiTimes.join(', '));
  for (const [i, m] of fifa.matches.filter((x) => x.round === 2).sort((a, b) => a.slot - b.slot).entries()) {
    await at(`1405/09/30 ${['11:35', '11:55'][i]}`);
    await ok(await P.negar.api.post(`/api/event_matches/${m.id}/result`, { data: { scoreA: [2, 4][i], scoreB: [1, 3][i] } }));
  }
  view = await current(P.negar.api);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  const finalNow = fifa.matches.find((m) => m.round === 3)!;
  expect.soft(Boolean(finalNow.entryA && finalNow.entryB), 'the two finalists are known').toBe(true);
  for (const [k, u] of [...predictors, 'omid', 'sina'].entries()) {
    const r = await P[u].api.put(`/api/event_matches/${finalNow.id}/prediction`, { data: { pick: k % 3 ? finalNow.entryA : finalNow.entryB } });
    if (!r.ok() && !['omid', 'sina'].includes(u)) note(`prediction of the final by ${u}: ${r.status()} ${await r.text()}`);
  }
  await at('1405/09/30 12:01');
  await job('closing the jury votes at 12:00', async () => Boolean((await current(P.negar.api)).awardsInfo.closedAt));
  view = await current(P.negar.api);
  expect.soft(view.awards.filter((a) => a.decided).length, 'every category has a winner (or a tie for the head)').toBe(4);
  console.log('awards:', view.awards.map((a) => `${a.title}: ${a.stage} ${a.tie.length ? 'tie' : ''}`).join(' | '));

  // 14:45: everyone is reminded.
  await at('1405/09/30 14:46');
  await job('the reminder 15 minutes before the program', async () => {
    const n = await ok<{ title: string }[]>(await P.tara.api.get('/api/notifications'));
    return n.some((x) => x.title.includes('دقیقهٔ دیگر'));
  });
  await sara.reload();
  await sara.waitForTimeout(1200);
  await shot(sara, 'phone-before-program', 'گوشی همکار ساعت ۱۴:۴۶: شمارش معکوس تا شروع برنامه');
  if (stop('morning')) return;

  // ══════════ 8. The program: 15:00 to 17:10 ══════════
  const R = P.reza.api;
  const show = async (data: Record<string, unknown>) => ok(await R.put(`/api/special_events/${ev}/screen`, { data }));
  const tvShot = async (file: string, caption: string, wait = 1500) => {
    await tv.waitForTimeout(wait);
    await shot(tv, file, caption);
  };
  const remoteShot = async (file: string, caption: string, locator?: Locator) => {
    await remote.waitForTimeout(700);
    await shot(locator ?? remote, file, caption);
  };
  const timer = async (action: 'start' | 'stop' | 'reset', durationSec?: number) => ok(await R.post(`/api/special_events/${ev}/screen/timer`, { data: { action, durationSec } }));

  // 1. 15:00 Welcome, the jury, the teams; background songs.
  await at('1405/09/30 15:00');
  view = await current(R);
  expect.soft(view.event.phase).toBe('live');
  const songsBy = (title: string) => view.songs.find((x) => x.title === title)!.id;
  await ok(await P.parisa.api.post(`/api/special_events/${ev}/now_playing`, { data: { songId: songsBy('مرا ببوس') } }));
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await remote.getByRole('button', { name: 'خوش‌آمد', exact: true }).click();
  await tvShot('tv-1-welcome', 'بخش ۱ (۱۵:۰۰): صحنهٔ «خوش‌آمد» با نام آهنگ پس‌زمینه');
  await sara.reload();
  await sara.waitForTimeout(1000);
  await shot(sara, 'phone-live-top', 'گوشی همکار در برنامهٔ زنده: بخش جاری و بخش بعدی');
  await shot(sara.locator('#event-schedule'), 'phone-live-schedule', 'گوشی همکار: «برنامهٔ امشب» با بخش جاری');
  await remote.getByRole('button', { name: 'معرفی داوران', exact: true }).click();
  await tvShot('tv-1-jury', 'بخش ۱: «معرفی داوران»');
  await remote.getByRole('button', { name: 'عکس گروه‌ها', exact: true }).click();
  await tvShot('tv-1-teams', 'بخش ۱: «عکس گروه‌ها»', 2500);
  await remote.getByRole('button', { name: 'برنامهٔ امشب', exact: true }).click();
  await tvShot('tv-1-schedule', 'بخش ۱: «برنامهٔ امشب» با ۱۳ بخش');

  // 2. 15:08 Hafez for the hall.
  await at('1405/09/30 15:08');
  await remote.getByRole('button', { name: 'فال حافظ', exact: true }).click();
  await tvShot('tv-2-fal', 'بخش ۲ (۱۵:۰۸): «فال حافظ» برای سالن؛ هر لمس یک فال تازه');

  // 3. 15:12 The pantomime semi-finals: word card, turns, 1.5-minute timer, live score.
  await at('1405/09/30 15:12');
  await ok(await P.parisa.api.post(`/api/special_events/${ev}/now_playing`, { data: { songId: null } }));
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await remote.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').selectOption({ label: '🎭 پانتومیم یلدایی' });
  await remote.getByRole('button', { name: 'جدول', exact: true }).click();
  await tvShot('tv-3-panto-bracket', 'بخش ۳ (۱۵:۱۲): جدول پانتومیم روی صفحهٔ بزرگ');
  view = await current(R);
  let pantoView = view.competitions.find((c) => c.id === pantoId)!;
  const semi1 = pantoView.matches.find((m) => m.round === 1 && m.slot === 0)!;
  const teamName = (id: string | null) => pantoView.entries.find((e) => e.id === id)!.name;
  await remote.getByRole('button', { name: new RegExp(teamName(semi1.entryA)) }).first().click();
  await remote.getByRole('button', { name: '۱٫۵ دقیقه' }).click();
  await remote.waitForTimeout(500);
  await remote.getByRole('button', { name: 'شروع', exact: true }).first().click();
  const wordCard = remote.getByLabel('کارت کلمه');
  await wordCard.getByRole('button', { name: 'کلمهٔ بعدی' }).click();
  await expect(wordCard.getByRole('button', { name: /حدس زدند/ })).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await wordCard.getByRole('button', { name: /حدس زدند/ }).click();
    await remote.waitForTimeout(500);
  }
  await wordCard.getByRole('button', { name: /رد شد؛ کلمهٔ بعدی/ }).click();
  await wordCard.scrollIntoViewIfNeeded();
  await remoteShot('remote-3-word-card', 'مسئول ریموت: کارت کلمه فقط روی گوشی؛ «حدس زدند (+۱)» امتیاز گروهِ در نوبت را بالا می‌برد', remote.locator('section', { has: remote.getByRole('heading', { name: 'بازی روی صحنه' }) }));
  await tvShot('tv-3-panto-live', 'صفحهٔ بزرگ: بازی پانتومیم با امتیاز زنده و زمان‌سنج ۱:۳۰');
  view = await current(R);
  pantoView = view.competitions.find((c) => c.id === pantoId)!;
  const liveSemi = pantoView.matches.find((m) => m.id === semi1.id)!;
  expect.soft(liveSemi.scoreA, 'three guesses for the side in turn').toBe(3);
  // The other team's turn.
  await remote.getByRole('button', { name: 'نوبت این طرف شود' }).first().click();
  await timer('reset', 90);
  await timer('start');
  for (let i = 0; i < 4; i++) {
    await wordCard.getByRole('button', { name: /حدس زدند/ }).click();
    await remote.waitForTimeout(500);
  }
  view = await current(R);
  pantoView = view.competitions.find((c) => c.id === pantoId)!;
  const afterB = pantoView.matches.find((m) => m.id === semi1.id)!;
  expect.soft([afterB.scoreA, afterB.scoreB], 'guesses go to the side whose turn it is').toEqual([3, 4]);
  // The rest of the six acts, then the result: 9 to 11.
  await ok(await R.post(`/api/event_matches/${semi1.id}/live`, { data: { scoreA: 9, scoreB: 11 } }));
  await remote.waitForTimeout(800);
  await remote.getByRole('button', { name: 'پایان بازی و ثبت نتیجه' }).click();
  const finishModal = remote.getByRole('dialog', { name: 'ثبت نتیجه' });
  await expect(finishModal).toBeVisible();
  await remoteShot('remote-3-finish', 'مسئول ریموت: «پایان بازی و ثبت نتیجه» با عددهای همان لحظه', finishModal);
  await finishModal.getByRole('button', { name: /^پایان بازی و ثبت/ }).click();
  await expect(finishModal).toBeHidden();
  // The second semi-final ends level: one extra act each, the organizer picks the winner.
  view = await current(R);
  pantoView = view.competitions.find((c) => c.id === pantoId)!;
  const semi2 = pantoView.matches.find((m) => m.round === 1 && m.slot === 1)!;
  await show({ scene: 'match', competitionId: pantoId, matchId: semi2.id });
  await ok(await R.post(`/api/event_matches/${semi2.id}/live`, { data: { scoreA: 10, scoreB: 10 } }));
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await remote.getByRole('button', { name: 'پایان بازی و ثبت نتیجه' }).click();
  await expect(finishModal).toBeVisible();
  const extraWinner = finishModal.getByRole('button', { name: new RegExp(teamName(semi2.entryB)) });
  if (await extraWinner.count()) await extraWinner.click();
  else note('No way to pick the winner of the extra act in the result window of a level pantomime game.');
  await remoteShot('remote-3-extra', 'مسئول ریموت: بازی مساوی شد؛ بعد از اجرای اضافه برنده را انتخاب کنید', finishModal);
  await finishModal.getByRole('button', { name: /^پایان بازی و ثبت/ }).click();
  await expect(finishModal).toBeHidden();
  view = await current(R);
  pantoView = view.competitions.find((c) => c.id === pantoId)!;
  const pFinal = pantoView.matches.find((m) => m.round === 2)!;
  expect.soft(Boolean(pFinal.entryA && pFinal.entryB), 'both pantomime finalists known').toBe(true);
  expect.soft(pantoView.matches.find((m) => m.id === semi2.id)!.winnerId, 'the extra act winner').toBe(semi2.entryB);
  await timer('reset', 90);

  // 4. 15:36 «مسابقهٔ همه‌با‌هم»: six questions.
  await at('1405/09/30 15:36');
  const players = colleagues.filter((u) => u !== 'sara');
  for (let q = 0; q < questions.length; q++) {
    await ok(await R.post(`/api/special_events/${ev}/quiz/next`, { data: {} }));
    const cur = (await current(P.sara.api)).quiz.current!;
    if (q === 0) {
      await tvShot('tv-4-quiz-question', 'بخش ۴ (۱۵:۳۶): سؤال روی صفحهٔ بزرگ با شمارش ۲۰ ثانیه', 1200);
      await sara.reload();
      await expect(sara.locator('#event-quiz')).toBeVisible();
      await shot(sara.locator('#event-quiz'), 'phone-4-quiz', 'گوشی همکار: چهار گزینهٔ رنگی برای جواب');
      await sara.locator('#event-quiz').getByRole('button').filter({ hasText: questions[0].options[0] }).click();
      await remote.reload();
      await tab(remote, 'ریموت صفحهٔ بزرگ');
      const quizRemote = remote.getByRole('region', { name: 'مسابقهٔ همه', exact: true });
      await quizRemote.scrollIntoViewIfNeeded();
      await remoteShot('remote-4-quiz', 'مسئول ریموت: سؤال جاری، تعداد جواب‌ها و «نمایش جواب»', quizRemote);
    } else {
      await P.sara.api.put(`/api/event_quiz/${cur.id}/answer`, { data: { choice: questions[q].correct } });
    }
    for (const [k, u] of players.entries()) {
      const choice = (k + q) % 4 === 0 ? (questions[q].correct + 1) % 4 : questions[q].correct;
      await P[u].api.put(`/api/event_quiz/${cur.id}/answer`, { data: { choice } });
    }
    await ok(await R.post(`/api/special_events/${ev}/quiz/reveal`));
    if (q === 0) {
      await tvShot('tv-4-quiz-answer', 'صفحهٔ بزرگ: جواب درست و درصد هر گزینه');
      await sara.waitForTimeout(1200);
      await shot(sara.locator('#event-quiz'), 'phone-4-quiz-result', 'گوشی همکار: درست یا غلط و امتیاز');
    }
  }
  view = await current(R);
  expect.soft(view.quiz.asked, 'six questions asked').toBe(6);
  await show({ scene: 'quizboard' });
  await tvShot('tv-4-quizboard', 'صفحهٔ بزرگ: «جدول مسابقهٔ همه»، سه نفر اول');

  // 5. 15:44 «آهنگ‌های شما»: the three most liked.
  await at('1405/09/30 15:44');
  view = await current(P.parisa.api);
  const top3 = [...view.songs].filter((x) => !x.hidden).sort((a, b) => b.votes - a.votes).slice(0, 3);
  console.log('top songs:', top3.map((x) => `${x.title} ${x.votes}`).join(', '));
  const musician = await open(browser, P.parisa.state, PHONE);
  await musician.goto('/#event');
  await tab(musician, 'ریموت صفحهٔ بزرگ');
  const nowPlaying = musician.locator('section', { has: musician.getByRole('heading', { name: 'در حال پخش' }) });
  await nowPlaying.scrollIntoViewIfNeeded();
  await nowPlaying.getByRole('button', { name: 'تمام‌صفحه روی صفحهٔ بزرگ' }).click();
  await nowPlaying.getByRole('button', { name: `پخش ${top3[0].title}` }).click();
  await shot(nowPlaying, 'remote-5-now-playing', 'مسئول موسیقی: «تمام‌صفحه روی صفحهٔ بزرگ» و «پخش» آهنگ اول');
  await tvShot('tv-5-songs', 'بخش ۵ (۱۵:۴۴): صحنهٔ «آهنگ‌های شما»: آهنگ در حال پخش، پیشنهاددهنده، «من هم» و آهنگ‌های بعدی');
  for (const song of top3.slice(1)) {
    await musician.waitForTimeout(400);
    await nowPlaying.getByRole('button', { name: `پخش ${song.title}` }).click();
  }
  await musician.waitForTimeout(800);
  view = await current(P.sara.api);
  expect.soft(top3.every((t) => view.songs.find((x) => x.id === t.id)?.playedAt), 'the three songs are marked played').toBe(true);
  await nowPlaying.getByRole('button', { name: 'قطع' }).click();

  // 6. 15:56 The break: 10 minutes on the screen, then the wishes.
  await at('1405/09/30 15:56');
  await show({ scene: 'break', caption: 'چای، آجیل و انار سر میز است' });
  await timer('reset', 600);
  await timer('start');
  await tvShot('tv-6-break', 'بخش ۶ (۱۵:۵۶): «استراحت» با زمان‌سنج ۱۰ دقیقه و یک خط زیر صفحه');
  await at('1405/09/30 16:03');
  await show({ scene: 'wishes' });
  await tvShot('tv-6-wishes', 'صفحهٔ بزرگ: «آرزوهای یلدا»', 2500);
  await timer('reset', 120);

  // 7. 16:06 The comedy film plays from the big screen's computer; the phones show the row.
  await at('1405/09/30 16:07');
  await sara.reload();
  await sara.waitForTimeout(1000);
  await shot(sara.locator('#event-schedule'), 'phone-7-film', 'بخش ۷ (۱۶:۰۶): فیلم طنز از رایانهٔ صفحهٔ بزرگ پخش می‌شود؛ گوشی‌ها ردیف «فیلم طنز» را نشان می‌دهند');

  // 8. 16:12 «چوب و انار»: four at once, two minutes.
  await at('1405/09/30 16:12');
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await remote.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').selectOption({ label: '🎮 چوب و انار' }).catch(async () => {
    const opt = await remote.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').locator('option', { hasText: 'چوب و انار' }).getAttribute('value');
    await remote.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').selectOption(opt ?? '');
  });
  const togetherButton = remote.getByRole('button', { name: 'همه با هم روی صحنه', exact: true });
  if (!(await togetherButton.isVisible().catch(() => false))) note('No «همه با هم روی صحنه» button for «چوب و انار» on the remote.');
  await togetherButton.click();
  await remote.getByRole('button', { name: '۲ دقیقه' }).click();
  await remote.waitForTimeout(400);
  await remote.getByRole('button', { name: 'شروع', exact: true }).first().click();
  const together = remote.getByLabel('همه با هم روی صحنه');
  view = await current(R);
  const chopView = view.competitions.find((c) => c.id === chopId)!;
  const chopName = (m: { entryA: string | null }) => view.people[chopView.entries.find((e) => e.id === m.entryA)!.members[0]].name;
  const counts = [21, 17, 21, 12];
  for (const [i, m] of [...chopView.matches].sort((a, b) => a.slot - b.slot).entries()) {
    await ok(await R.post(`/api/event_matches/${m.id}/live`, { data: { scoreA: counts[i] - 1, scoreB: 0 } }));
    void chopName;
  }
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  for (const plus of await together.getByRole('button', { name: /یکی بیشتر/ }).all()) await plus.click();
  await remote.waitForTimeout(800);
  await tvShot('tv-8-together', 'بخش ۸ (۱۶:۱۲): «همه با هم روی صحنه»: چهار بازیکن، عدد هر نفر و زمان‌سنج ۲ دقیقه');
  await remoteShot('remote-8-together', 'مسئول ریموت: عدد هر بازیکن و «پایان بازی و ثبت همهٔ نتیجه‌ها»', together);
  await together.getByRole('button', { name: 'پایان بازی و ثبت همهٔ نتیجه‌ها' }).click();
  await expect(together.getByText('نتیجهٔ همه ثبت شد')).toBeVisible();
  view = await current(R);
  const chopDone = view.competitions.find((c) => c.id === chopId)!;
  expect.soft(chopDone.matches.map((m) => m.scoreA).sort(), 'the four counts').toEqual([12, 17, 21, 21]);
  expect.soft(chopDone.championTie.length, 'a tie for first goes to the jury').toBe(2);
  // 30 more seconds for the two, then the head of the jury picks the champion on his phone.
  const headPhone = await open(browser, P.ali.state, PHONE);
  await headPhone.goto('/#event');
  const chopForJury = headPhone.locator('article', { has: headPhone.getByRole('heading', { name: 'چوب و انار' }) });
  await chopForJury.scrollIntoViewIfNeeded();
  await shot(chopForJury, 'jury-8-pick-champion', 'رئیس هیئت داوران: دو نفر اول برابرند؛ بعد از ۳۰ ثانیهٔ اضافه قهرمان را انتخاب کنید');
  const tieWinner = chopDone.championTie[0];
  await tryOk('jury picks the «چوب و انار» champion', await P.ali.api.post(`/api/event_competitions/${chopId}/champion`, { data: { entryId: tieWinner } }));
  await show({ scene: 'champion', competitionId: chopId });
  await tvShot('tv-8-champion', 'صفحهٔ بزرگ: قهرمان «چوب و انار»', 2500);
  await timer('reset', 240);

  // 9. 16:20 The FIFA final on stage (the console's picture in between), then the champion and the best predictors.
  await at('1405/09/30 16:20');
  view = await current(R);
  fifa = view.competitions.find((c) => c.id === fifaId)!;
  const fFinal = fifa.matches.find((m) => m.round === 3)!;
  const predictionLate = await P.zahra.api.put(`/api/event_matches/${fFinal.id}/prediction`, { data: { pick: fFinal.entryA } });
  expect.soft(predictionLate.ok(), 'predictions of the final close when the program starts').toBe(false);
  await show({ scene: 'match', competitionId: fifaId, matchId: fFinal.id });
  await ok(await R.post(`/api/event_matches/${fFinal.id}/live`, { data: { scoreA: 1, scoreB: 1 } }));
  await timer('start');
  await tvShot('tv-9-final', 'بخش ۹ (۱۶:۲۰): فینال فیفا؛ پیش از وصل کردن کنسول، نام دو بازیکن روی صفحه');
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  await remote.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').selectOption({ label: '⚽ فیفا' });
  await remote.getByRole('button', { name: 'پایان بازی و ثبت نتیجه' }).click();
  await expect(finishModal).toBeVisible();
  for (let i = 0; i < 4; i++) await finishModal.getByRole('button', { name: 'پنالتی طرف اول: یکی بیشتر' }).click();
  for (let i = 0; i < 3; i++) await finishModal.getByRole('button', { name: 'پنالتی طرف دوم: یکی بیشتر' }).click();
  await remoteShot('remote-9-final-result', 'مسئول ریموت: فینال ۱–۱ و پنالتی ۴–۳', finishModal);
  await finishModal.getByRole('button', { name: /^پایان بازی و ثبت/ }).click();
  await expect(finishModal).toBeHidden();
  await timer('reset', 90);
  await show({ scene: 'champion', competitionId: fifaId });
  await tvShot('tv-9-champion', 'صفحهٔ بزرگ: قهرمان فیفا', 2500);
  await show({ scene: 'predictors' });
  await tvShot('tv-9-predictors', 'صفحهٔ بزرگ: «بهترین پیش‌بین‌ها»');
  view = await current(R);
  expect.soft(view.competitions.find((c) => c.id === fifaId)!.champion, 'FIFA has a champion').toBeTruthy();
  expect.soft(view.predictions.leaders.length > 0, 'there are best predictors').toBe(true);

  // 10. 16:35 The pantomime final, then the champion with the team's photo.
  await at('1405/09/30 16:35');
  await show({ scene: 'match', competitionId: pantoId, matchId: pFinal.id });
  await ok(await R.post(`/api/event_matches/${pFinal.id}/live`, { data: { scoreA: 12, scoreB: 8 } }));
  await tvShot('tv-10-panto-final', 'بخش ۱۰ (۱۶:۳۵): فینال پانتومیم');
  await ok(await R.post(`/api/event_matches/${pFinal.id}/result`, { data: { scoreA: 12, scoreB: 8 } }));
  await show({ scene: 'champion', competitionId: pantoId });
  await tvShot('tv-10-champion', 'صفحهٔ بزرگ: گروه قهرمان با عکس گروهش', 2500);

  // 11. 16:47 «این بچه کیه؟»: four photos.
  await at('1405/09/30 16:47');
  view = await current(R);
  const kidPhotos = view.kid.photos.slice(0, 4);
  for (const [i, photo] of kidPhotos.entries()) {
    await ok(await R.post(`/api/event_kid_photos/${photo.id}/show`));
    const cur = (await current(P.tara.api)).kid.current!;
    for (const [k, u] of ['tara', 'arash', 'sina', 'omid', 'shirin', 'kaveh', 'farhad', 'nima'].entries()) {
      const pickId = k % 2 === 0 ? photo.employeeId : cur.options[(k + i) % cur.options.length];
      if (u !== Object.values(P).find((x) => x.id === photo.employeeId)?.username) await P[u].api.put(`/api/event_kid_photos/${photo.id}/guess`, { data: { pick: pickId } });
    }
    if (i === 0) {
      await tvShot('tv-11-kid', 'بخش ۱۱ (۱۶:۴۷): «این بچه کیه؟» روی صفحهٔ بزرگ', 2000);
      await sara.reload();
      await expect(sara.locator('#event-kid-guess')).toBeVisible();
      await shot(sara.locator('#event-kid-guess'), 'phone-11-kid-guess', 'گوشی همکار: انتخاب یکی از چهار اسم');
      await remote.reload();
      await tab(remote, 'ریموت صفحهٔ بزرگ');
      const kidRemote = remote.locator('section', { has: remote.getByRole('heading', { name: /این بچه کیه/ }) }).last();
      await kidRemote.scrollIntoViewIfNeeded();
      await remoteShot('remote-11-kid', 'مسئول ریموت: «روی صفحه» و «بگو کیست» برای هر عکس', kidRemote);
    }
    await ok(await R.post(`/api/event_kid_photos/${photo.id}/reveal`));
    if (i === 0) await tvShot('tv-11-kid-reveal', 'صفحهٔ بزرگ: صاحب عکس و تعداد حدس‌های درست', 2000);
  }

  // 12. 16:54 The envelopes.
  await at('1405/09/30 16:54');
  view = await current(R);
  const tieAward = view.awards.find((a) => a.tie.length > 0);
  if (tieAward) note(`«${tieAward.title}» waits for the head of the jury after a tie.`);
  await remote.reload();
  await tab(remote, 'ریموت صفحهٔ بزرگ');
  const envelopes = remote.locator('section', { has: remote.getByRole('heading', { name: 'پاکت‌های انتخاب‌ها' }) });
  await envelopes.scrollIntoViewIfNeeded();
  await remoteShot('remote-12-envelopes', 'مسئول ریموت یا مجری: «پاکت روی صفحه» و «باز کردن پاکت» برای هر بخش', envelopes);
  for (const [i, a] of view.awards.entries()) {
    await envelopes.locator('li', { hasText: a.title }).getByRole('button', { name: /پاکت روی صفحه|روی صفحه است/ }).click();
    if (i === 0) await tvShot('tv-12-envelope-sealed', 'بخش ۱۲ (۱۶:۵۴): پاکت بسته با نام سه نامزد', 2000);
    await envelopes.locator('li', { hasText: a.title }).getByRole('button', { name: 'باز کردن پاکت' }).click();
    if (i === 0) await tvShot('tv-12-envelope-open', 'صفحهٔ بزرگ: پاکت باز شد و برنده اعلام شد', 5000);
    else await remote.waitForTimeout(1200);
  }
  view = await current(P.sara.api);
  expect.soft(view.awards.filter((a) => a.stage === 'revealed').length, 'four envelopes opened').toBe(4);

  // 13. 17:03 The wheel, two prizes, then the group photo.
  await at('1405/09/30 17:03');
  const wheelRemote = remote.getByRole('region', { name: /گردونهٔ شانس/ });
  await wheelRemote.scrollIntoViewIfNeeded();
  await wheelRemote.getByLabel(/جایزه/).fill('کارت هدیهٔ کتاب');
  await remoteShot('remote-13-wheel', 'مسئول ریموت: نام جایزه و «بچرخان»', wheelRemote);
  await wheelRemote.getByRole('button', { name: /بچرخان|چرخاندن/ }).click();
  await tvShot('tv-13-wheel-spinning', 'بخش ۱۳ (۱۷:۰۳): گردونهٔ شانس می‌چرخد', 1500);
  await tvShot('tv-13-wheel-winner', 'صفحهٔ بزرگ: برندهٔ گردونه', 7500);
  await ok(await R.post(`/api/special_events/${ev}/wheel/spin`, { data: { prize: 'یک جعبه گز' } }));
  await tv.waitForTimeout(8000);
  view = await current(R);
  expect.soft(view.wheel.spins.length, 'two prizes').toBe(2);
  const organizerWon = view.wheel.spins.some((x) => view.event.organizerIds.includes(x.winnerId) || view.event.juryIds.includes(x.winnerId));
  expect.soft(organizerWon, 'organizers and jurors are not in the wheel').toBe(false);
  await show({ scene: 'teams' });
  await tvShot('tv-13-teams', 'پایان: «عکس گروه‌ها» هنگام عکس دسته‌جمعی', 2500);
  if (stop('night')) return;

  // ══════════ 9. 1 Dey: the memories and the closing news ══════════
  await at('1405/10/01 09:00');
  await negar.reload();
  await tab(negar, 'میز برگزارکننده');
  await negar.getByRole('button', { name: 'ساختن پیش‌نویس خبر پایانی' }).click();
  await expect(negar.getByRole('button', { name: 'به‌روز کردن پیش‌نویس' })).toBeVisible();
  await shot(negar.getByRole('button', { name: 'به‌روز کردن پیش‌نویس' }).locator('xpath=ancestor::section[1]'), 'org-closing-news', 'برگزارکننده (۱ دی): پیش‌نویس «خبر پایانی» با یک دکمه');
  await sara.reload();
  await sara.waitForTimeout(1200);
  await shot(sara, 'phone-memories', 'گوشی همکار (۱ و ۲ دی): صفحهٔ یادگاری با قهرمان‌ها');
  view = await current(P.sara.api);
  expect.soft(view.event.phase).toBe('memories');
  await at('1405/10/03 09:00');
  view = await current(P.negar.api);
  expect.soft(view.event.phase, 'off the menu after 2 Dey').toBe('ended');

  writeFileSync(`${DIR}/findings.json`, JSON.stringify({ findings, shots }, null, 2));
  void adminId;
  void colleagues;
});
