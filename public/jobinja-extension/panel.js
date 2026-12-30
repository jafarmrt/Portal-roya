// The small box the extension adds to the page of an ad's applicants: which staffing request, how many are new,
// and the button that sends them. It lives in a shadow root, so the page's styles and its own never mix.
(() => {
  const J = globalThis.RoyaJobinja;
  const post = J.postOf(location.href);
  if (!post) return;

  const RUN = 'roya-jobinja-run';
  /** A pause between applicants, so the panel is used at about a quick person's pace. */
  const PAUSE_MS = 1000;
  const fa = (n) => Number(n).toLocaleString('fa-IR', { useGrouping: false });

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  };

  const host = el('div', { id: 'roya-jobinja' });
  const root = host.attachShadow({ mode: 'open' });
  const style = el('style', {
    textContent: `
      :host { all: initial; }
      .box { position: fixed; bottom: 16px; left: 16px; z-index: 2147483000; width: 300px; box-sizing: border-box; padding: 14px; direction: rtl;
        background: #fff; color: #1c2430; border: 1px solid #d6dbe3; border-top: 3px solid #E30613; border-radius: 12px; box-shadow: 0 8px 28px rgba(20,30,50,.18);
        font: 13px/1.8 Vazirmatn, IRANSansX, IRANSans, Tahoma, sans-serif; }
      .head { display: flex; justify-content: space-between; align-items: center; font-weight: 700; }
      .head button { all: unset; cursor: pointer; padding: 0 8px; font-size: 16px; }
      .head button:focus-visible, button:focus-visible, select:focus-visible, a:focus-visible { outline: 2px solid #1f4e8c; outline-offset: 2px; }
      label { display: block; margin-top: 8px; }
      select { width: 100%; box-sizing: border-box; margin-top: 2px; padding: 7px; font: inherit; border: 1px solid #b9c1cd; border-radius: 8px; background: #fff; color: inherit; }
      .check { display: flex; gap: 6px; align-items: center; }
      .go { width: 100%; margin-top: 10px; padding: 9px; font: inherit; font-weight: 700; color: #fff; background: #1f3a5f; border: 0; border-radius: 8px; cursor: pointer; }
      .go:disabled { background: #9aa5b4; cursor: default; }
      p { margin: 6px 0 0; } .soft { color: #56616f; font-size: 12px; } .bad { color: #a3101b; } .good { color: #17693a; font-weight: 700; }
      ul { margin: 4px 0 0; padding: 0 16px 0 0; max-height: 110px; overflow: auto; font-size: 12px; }
      a { color: #1f4e8c; }`,
  });
  const body = el('div');
  const fold = el('button', { type: 'button', ariaLabel: 'جمع کردن کادر پرتال', textContent: '−' });
  fold.addEventListener('click', () => {
    body.hidden = !body.hidden;
    fold.textContent = body.hidden ? '+' : '−';
    fold.ariaLabel = body.hidden ? 'باز کردن کادر پرتال' : 'جمع کردن کادر پرتال';
  });
  const frame = el('section', { className: 'box', ariaLabel: 'ارسال به پرتال رویا' }, el('div', { className: 'head' }, el('span', { textContent: 'ارسال به پرتال رویا' }), fold), body);
  root.append(style, frame);
  document.documentElement.append(host);

  async function ask(message) {
    let answer;
    try {
      answer = await chrome.runtime.sendMessage(message);
    } catch {
      // The extension was updated or removed while this page was open.
      throw Object.assign(new Error('افزونه تازه شده است. این صفحه را دوباره باز کنید.'), { code: 'stale' });
    }
    if (!answer) throw Object.assign(new Error('افزونه پاسخ نداد. صفحه را دوباره باز کنید.'), { code: 'stale' });
    if (answer.error) throw Object.assign(new Error(answer.error), { code: answer.code, portal: answer.portal });
    return { ...answer.data, portal: answer.portal };
  }

  const show = (...nodes) => body.replaceChildren(...nodes.filter(Boolean));
  const portalLink = (url, text) => el('a', { href: url, target: '_blank', rel: 'noopener', textContent: text });

  // ---- A run that goes on over the next pages, kept for this tab only ----
  const newRun = (requestId, allPages) => ({ post, requestId, allPages, sent: 0, known: 0, failed: [], at: Date.now() });
  const saveRun = (run) => sessionStorage.setItem(RUN, JSON.stringify({ ...run, at: Date.now() }));
  const clearRun = () => sessionStorage.removeItem(RUN);
  function goingOn() {
    try {
      const run = JSON.parse(sessionStorage.getItem(RUN) || 'null');
      return run && run.post === post && Date.now() - run.at < 90_000 ? run : null;
    } catch {
      return null;
    }
  }

  function finished(run, state, stoppedBy) {
    clearRun();
    const again = el('button', { type: 'button', className: 'go', textContent: 'باشه' });
    again.addEventListener('click', start);
    show(
      el('p', { className: 'good', textContent: `${fa(run.sent)} رزومه به پرتال رفت.` }),
      run.known > 0 && el('p', { className: 'soft', textContent: `${fa(run.known)} نفر از آن‌ها از قبل در پرتال پرونده داشتند و رزومه به همان اضافه شد.` }),
      stoppedBy && el('p', { className: 'bad', role: 'alert', textContent: stoppedBy }),
      run.failed.length > 0 && el('p', { className: 'bad', textContent: `${fa(run.failed.length)} نفر فرستاده نشد:` }),
      run.failed.length > 0 && el('ul', {}, ...run.failed.map((f) => el('li', { textContent: `${f.name}: ${f.why}` }))),
      el('p', {}, portalLink(`${state.portal}/#recruitment/${run.requestId}`, 'دیدن متقاضیان در پرتال')),
      again,
    );
  }

  /** What stops the whole run, not one applicant: every next one would fail the same way. */
  const STOPS = ['login', 'offline', 'off', 'permission', 'stale'];

  async function work(run, state) {
    let stopped = false;
    const line = el('p', { role: 'status' });
    const stop = el('button', { type: 'button', className: 'go', textContent: 'توقف' });
    stop.addEventListener('click', () => {
      stopped = true;
      stop.disabled = true;
      stop.textContent = 'بعد از همین نفر می‌ایستد…';
    });
    show(line, el('p', { className: 'soft', textContent: 'تا پایان کار این صفحه را نبندید و روی آن کلیک نکنید.' }), stop);

    const sent = new Set(state.sent);
    const skip = new Set(run.failed.map((f) => f.id));
    const list = J.rows().filter((r) => !sent.has(r.id) && !skip.has(r.id));
    for (const [i, row] of list.entries()) {
      if (stopped) break;
      line.textContent = `${fa(i + 1)} از ${fa(list.length)}: ${row.name}`;
      try {
        const applicant = await J.applicant(row.id);
        const answer = await ask({ type: 'send', requestId: run.requestId, post, applicantId: row.id, applicant: { ...applicant, name: row.name || applicant.name } });
        if (answer.result !== 'already') run.sent++;
        if (answer.result === 'existing' || answer.result === 'duplicate') run.known++;
      } catch (err) {
        if (STOPS.includes(err.code)) return finished(run, state, err.message);
        run.failed.push({ id: row.id, name: row.name, why: err.message });
      }
      saveRun(run);
      await J.wait(PAUSE_MS);
    }
    if (stopped || !run.allPages) return finished(run, state);

    // Under a filter by status, those just opened leave the list and others take their place: the same page again.
    const url = new URL(location.href);
    const shifts = [...url.searchParams.keys()].some((key) => key.startsWith('statuses'));
    if (shifts && list.length > 0) {
      saveRun(run);
      location.reload();
    } else if (J.hasNextPage()) {
      saveRun(run);
      url.searchParams.set('page', String(Number(url.searchParams.get('page') || 1) + 1));
      location.assign(url);
    } else finished(run, state);
  }

  function choose(state) {
    const rows = J.rows();
    const fresh = rows.filter((r) => !state.sent.includes(r.id)).length;
    const more = J.hasNextPage();
    const update = state.installed !== state.version && el('p', { className: 'soft', textContent: 'نسخهٔ تازه‌ای از این افزونه در پرتال هست؛ آن را از صفحهٔ متقاضیان دوباره بگیرید.' });
    if (rows.length === 0) return show(el('p', { textContent: 'در این صفحه متقاضی‌ای پیدا نشد.' }), el('p', { className: 'soft', textContent: 'اگر فهرست متقاضیان را می‌بینید، جابینجا صفحه‌اش را عوض کرده و افزونه باید اصلاح شود.' }), update);
    if (state.requests.length === 0) return show(el('p', { textContent: 'هیچ درخواست نیروی تأییدشدهٔ بازی در پرتال نیست.' }), update);

    const select = el('select', {}, el('option', { value: '', textContent: 'انتخاب کنید…' }), ...state.requests.map((r) => el('option', { value: r.id, textContent: `${r.jobTitle}، ${r.department} (${r.number})` })));
    select.value = state.lastRequestId || '';
    const all = el('input', { type: 'checkbox' });
    const go = el('button', { type: 'button', className: 'go' });
    const label = () => {
      go.textContent = all.checked ? 'ارسال همهٔ رزومه‌های تازه' : fresh > 0 ? `ارسال ${fa(fresh)} رزومهٔ تازهٔ این صفحه` : 'همه فرستاده شده‌اند';
      go.disabled = !select.value || (fresh === 0 && !all.checked);
    };
    select.addEventListener('change', label);
    all.addEventListener('change', label);
    go.addEventListener('click', () => {
      const run = newRun(select.value, all.checked);
      saveRun(run);
      void work(run, state);
    });
    label();
    show(
      el('p', { textContent: `${fa(rows.length)} متقاضی در این صفحه؛ ${fa(fresh)} نفر هنوز در پرتال نیست.` }),
      el('label', {}, 'درخواست نیرو در پرتال', select),
      more && el('label', { className: 'check' }, all, 'صفحه‌های بعد را هم بفرست'),
      go,
      el('p', { className: 'soft', textContent: 'هر رزومه‌ای که فرستاده شود در جابینجا «دیده‌شده» می‌خورد. اگر فهرست را فیلتر کنید، فقط همان‌ها می‌روند.' }),
      update,
    );
  }

  async function start() {
    show(el('p', { role: 'status', textContent: 'در حال پرسیدن از پرتال…' }));
    try {
      const state = await ask({ type: 'state', post });
      const run = goingOn();
      if (run && state.requests.some((r) => r.id === run.requestId)) await work(run, state);
      else choose(state);
    } catch (err) {
      const again = el('button', { type: 'button', className: 'go', textContent: 'دوباره' });
      again.addEventListener('click', start);
      show(el('p', { className: 'bad', role: 'alert', textContent: err.message }), err.portal && el('p', {}, portalLink(err.portal, 'باز کردن پرتال')), err.code !== 'stale' && again);
    }
  }
  void start();
})();
