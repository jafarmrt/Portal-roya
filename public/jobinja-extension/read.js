// Everything the extension knows about the pages of Jobinja's employer panel is in this file, so when Jobinja
// changes its panel this is the only one to correct. It opens an applicant the way a person does, by pressing
// their row, and changes nothing: no star, note, status or rejection.
// The panel's structure was learned from jobinja-employer-mcp by saeedsepehr (MIT licence).
(() => {
  const DIGITS = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
  const latin = (s) => (s || '').replace(/[۰-۹٠-٩]/g, (d) => String(DIGITS.indexOf(d) % 10));
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const number = (s) => Number(latin(s).replace(/\D/g, ''));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Personal details the portal does not ask for; they never leave Jobinja. */
  const PRIVATE = ['جنسیت', 'سال تولد', 'تاریخ تولد', 'سن', 'وضعیت تاهل', 'وضعیت تأهل', 'آدرس ایمیل', 'ایمیل', 'شماره موبایل', 'شماره تماس', 'آدرس محل سکونت', 'آدرس'];

  /** The ad whose applicants this page lists (/company/posts/tMEO), or null on any other page. */
  function postOf(url) {
    const match = /^\/[^/]+\/posts\/([A-Za-z0-9]+)\/?$/.exec(new URL(url).pathname);
    return match ? match[1] : null;
  }

  function rows() {
    return [...document.querySelectorAll('tr[data-candidate-box-url]')].map((row) => {
      const lines = (row.querySelector('a[name=title]')?.innerText || '').split('\n').map(clean).filter(Boolean);
      return { id: row.dataset.candidateBoxUrl.split(/[?#]/)[0].split('/').filter(Boolean).pop(), name: lines[0] || '' };
    });
  }

  /** «۱ - ۲۵ از ۸۳ متقاضی»: whether another page follows this one. */
  function hasNextPage() {
    const range = /([۰-۹\d,٬،]+)\s*-\s*([۰-۹\d,٬،]+)\s*از\s*([۰-۹\d,٬،]+)\s*متقاضی/.exec(document.body.innerText);
    return range ? number(range[2]) < number(range[3]) : false;
  }

  const box = (id) => document.querySelector(`.modal-content[data-endpoint$="/applicants/${CSS.escape(id)}"]`);

  /** Opens the applicant's box and waits until Jobinja has filled it. */
  async function open(id) {
    const row = [...document.querySelectorAll('tr[data-candidate-box-url]')].find((r) => r.dataset.candidateBoxUrl.split(/[?#]/)[0].endsWith(`/applicants/${id}`));
    const link = row?.querySelector('a[name=title]');
    if (!link) throw new Error('ردیف این متقاضی در صفحه پیدا نشد.');
    link.click();
    for (let waited = 0; waited < 25_000; waited += 200) {
      if (box(id)?.querySelector('.candidate-box-side') && box(id).querySelector('.candidate-box-cv')) return box(id);
      await wait(200);
    }
    throw new Error('جابینجا پروندهٔ این متقاضی را باز نکرد.');
  }

  function details(content) {
    const cv = content.querySelector('.candidate-box-cv');
    const texts = [...cv.querySelectorAll('span, a')].filter((e) => !e.children.length).map((e) => clean(e.innerText)).filter(Boolean);
    const mobile = texts.map(latin).find((s) => /^\+?[\d\s()-]{10,18}$/.test(s) && /9\d{9}$/.test(s.replace(/\D/g, '')));
    const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(cv.innerText);
    const file = [...cv.querySelectorAll('a[href]')].find((a) => /^https:/.test(a.href) && /دانلود/.test(a.innerText));

    const fields = [];
    for (const label of cv.querySelectorAll('label')) {
      const name = clean(label.innerText).replace(/\s*:$/, '');
      const value = label.nextElementSibling;
      if (name && value && value.tagName !== 'LABEL' && clean(value.innerText) && !PRIVATE.includes(name)) fields.push(`${name}: ${clean(value.innerText)}`);
    }
    const profile = (cv.querySelector('#jobinjaProfile')?.innerText || '').split('\n').map(clean).filter(Boolean);
    return {
      name: texts[0] || '',
      mobile: mobile || '',
      email: email ? email[0] : '',
      resumeUrl: file ? file.href : null,
      profile: [...fields, ...profile].join('\n').slice(0, 8000),
    };
  }

  /** Closes the box by its own close button; one without such a button stays open, which does no harm. */
  async function close(content) {
    const modal = content.closest('.modal') || content;
    modal.querySelector('.modal-header [data-dismiss="modal"], .modal-header [data-bs-dismiss="modal"], button.close, button.btn-close')?.click();
    await wait(300);
  }

  /** Opens one applicant, reads them and closes the box again. */
  async function applicant(id) {
    const content = await open(id);
    try {
      return details(content);
    } finally {
      await close(content);
    }
  }

  globalThis.RoyaJobinja = { postOf, rows, hasNextPage, applicant, wait };
})();
