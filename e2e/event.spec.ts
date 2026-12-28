import { expect, test } from '@playwright/test';
import moment from 'moment-jalaali';
import { suggestedDates } from '../shared/specialEvents';

// «رویداد ویژه»: the administrator builds a draft event (only managers, organizers and jurors see a
// draft, so the other tests are not affected), adds a competition, signs up himself and a colleague,
// draws and publishes the bracket, enters the final's result, and drives a big screen paired by code.
test.describe('special event', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });
  // The second test uses the draft event the first one builds.
  test.describe.configure({ mode: 'serial' });

  test('a competition from signup to champion, shown on the big screen', async ({ page, browser }) => {
    // Two whole competitions, a paired big screen and the celebrations it waits for: 23 to 29 seconds on
    // the CI runner, which is too close to the usual 30.
    test.setTimeout(60_000);
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/#event');
    await expect(page.getByRole('heading', { name: 'رویداد ویژهٔ تازه' })).toBeVisible();
    await page.getByRole('button', { name: 'ساختن پیش‌نویس' }).click();
    await expect(page.getByText('پیش‌نویس؛ همکاران هنوز نمی‌بینند')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'الان چه کنم؟' })).toBeVisible();

    // The administrator and Sara play every competition of these tests, so this event lets each colleague
    // into as many as there are (an event starts with one; the last test of this file is about that).
    const draft = (await (await page.request.get('/api/special_events/current')).json()) as { event: { id: string } };
    expect((await page.request.put(`/api/special_events/${draft.event.id}/limits`, { data: { competitionsPerPerson: 20 } })).ok()).toBe(true);
    // A new event starts on this year's Yalda night. These tests are about the weeks before it, whatever the
    // day they run on: from the day after Yalda, signing up and suggesting songs would already be over.
    const programDate = moment().add(30, 'days').format('jYYYY/jMM/jDD');
    expect((await page.request.patch(`/api/special_events/${draft.event.id}`, { data: { programDate, ...suggestedDates(programDate) } })).ok()).toBe(true);
    await page.reload();

    // A competition from the form.
    await page.getByRole('button', { name: 'مسابقهٔ تازه' }).click();
    const form = page.getByRole('dialog', { name: 'مسابقهٔ تازه' });
    await form.getByLabel('نام مسابقه').fill('پینگ‌پنگ');
    await form.getByRole('button', { name: 'ذخیره' }).click();
    await expect(form).toBeHidden();
    const card = page.locator('article', { has: page.getByRole('heading', { name: 'پینگ‌پنگ' }) });

    // He signs up, then signs up Sara for her.
    await card.getByRole('button', { name: 'ثبت‌نام می‌کنم' }).click();
    await expect(card.getByText('شما ثبت‌نام کرده‌اید')).toBeVisible();
    await card.getByRole('button', { name: /به‌جای دیگران/ }).click();
    const others = page.getByRole('dialog', { name: /ثبت‌نام همکار/ });
    await others.getByLabel(/همکار/).fill('سارا');
    await others.getByRole('button', { name: /سارا احمدی/ }).click();
    await others.getByRole('button', { name: 'ثبت‌نام', exact: true }).click();
    await expect(others).toBeHidden();
    await expect(card).toContainText('۲ از ۸ نفر');

    // The organizer's desk: draw, publish, and the final waits for its result.
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    await page.getByRole('button', { name: 'قرعه‌کشی' }).click();
    await page.getByRole('button', { name: 'انتشار جدول' }).click();
    await expect(page.getByText('جدول منتشر شده')).toBeVisible();

    // A big screen in the hall: no account, a code, paired from the remote.
    const tv = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });
    const screen = await tv.newPage();
    await screen.goto('/#screen');
    const code = page.getByLabel('کد صفحهٔ بزرگ');
    const shown = screen.getByText(/^[۰-۹]{4}$/);
    await expect(shown).toBeVisible();
    const digits = (await shown.innerText()).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await code.fill(digits);
    await page.getByRole('button', { name: 'وصل کن' }).click();
    await expect(screen.getByRole('heading', { name: /شب یلدا/ })).toBeVisible();

    // The final on stage: the score moves on the screen as the remote taps.
    await page.getByRole('button', { name: /^فینال/ }).click();
    await page.getByRole('button', { name: 'امتیاز طرف اول: یکی بیشتر' }).click();
    await expect(screen.getByText('۱', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'پایان بازی و ثبت نتیجه' }).click();
    const result = page.getByRole('dialog', { name: 'ثبت نتیجه' });
    await expect(result).toBeVisible();
    await result.getByRole('button', { name: 'پایان بازی و ثبت' }).click();
    await expect(result).toBeHidden();
    // The winner of the match on stage is celebrated on the screen, once.
    const fx = screen.getByTestId('stage-fx');
    await expect(fx).toHaveAttribute('data-last', 'match');
    await expect(fx).toHaveAttribute('data-fired', '1');

    await page.getByRole('button', { name: 'قهرمان', exact: true }).click();
    await expect(screen.getByText('قهرمان پینگ‌پنگ')).toBeVisible();
    // The champion comes on with the celebration; «جشن» on the remote plays another over the same scene.
    await expect(fx).toHaveAttribute('data-last', 'champion');
    await expect(fx).toHaveAttribute('data-fired', '2');
    await page.getByRole('button', { name: /آتش‌بازی/ }).click();
    await expect(fx).toHaveAttribute('data-last', 'fireworks');
    await expect(fx).toHaveAttribute('data-fired', '3');
    await expect(screen.getByText('قهرمان پینگ‌پنگ')).toBeVisible();
    // The organizers turn the effects off at their desk: the remote's «جشن» rests, and nothing more is played.
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    const effects = page.getByRole('region', { name: 'جلوه‌های صفحهٔ بزرگ' });
    await expect(effects.getByRole('button', { name: 'کامل', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await effects.getByLabel('مدت جشن برنده').fill('۲۰');
    await effects.getByRole('button', { name: 'ذخیره' }).click();
    await expect(page.getByText('مدت جشن ذخیره شد.')).toBeVisible();
    await effects.getByRole('button', { name: 'خاموش', exact: true }).click();
    await expect(effects.getByRole('button', { name: 'خاموش', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(effects.getByLabel('مدت جشن برنده')).toHaveValue('۲۰');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await expect(page.getByRole('button', { name: /کاغذرنگی/ })).toBeDisabled();
    await page.getByRole('button', { name: 'خوش‌آمد' }).click();
    await expect(screen.getByRole('heading', { name: /شب یلدا/ })).toBeVisible();
    await page.getByRole('button', { name: 'قهرمان', exact: true }).click();
    await expect(screen.getByText('قهرمان پینگ‌پنگ')).toBeVisible();
    await expect(fx).toHaveAttribute('data-fired', '3');
    // On again, calm this time, for the rest of the evening.
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    await effects.getByRole('button', { name: 'ملایم', exact: true }).click();
    await expect(effects.getByRole('button', { name: 'ملایم', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await expect(page.getByRole('button', { name: /کاغذرنگی/ })).toBeEnabled();
    // A dozen steps, a dozen «… ثبت شد.»: only the newest few stay, so none covers the page for good.
    await expect.poll(() => page.locator('.portal-toaster [role="status"]').count()).toBeLessThanOrEqual(3);
    await page.getByRole('tab', { name: 'مسابقه‌ها' }).click();
    await expect(card.getByText('قهرمان', { exact: true })).toBeVisible();

    // «انتخاب‌های یلدا»: a category, a nomination, the shortlist, the vote (organizers vote without a jury)
    // and the winner opened on stage.
    await page.getByRole('button', { name: 'بخش تازه' }).click();
    const awardForm = page.getByRole('dialog', { name: 'بخش تازهٔ انتخاب‌ها' });
    await awardForm.getByLabel('نام بخش').fill('خوش‌تیپ‌ترین');
    await awardForm.getByRole('button', { name: 'ذخیره' }).click();
    await expect(awardForm).toBeHidden();
    const award = page.getByRole('article', { name: 'خوش‌تیپ‌ترین' });
    await award.getByRole('button', { name: 'معرفی نامزد' }).click();
    const nominate = page.getByRole('dialog', { name: /خوش‌تیپ‌ترین/ });
    await nominate.getByLabel(/همکار/).fill('سارا');
    await nominate.getByRole('button', { name: /سارا احمدی/ }).click();
    await nominate.getByLabel(/یک جمله برای داوران/).fill('همیشه مرتب');
    await nominate.getByRole('button', { name: 'ثبت معرفی' }).click();
    await expect(award).toContainText('معرفی شما: سارا احمدی');
    // The organizers see who has been nominated so far, before any shortlist.
    const nominated = award.getByRole('group', { name: 'معرفی‌های خوش‌تیپ‌ترین' });
    await expect(nominated).toContainText('۱ معرفی برای ۱ همکار');
    await expect(nominated.getByRole('listitem')).toContainText('سارا احمدی');

    await page.getByRole('button', { name: 'ساختن فهرست نامزدها الان' }).click();
    await expect(award).toContainText('«همیشه مرتب»');
    await page.getByRole('button', { name: 'انتشار فهرست الان' }).click();
    await award.getByRole('button', { name: 'انتخاب' }).click();
    await expect(award.getByRole('button', { name: 'رأی من' })).toBeVisible();
    await page.getByRole('button', { name: 'بستن رأی‌گیری الان' }).click();
    await award.getByRole('button', { name: 'اعلام برنده' }).click();
    await expect(award).toContainText('برنده');
    await expect(award).toContainText('سارا احمدی');

    // «رتبه‌بندی» with the pantomime's word card: each performs alone; a shared first place is picked.
    await page.getByRole('button', { name: 'مسابقهٔ تازه' }).click();
    const rankForm = page.getByRole('dialog', { name: 'مسابقهٔ تازه' });
    await rankForm.getByLabel('نام مسابقه').fill('پانتومیم');
    await rankForm.getByRole('button', { name: 'رتبه‌بندی' }).click();
    await expect(rankForm.getByRole('button', { name: 'فقط فینال روی صحنه' })).toHaveCount(0);
    await rankForm.getByLabel(/کلمه‌های کارت/).fill('کرسی\nانار');
    await rankForm.getByRole('button', { name: 'ذخیره' }).click();
    await expect(rankForm).toBeHidden();
    const panto = page.locator('article', { has: page.getByRole('heading', { name: 'پانتومیم' }) });
    await expect(panto).toContainText('رتبه‌بندی (امتیاز بیشتر)');
    await panto.getByRole('button', { name: 'ثبت‌نام می‌کنم' }).click();
    await panto.getByRole('button', { name: /به‌جای دیگران/ }).click();
    const others2 = page.getByRole('dialog', { name: /ثبت‌نام همکار/ });
    await others2.getByLabel(/همکار/).fill('سارا');
    await others2.getByRole('button', { name: /سارا احمدی/ }).click();
    await others2.getByRole('button', { name: 'ثبت‌نام', exact: true }).click();
    await expect(others2).toBeHidden();

    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    const controls = page.locator('li', { has: page.getByText('پانتومیم', { exact: true }) });
    await controls.getByRole('button', { name: 'قرعه‌کشی' }).click();
    await controls.getByRole('button', { name: 'انتشار جدول' }).click();
    await expect(controls.getByText('جدول منتشر شده')).toBeVisible();

    // On the remote: the admin's turn on stage, a word on the phone, «حدس زدند» adds a point.
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await page.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').selectOption({ label: '🎮 پانتومیم' });
    await page.getByRole('button', { name: /مدیر سیستم/ }).click();
    const words = page.getByLabel('کارت کلمه');
    await words.getByRole('button', { name: 'کلمهٔ بعدی' }).click();
    await expect(words.getByText(/^(کرسی|انار)$/)).toBeVisible();
    await expect(words).toContainText('۱ کلمه مانده');
    await words.getByRole('button', { name: /حدس زدند/ }).click();
    await expect(words).toContainText('۰ کلمه مانده');
    // The act is over: its two words (one guessed, one on the card) go up on the big screen, then come off.
    await expect(screen.getByLabel('کلمه‌های این اجرا')).toHaveCount(0);
    await words.getByRole('button', { name: 'پایان اجرا: ۲ کلمه روی صفحه' }).click();
    const reveal = screen.getByLabel('کلمه‌های این اجرا');
    await expect(reveal).toContainText('کرسی');
    await expect(reveal).toContainText('انار');
    await expect(reveal).toContainText('۱ از ۲ کلمه حدس زده شد');
    if (process.env.SHOT) await screen.waitForTimeout(1000).then(() => screen.screenshot({ path: process.env.SHOT }));
    await words.getByRole('button', { name: 'برداشتن کلمه‌ها از صفحه' }).click();
    await expect(reveal).toBeHidden();
    await tv.close();
    await expect(words.getByRole('button', { name: 'برداشتن کلمه‌ها از صفحه' })).toBeHidden();
    await page.getByRole('button', { name: 'پایان اجرا و ثبت نتیجه' }).click();
    const perf = page.getByRole('dialog', { name: 'ثبت نتیجه' });
    await expect(perf.getByLabel('امتیاز به عدد')).toHaveValue('1');
    await perf.getByRole('button', { name: 'ثبت نتیجه' }).click();
    await expect(perf).toBeHidden();

    // Sara also scores 1: first place is shared, and the organizer (no jury) picks the champion.
    await page.getByRole('tab', { name: 'مسابقه‌ها' }).click();
    await panto.getByRole('button', { name: /سارا احمدی: ثبت یا اصلاح نتیجه/ }).click();
    const perf2 = page.getByRole('dialog', { name: 'ثبت نتیجه' });
    await perf2.getByLabel('امتیاز به عدد').fill('1');
    await perf2.getByRole('button', { name: 'ثبت نتیجه' }).click();
    await expect(perf2).toBeHidden();
    await expect(panto).toContainText('رتبهٔ اول مساوی شد');
    await panto.getByRole('button', { name: 'سارا احمدی', exact: true }).click();
    await expect(panto.getByText('قهرمان', { exact: true })).toBeVisible();
    await expect(panto).not.toContainText('رتبهٔ اول مساوی شد');
  });

  test('a points table: everyone against everyone, a draw counts', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/#event');
    await expect(page.getByRole('heading', { name: 'الان چه کنم؟' })).toBeVisible();
    await page.getByRole('button', { name: 'مسابقهٔ تازه' }).click();
    const form = page.getByRole('dialog', { name: 'مسابقهٔ تازه' });
    await form.getByLabel('نام مسابقه').fill('شطرنج');
    await form.getByRole('button', { name: 'جدول امتیازی' }).click();
    await expect(form.getByText(/همه با همه یک بار بازی می‌کنند/)).toBeVisible();
    await form.getByRole('button', { name: 'ذخیره' }).click();
    await expect(form).toBeHidden();
    const chess = page.locator('article', { has: page.getByRole('heading', { name: 'شطرنج' }) });
    await chess.getByRole('button', { name: 'ثبت‌نام می‌کنم' }).click();
    await chess.getByRole('button', { name: /به‌جای دیگران/ }).click();
    const others = page.getByRole('dialog', { name: /ثبت‌نام همکار/ });
    await others.getByLabel(/همکار/).fill('سارا');
    await others.getByRole('button', { name: /سارا احمدی/ }).click();
    await others.getByRole('button', { name: 'ثبت‌نام', exact: true }).click();
    await expect(others).toBeHidden();

    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    const controls = page.locator('li', { has: page.getByText('شطرنج', { exact: true }) });
    await controls.getByRole('button', { name: 'قرعه‌کشی' }).click();
    await controls.getByRole('button', { name: 'انتشار جدول' }).click();
    await page.getByRole('tab', { name: 'مسابقه‌ها' }).click();
    await expect(chess.getByRole('table', { name: /جدول امتیازی شطرنج/ })).toBeVisible();
    await chess.getByRole('button', { name: /همهٔ بازی‌ها/ }).click();
    await chess.getByRole('button', { name: 'دور ۱: ثبت یا اصلاح نتیجه' }).click();
    const result = page.getByRole('dialog', { name: 'ثبت نتیجه' });
    await expect(result).toContainText('مساوی؛ در جدول امتیازی هر طرف ۱ امتیاز می‌گیرد.');
    await result.getByRole('button', { name: 'پایان بازی و ثبت' }).click();
    await expect(result).toBeHidden();
    // Both on one point and level on everything: they share first place.
    const rows = chess.getByRole('table').getByRole('row');
    await expect(rows.nth(1)).toContainText('۱');
    await expect(chess).toContainText('رتبهٔ اول مساوی شد');
  });

  test('songs for the night and ideas for the program', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/#event');
    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    await page.getByLabel('نام آهنگ').fill('گل سنگم');
    await page.getByLabel('خواننده').fill('بنان');
    await page.getByRole('button', { name: 'پیشنهاد آهنگ' }).click();
    const songs = page.getByRole('list', { name: /فهرست آهنگ‌ها/ });
    await expect(songs).toContainText('گل سنگم');
    // The live list can show the song before the form has its answer and empties itself.
    await expect(page.getByLabel('نام آهنگ')).toHaveValue('');
    // The same song written another way is caught.
    await page.getByLabel('نام آهنگ').fill('گلِ‌سنگم');
    await page.getByLabel('خواننده').fill('بنان');
    await page.getByRole('button', { name: 'پیشنهاد آهنگ' }).click();
    await expect(page.getByText(/قبلاً پیشنهاد شده است/)).toBeVisible();
    await expect(songs.getByRole('listitem')).toHaveCount(1);

    await page.getByRole('button', { name: /خوراکی/ }).click();
    await page.getByLabel('ایدهٔ شما').fill('آش رشته برای همه');
    await page.getByRole('button', { name: 'ثبت ایده' }).click();
    await expect(page.getByText('آش رشته برای همه')).toBeVisible();
    await page.getByRole('button', { name: 'پاسخ برگزارکننده' }).click();
    await page.getByLabel('پاسخ به ایده').fill('از ساعت ۱۶');
    await page.getByRole('button', { name: 'انجام می‌دهیم' }).click();
    await expect(page.getByText(/انجام می‌دهیم: از ساعت ۱۶/)).toBeVisible();

    // The music lead puts it on the big screen as playing now.
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await page.getByRole('button', { name: 'پخش گل سنگم' }).click();
    const playing = page.getByRole('region', { name: 'در حال پخش' });
    await expect(playing).toContainText('🎵 گل سنگم');
    await playing.getByRole('button', { name: 'قطع' }).click();
    await expect(playing).toContainText('آهنگی روی صفحهٔ بزرگ نیست');

    // «تنظیم‌های رویداد»: the organizers change how many songs each colleague may suggest.
    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    await expect(page.getByText('هر نفر تا ۳ آهنگ؛')).toBeVisible();
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    const settings = page.getByRole('region', { name: 'تنظیم‌های رویداد' });
    await expect(settings.getByLabel('آهنگ پیشنهادی هر نفر')).toHaveValue('۳');
    await expect(settings.getByLabel('ایدهٔ هر نفر')).toHaveValue('۵');
    await expect(settings.getByRole('button', { name: 'ذخیرهٔ تنظیم‌ها' })).toBeDisabled();
    // A number out of range is turned down on the spot.
    await settings.getByLabel('آهنگ پیشنهادی هر نفر').fill('۰');
    await settings.getByRole('button', { name: 'ذخیرهٔ تنظیم‌ها' }).click();
    await expect(settings.getByRole('alert')).toContainText('«آهنگ پیشنهادی هر نفر» باید عددی از ۱ تا ۲۰ باشد.');
    await settings.getByLabel('آهنگ پیشنهادی هر نفر').fill('1');
    await settings.getByRole('button', { name: 'ذخیرهٔ تنظیم‌ها' }).click();
    await expect(page.getByText('تنظیم‌های رویداد ذخیره شد.')).toBeVisible();
    await expect(settings.getByLabel('آهنگ پیشنهادی هر نفر')).toHaveValue('۱');
    await expect(page.getByText('آهنگ پیشنهادی هر نفر: ۳ ← ۱')).toBeVisible();
    // With one song already suggested, the form gives way to a line that says why.
    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    await expect(page.getByText('هر نفر تا ۱ آهنگ؛')).toBeVisible();
    await expect(page.getByText('۱ آهنگ پیشنهاد داده‌اید و سقف هر نفر ۱ آهنگ است؛')).toBeVisible();
    await expect(page.getByLabel('نام آهنگ')).toBeHidden();
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    await page.getByRole('region', { name: 'تنظیم‌های رویداد' }).getByLabel('آهنگ پیشنهادی هر نفر').fill('۴');
    await page.getByRole('region', { name: 'تنظیم‌های رویداد' }).getByRole('button', { name: 'ذخیرهٔ تنظیم‌ها' }).click();
    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    await expect(page.getByText('هر نفر تا ۴ آهنگ؛')).toBeVisible();
    await expect(page.getByLabel('نام آهنگ')).toBeVisible();
  });
  test('«چند دانه؟»: turned on by the organizers, opened from the remote on the night', async ({ page }) => {
    await page.goto('/#event');
    const guess = page.locator('#event-guess');
    await guess.getByRole('button', { name: 'روشن کردن بازی' }).click();
    await expect(guess.getByRole('heading', { name: 'چند دانه؟' })).toBeVisible();
    await expect(guess).toContainText('انار روی میز چند دانه دارد؟');
    await expect(guess).toContainText('۰ نفر حدس زده‌اند');
    // Organizers set the game up, so they do not play it.
    await expect(guess).toContainText('برگزارکنندگان و داوران در این بازی شرکت نمی‌کنند.');

    // The answer waits for the program; in the rehearsal the night is one choice away.
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    const remote = page.getByRole('region', { name: 'چند دانه؟' });
    await expect(remote).toContainText('جواب بعد از شروع برنامه اعلام می‌شود');
    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('live');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await remote.getByLabel('جواب درست').fill('۶۱۲');
    await remote.getByRole('button', { name: 'اعلام جواب' }).click();
    await expect(remote).toContainText('جواب: ۶۱۲');
    await expect(page.getByRole('button', { name: 'چند دانه؟', pressed: true })).toBeVisible();
    await remote.getByRole('button', { name: 'پس گرفتن جواب' }).click();
    await expect(remote.getByLabel('جواب درست')).toBeVisible();
    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('');
  });
  test('the night: a schedule, a fal for oneself and one for the hall', async ({ page }) => {
    await page.goto('/#event');
    const schedule = page.locator('#event-schedule');
    await schedule.getByRole('button', { name: 'نوشتن برنامه' }).click();
    await schedule.getByRole('button', { name: 'بخش تازه' }).click();
    await schedule.getByLabel('ساعت بخش ۱').fill('۱۸:۰۰');
    await schedule.getByLabel('عنوان بخش ۱').fill('شام');
    await schedule.getByRole('button', { name: 'بخش تازه' }).click();
    await schedule.getByLabel('ساعت بخش ۲').fill('15:00');
    await schedule.getByLabel('عنوان بخش ۲').fill('خوش‌آمد');
    await schedule.getByRole('button', { name: 'ذخیرهٔ برنامه' }).click();
    // Kept in time order.
    await expect(schedule.getByRole('listitem').first()).toContainText('۱۵:۰۰خوش‌آمد');
    await expect(schedule.getByRole('listitem').nth(1)).toContainText('شام');

    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    const fal = page.getByRole('region', { name: 'فال حافظ' });
    await fal.getByRole('button', { name: 'نیت کردم، فال بگیر' }).click();
    await expect(fal.getByRole('button', { name: 'نیت کردم، فال بگیر' })).toBeHidden();
    await expect(fal).toContainText('۱ نفر فال گرفته‌اند');

    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await page.getByRole('button', { name: 'فال حافظ' }).click();
    await expect(page.getByRole('button', { name: 'فال حافظ', pressed: true })).toBeVisible();
    await page.getByRole('button', { name: 'برنامهٔ امشب' }).click();
    await expect(page.getByRole('button', { name: 'برنامهٔ امشب', pressed: true })).toBeVisible();

    // The timer: a minute and a half for a pantomime act, half a minute for a tie-break.
    await page.getByRole('button', { name: '۱٫۵ دقیقه', exact: true }).click();
    await expect(page.getByRole('button', { name: '۱٫۵ دقیقه', exact: true, pressed: true })).toBeVisible();
    await expect(page.getByText('۰۰:۰۱:۳۰', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '۳۰ ثانیه', exact: true }).click();
    await expect(page.getByText('۰۰:۰۰:۳۰', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '۲ دقیقه', exact: true }).click();
    await expect(page.getByRole('button', { name: '۲ دقیقه', exact: true, pressed: true })).toBeVisible();
    // Any other length is typed: 1 minute and 15 seconds.
    const custom = page.getByRole('form', { name: 'مدت دلخواه زمان‌سنج' });
    await expect(custom.getByLabel('دقیقه')).toHaveValue('۲');
    await custom.getByLabel('دقیقه').fill('۱');
    await custom.getByLabel('ثانیه').fill('15');
    await custom.getByRole('button', { name: 'تنظیم زمان‌سنج' }).click();
    await expect(page.getByText('۰۰:۰۱:۱۵', { exact: true })).toBeVisible();
    await expect(page.getByRole('form', { name: 'مدت دلخواه زمان‌سنج' })).toContainText('مدت فعلی ۱ دقیقه و ۱۵ ثانیه است');
    await expect(page.getByRole('button', { name: '۲ دقیقه', exact: true, pressed: true })).toBeHidden();
    // Too short a length is turned down and the timer stays.
    await page.getByRole('form', { name: 'مدت دلخواه زمان‌سنج' }).getByLabel('دقیقه').fill('0');
    await page.getByRole('form', { name: 'مدت دلخواه زمان‌سنج' }).getByLabel('ثانیه').fill('2');
    await page.getByRole('form', { name: 'مدت دلخواه زمان‌سنج' }).getByRole('button', { name: 'تنظیم زمان‌سنج' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'مدت زمان‌سنج باید بین ۵ ثانیه و ۶۰ دقیقه باشد.' })).toBeVisible();
    await expect(page.getByText('۰۰:۰۱:۱۵', { exact: true })).toBeVisible();
  });
  test('the quiz everyone answers: written at the desk, run from the remote', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/#event');
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    await page.getByRole('button', { name: 'نوشتن سؤال‌ها' }).click();
    await page.getByLabel('متن سؤال ۱').fill('بلندترین شب سال؟');
    await page.getByLabel('سؤال ۱، گزینهٔ الف').fill('یلدا');
    await page.getByLabel('سؤال ۱، گزینهٔ ب').fill('نوروز');
    await page.getByRole('button', { name: 'ذخیرهٔ سؤال‌ها' }).click();
    await expect(page.getByText(/^۱ سؤال ·/)).toBeVisible();

    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('live');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await page.getByRole('button', { name: 'شروع: سؤال اول' }).click();
    // On every phone, above everything: the question and its options.
    const card = page.locator('#event-quiz');
    await expect(card).toContainText('بلندترین شب سال؟');
    await expect(card).toContainText('برگزارکنندگان که سؤال‌ها را نوشته‌اند جواب نمی‌دهند.');
    await expect(page.getByRole('button', { name: 'سؤال مسابقهٔ همه', pressed: true })).toBeVisible();
    await page.getByRole('button', { name: 'نمایش جواب' }).click();
    await expect(page.getByText('جواب درست: یلدا')).toBeVisible();
    await expect(page.getByRole('button', { name: 'همهٔ سؤال‌ها پرسیده شد' })).toBeDisabled();

    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    await page.getByRole('button', { name: /از اول/ }).click();
    await expect(card).toBeHidden();
    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('');
  });
  test('Yalda wishes on the wall and the wheel turned from the remote', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/#event');
    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    const wishes = page.locator('#event-wishes');
    await wishes.getByLabel('آرزوی شما').fill('سالی پر از سلامتی برای همه');
    await wishes.getByRole('button', { name: 'ثبت آرزو' }).click();
    // An organizer's own goes straight on the wall.
    await expect(wishes.getByRole('listitem').filter({ hasText: 'روی دیوار' })).toBeVisible();
    await expect(wishes).toContainText('«سالی پر از سلامتی برای همه»');

    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('live');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    const remote = page.getByRole('region', { name: /گردونهٔ شانس/ });
    await remote.getByLabel('جایزهٔ این دور (اختیاری)').fill('یک جعبه گز');
    await remote.getByRole('button', { name: '🎡 بچرخان' }).click();
    await expect(page.getByRole('button', { name: 'گردونهٔ شانس', pressed: true })).toBeVisible();
    await expect(remote.getByRole('listitem')).toHaveCount(1);
    await expect(remote.getByRole('listitem')).toContainText('یک جعبه گز');
    await remote.getByRole('button', { name: 'نبود' }).click();
    await expect(remote.getByRole('button', { name: 'بود' })).toBeVisible();
    await page.getByRole('button', { name: 'آرزوهای یلدا' }).click();
    await expect(page.getByRole('button', { name: 'آرزوهای یلدا', pressed: true })).toBeVisible();

    await remote.getByRole('button', { name: 'از اول (بعد از تمرین)' }).click();
    await expect(remote.getByRole('listitem')).toHaveCount(0);
    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('');
  });
  test('«این بچه کیه؟» on the night, and the closing news draft', async ({ page }) => {
    // A 1×1 PNG stands in for a childhood photo.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await page.goto('/#event');
    await page.getByRole('tab', { name: 'فال، آرزو، آهنگ' }).click();
    const kid = page.locator('#event-kid');
    await kid.locator('input[type=file]').setInputFiles({ name: 'kid.png', mimeType: 'image/png', buffer: png });
    await expect(kid).toContainText('عکس شما رسیده');

    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('live');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    const remote = page.getByRole('region', { name: /این بچه کیه؟ ۱ عکس/ });
    await remote.getByRole('button', { name: 'روی صفحه' }).click();
    await expect(remote.getByRole('button', { name: 'روی صفحه است' })).toBeVisible();
    // On top of the page, for the phones: one's own photo is not guessed.
    const guess = page.locator('#event-kid-guess');
    await expect(guess).toContainText('این عکس خود شماست');
    await remote.getByRole('button', { name: 'بگو کیست' }).click();
    await expect(remote).toContainText('جواب اعلام شد');
    await expect(guess.getByRole('button', { name: /جواب درست/ })).toBeVisible();

    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    await page.getByRole('button', { name: 'ساختن پیش‌نویس خبر پایانی' }).click();
    await expect(page.getByRole('button', { name: 'به‌روز کردن پیش‌نویس' })).toBeVisible();
    await page.getByRole('button', { name: 'دیدن پیش‌نویس در اخبار' }).click();
    const article = page.getByRole('dialog');
    await expect(article.getByRole('heading', { name: /^گزارش / })).toBeVisible();
    await expect(article).toContainText('این بچه کیه؟');
    // The draft goes, so the news tests that count drafts start from none.
    const current = (await (await page.request.get('/api/special_events/current')).json()) as { event: { closingNewsId: string } };
    expect((await page.request.delete(`/api/news/${current.event.closingNewsId}`)).ok()).toBe(true);

    await page.goto('/#event');
    await page.getByRole('tab', { name: 'تنظیمات' }).click();
    await page.getByLabel('امتحان صفحه در مرحلهٔ').selectOption('');
  });

  test('«عکس گروه»: a team puts up its photo; the page and the big screen show it', async ({ page, browser }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    // A team competition and a team led by the administrator, straight through the API.
    const current = (await (await page.request.get('/api/special_events/current')).json()) as { event: { id: string } };
    const made = await page.request.post(`/api/special_events/${current.event.id}/competitions`, {
      data: { title: 'بهترین عکس گروهی', kind: 'team', teamMin: 1, teamMax: 4, capacity: 6, scoring: 'points', tieRule: 'organizer', stagePolicy: 'all', format: 'ranking', rankBy: 'high' },
    });
    expect(made.ok()).toBe(true);
    const competitions = ((await made.json()) as { competitions: { id: string; title: string }[] }).competitions;
    const competitionId = competitions.find((c) => c.title === 'بهترین عکس گروهی')!.id;
    expect((await page.request.post(`/api/event_competitions/${competitionId}/entries`, { data: { name: 'انارها', image: 'emoji:🍎' } })).ok()).toBe(true);

    await page.goto('/#event');
    const card = page.locator('article', { has: page.getByRole('heading', { name: 'بهترین عکس گروهی' }) });
    await expect(card).toContainText('یک عکس دسته‌جمعی از تیم بگیرید');
    // Nothing in the gallery yet: it only invites.
    const gallery = page.locator('#event-team-photos');
    await expect(gallery).toContainText('هنوز گروهی عکس نگذاشته است');

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await card.locator('input[type=file]').first().setInputFiles({ name: 'team.png', mimeType: 'image/png', buffer: png });
    await expect(card.getByRole('button', { name: 'عوض کردن عکس گروه' })).toBeVisible();
    await expect(gallery).toContainText('۱ گروه عکس گذاشته‌اند');
    // The photo opens large, with the team's name over it.
    await gallery.getByRole('button', { name: 'بزرگ دیدن عکس گروه انارها' }).click();
    const viewer = page.getByRole('dialog', { name: 'انارها' });
    await expect(viewer.getByRole('img', { name: 'عکس گروه انارها' })).toBeVisible();
    await viewer.getByRole('button', { name: 'بستن' }).click();
    await expect(viewer).toBeHidden();

    // The big screen has no account; it shows the photo through its own address.
    const tv = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });
    const screen = await tv.newPage();
    await screen.goto('/#screen');
    const shown = screen.getByText(/^[۰-۹]{4}$/);
    await expect(shown).toBeVisible();
    const digits = (await shown.innerText()).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await page.getByLabel('کد صفحهٔ بزرگ').fill(digits);
    await page.getByRole('button', { name: 'وصل کن' }).click();
    await page.getByRole('button', { name: 'عکس گروه‌ها', exact: true }).click();
    await expect(page.getByRole('button', { name: 'عکس گروه‌ها', pressed: true })).toBeVisible();
    await expect(screen.getByText('انارها', { exact: true })).toBeVisible();
    const picture = screen.locator('img[src^="/api/event_screen/file/"]');
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await page.getByRole('button', { name: 'خوش‌آمد', exact: true }).click();
    await tv.close();

    // The team takes its photo down; the competition goes, so the other tests find the page as it was.
    await page.getByRole('tab', { name: 'مسابقه‌ها' }).click();
    await card.getByRole('button', { name: 'برداشتن', exact: true }).click();
    await expect(card).toContainText('یک عکس دسته‌جمعی از تیم بگیرید');
    expect((await page.request.delete(`/api/event_competitions/${competitionId}`)).ok()).toBe(true);
  });

  test('«همه با هم روی صحنه» and «آهنگ‌های شما»: four play at once; the songs fill the big screen', async ({ page, browser }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    // A ranking with two players, drawn, straight through the API: the administrator and Sara.
    const current = (await (await page.request.get('/api/special_events/current')).json()) as { event: { id: string } };
    const made = await page.request.post(`/api/special_events/${current.event.id}/competitions`, {
      data: { title: 'چوب و انار', kind: 'individual', capacity: 4, scoring: 'points', tieRule: 'organizer', stagePolicy: 'all', format: 'ranking', rankBy: 'high' },
    });
    expect(made.ok()).toBe(true);
    const competitionId = ((await made.json()) as { competitions: { id: string; title: string }[] }).competitions.find((c) => c.title === 'چوب و انار')!.id;
    const people = (await (await page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const sara = people.find((p) => p.username === 'sara')!;
    expect((await page.request.post(`/api/event_competitions/${competitionId}/entries`, { data: {} })).ok()).toBe(true);
    expect((await page.request.post(`/api/event_competitions/${competitionId}/entries`, { data: { memberIds: [sara.id], forOthers: true } })).ok()).toBe(true);
    expect((await page.request.post(`/api/event_competitions/${competitionId}/draw`)).ok()).toBe(true);
    expect((await page.request.post(`/api/event_competitions/${competitionId}/publish`)).ok()).toBe(true);

    const tv = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });
    const screen = await tv.newPage();
    await screen.goto('/#screen');
    const shown = screen.getByText(/^[۰-۹]{4}$/);
    await expect(shown).toBeVisible();
    const digits = (await shown.innerText()).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    await page.goto('/#event');
    await page.getByRole('tab', { name: 'ریموت صفحهٔ بزرگ' }).click();
    await page.getByLabel('کد صفحهٔ بزرگ').fill(digits);
    await page.getByRole('button', { name: 'وصل کن' }).click();

    // Both players side by side, each with a counter of their own.
    await page.getByLabel('مسابقه (برای جدول، بازی و قهرمان)').selectOption(competitionId);
    await page.getByRole('button', { name: 'همه با هم روی صحنه' }).click();
    await expect(page.getByRole('button', { name: 'همه با هم روی صحنه', pressed: true })).toBeVisible();
    await expect(screen.getByText(/چوب و انار · همه با هم/)).toBeVisible();
    const panel = page.getByLabel('همه با هم روی صحنه', { exact: true }).filter({ hasText: 'همه هم‌زمان بازی می‌کنند' });
    const more = panel.getByRole('button', { name: /یکی بیشتر$/ });
    await expect(more).toHaveCount(2);
    for (let i = 0; i < 3; i++) await more.first().click();
    await more.last().click();
    await expect(screen.getByText('۳', { exact: true })).toBeVisible();
    await expect(screen.getByText('۱', { exact: true })).toBeVisible();

    // One tap enters both results; the screen gives the medals.
    await panel.getByRole('button', { name: 'پایان بازی و ثبت همهٔ نتیجه‌ها' }).click();
    await expect(panel).toContainText('نتیجهٔ همه ثبت شد');
    await expect(screen.getByLabel('رتبهٔ ۱')).toBeVisible();
    await expect(screen.getByLabel('رتبهٔ ۲')).toBeVisible();

    // The music segment: the song playing now fills the screen, with who suggested it.
    const music = page.getByRole('region', { name: 'در حال پخش' });
    await music.getByRole('button', { name: 'تمام‌صفحه روی صفحهٔ بزرگ' }).click();
    await expect(music.getByRole('button', { name: 'تمام‌صفحه روی صفحهٔ بزرگ', pressed: true })).toBeVisible();
    await expect(screen.getByText('آهنگ‌های شما')).toBeVisible();
    await music.getByRole('button', { name: 'پخش گل سنگم' }).click();
    await expect(screen.getByRole('heading', { name: 'گل سنگم' })).toBeVisible();
    await expect(screen.getByText('در حال پخش', { exact: true })).toBeVisible();
    // The thin strip at the bottom would say the same twice.
    await expect(screen.getByLabel('در حال پخش')).toHaveCount(0);
    await music.getByRole('button', { name: 'قطع' }).click();

    await page.getByRole('button', { name: 'خوش‌آمد', exact: true }).click();
    await tv.close();
    expect((await page.request.delete(`/api/event_competitions/${competitionId}`)).ok()).toBe(true);
  });

  test('«هر نفر فقط در یک مسابقه»: the card says why, and the organizers change the number', async ({ page }) => {
    const current = (await (await page.request.get('/api/special_events/current')).json()) as { event: { id: string } };
    expect((await page.request.put(`/api/special_events/${current.event.id}/limits`, { data: { competitionsPerPerson: 1 } })).ok()).toBe(true);
    const made = await page.request.post(`/api/special_events/${current.event.id}/competitions`, {
      data: { title: 'دارت', kind: 'individual', capacity: 4, scoring: 'points', tieRule: 'organizer', stagePolicy: 'all' },
    });
    expect(made.ok()).toBe(true);

    // He already plays other competitions of this event: no signup button, and the reason instead.
    await page.goto('/#event');
    const darts = page.locator('article', { has: page.getByRole('heading', { name: 'دارت' }) });
    await expect(darts.getByText(/ثبت‌نام کرده‌اید و هر نفر فقط در یک مسابقه شرکت می‌کند/)).toBeVisible();
    await expect(darts.getByText(/شما در «پینگ‌پنگ»/)).toBeVisible();
    await expect(darts.getByRole('button', { name: 'ثبت‌نام می‌کنم' })).toHaveCount(0);

    // «تنظیم‌های رویداد»: the organizers raise «مسابقهٔ هر نفر», and the button is back.
    await page.getByRole('tab', { name: 'میز برگزارکننده' }).click();
    const settings = page.getByRole('region', { name: 'تنظیم‌های رویداد' });
    await expect(settings.getByLabel('مسابقهٔ هر نفر')).toHaveValue('۱');
    await settings.getByLabel('مسابقهٔ هر نفر').fill('۲۰');
    await settings.getByRole('button', { name: 'ذخیرهٔ تنظیم‌ها' }).click();
    await expect(page.getByText('مسابقهٔ هر نفر: ۱ ← ۲۰').first()).toBeVisible();
    await page.getByRole('tab', { name: 'مسابقه‌ها' }).click();
    await darts.getByRole('button', { name: 'ثبت‌نام می‌کنم' }).click();
    await expect(darts.getByText('شما ثبت‌نام کرده‌اید')).toBeVisible();
  });
});
