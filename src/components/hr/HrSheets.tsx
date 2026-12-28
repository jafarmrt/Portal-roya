import React from 'react';
import { Letterhead } from '../common/PrintSheet';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import {
  ADVANCE_LIST_FORM,
  type AdvanceData,
  batchLabel,
  formatRial,
  HR_FORMS,
  HR_STEP_LABELS,
  HR_STEP_SIGNERS,
  hrStatusLabel,
  balanceLabel,
  type MissionData,
  missionTotal,
  rialWords,
} from '../../../shared/hrServices';
import { type InsuranceData, insuranceConsent } from '../../../shared/hrInsurance';
import type { BatchDetail, HrEventView, HrRequestDetail, HrStepView } from './hrStore';
import { monthLabel } from './parts';

/** The events since the request was last sent: what the printed form shows as signed. */
export function currentRound(events: HrEventView[]): HrEventView[] {
  let start = 0;
  events.forEach((e, i) => {
    if (e.action === 'submitted' || e.action === 'resubmitted') start = i;
  });
  return standing(events.slice(start));
}

const RECORDS = ['paid', 'list_paid', 'settled'];

/** Without the payments taken back since, and without the day and document written before a correction. */
function standing(events: HrEventView[]): HrEventView[] {
  const later = (i: number, actions: string[]) => events.slice(i + 1).some((e) => e.step === events[i].step && actions.includes(e.action));
  return events.flatMap((e, i) => {
    if (e.action === 'pay_failed' || e.action === 'payment_undone' || e.action === 'payment_corrected') return [];
    if (!RECORDS.includes(e.action)) return [e];
    if (later(i, ['pay_failed', 'payment_undone'])) return [];
    return [later(i, ['payment_corrected']) ? { ...e, comment: e.comment.split(' · ').filter((part) => part.startsWith('به جانشینی از')).join('') } : e];
  });
}

const SIGNED = new Set(['approved', 'auto_approved', 'list_approved', 'paid', 'list_paid', 'received', 'settled']);

const Signatures: React.FC<{ events: HrEventView[]; signer: string }> = ({ events, signer }) => {
  const signed = events.filter((e) => SIGNED.has(e.action) || e.action === 'rejected' || e.action === 'list_removed');
  return (
    <div className="staff-sign">
      {signed.length > 0 ? (
        signed.map((e) => (
          <span key={e.id}>
            {e.action === 'rejected' || e.action === 'list_removed' ? 'مخالفت' : e.action === 'auto_approved' ? 'بدون این مرحله' : 'تأیید'} الکترونیکی: {e.actorName}
            {e.actorPosition ? ` (${e.actorPosition})` : ''} · {formatDateTime(e.at)}
          </span>
        ))
      ) : (
        <span className="staff-sign-empty">تاریخ / امضا {signer}</span>
      )}
    </div>
  );
};

/** A step's box: agree or disagree, the comments, a changed amount, and the electronic signature. */
const StepBox: React.FC<{ index: number; step: Pick<HrStepView, 'label' | 'signer'>; events: HrEventView[]; children?: React.ReactNode }> = ({ index, step, events, children }) => {
  const agreed = events.some((e) => SIGNED.has(e.action));
  const disagreed = events.some((e) => e.action === 'rejected' || e.action === 'list_removed');
  return (
    <section className="staff-box">
      <div className="staff-box-title">
        {toPersianDigits(index)}- {step.label}: {agreed ? '☒ موافق ☐ مخالف' : disagreed ? '☐ موافق ☒ مخالف' : '☐ موافق ☐ مخالف'}
      </div>
      <div className="staff-box-body">
        {events
          .filter((e) => e.amount !== null && e.action === 'approved')
          .map((e) => (
            <p key={`a${e.id}`}>
              مبلغ تأییدشده: <b>{formatRial(e.amount!)} ریال</b> ({rialWords(e.amount!)})
            </p>
          ))}
        {events
          .filter((e) => e.comment && e.action !== 'listed')
          .map((e) => (
            <p key={e.id}>{e.comment}</p>
          ))}
        {children}
      </div>
      <Signatures events={events} signer={step.signer} />
    </section>
  );
};

/** What happened on a step since the request was last sent, its several signatures included. */
const eventsAt = (round: HrEventView[], step: string) => round.filter((e) => (e.step === step || e.step?.startsWith(`${step}:`)) && e.action !== 'submitted' && e.action !== 'resubmitted');

/** The approvals of a form that has no other steps, as boxes numbered after its own. */
const Approvals: React.FC<{ detail: HrRequestDetail; round: HrEventView[] }> = ({ detail, round }) => (
  <>
    {detail.steps
      .filter((s) => s.state !== 'skipped')
      .map((s, i) => (
        <StepBox key={s.step} index={i + 2} step={s} events={eventsAt(round, s.step)} />
      ))}
  </>
);

const Meta: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => (
  <div className="staff-meta">
    شمارهٔ سند: {detail.formCode} · شمارهٔ بازنگری: {toPersianDigits(detail.formRevision)} · شمارهٔ درخواست: {toPersianDigits(detail.number)} · وضعیت:{' '}
    {hrStatusLabel(detail.form, detail.status, Boolean(detail.batch))}
  </div>
);

const Foot = () => <p className="staff-foot">این برگه از پرتال رویا چاپ شده است. تأییدها به‌صورت الکترونیکی و با نام، زمان و نظر هر تأییدکننده در پرتال ثبت شده‌اند.</p>;

/** F-FI-006 as the paper lays it out: the request, HR's opinion, and finance's order and payment. */
export const AdvanceSheet: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const round = currentRound(detail.events);
  const sent = round[0];
  const data = detail.data as unknown as AdvanceData;
  const paid = round.find((e) => e.action === 'list_paid');
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={HR_FORMS.advance.title} />
      <Meta detail={detail} />
      <table className="staff-head">
        <tbody>
          <tr>
            <td>نام و نام خانوادگی: <b>{detail.subject.name}</b></td>
            <td>کد پرسنلی: <b>{toPersianDigits(detail.subject.code) || '—'}</b></td>
            <td>واحد: <b>{detail.department}</b></td>
          </tr>
        </tbody>
      </table>
      <section className="staff-box">
        <div className="staff-box-title">۱- درخواست</div>
        <div className="staff-box-body">
          <p>
            اینجانب <b>{detail.subject.name}</b> درخواست مبلغ <b>{formatRial(detail.requestedAmount)}</b> ریال ({rialWords(detail.requestedAmount)}) به‌عنوان مساعده از حقوق ماه{' '}
            <b>{monthLabel(data.month)}</b> را دارم و موافقت می‌کنم این مبلغ از حقوق ماه <b>{monthLabel(data.deductMonth)}</b> کسر گردد.
          </p>
          {data.note && <p>توضیحات: {data.note}</p>}
        </div>
        <div className="staff-sign">
          <span>
            ثبت الکترونیکی: {detail.requester.name}
            {sent ? ` · ${formatDateTime(sent.at)}` : ''}
          </span>
        </div>
      </section>
      <Approvals detail={detail} round={round} />
      <StepBox index={detail.steps.filter((s) => s.state !== 'skipped').length + 2} step={{ label: HR_STEP_LABELS.finance, signer: HR_STEP_SIGNERS.finance }} events={round.filter((e) => e.action === 'list_approved' || e.action === 'list_removed' || e.action === 'list_paid')}>
        {detail.batch && <p>{batchLabel(detail.batch.number)} مساعده</p>}
        <p>
          مبلغ <b>{paid?.amount ? formatRial(paid.amount) : '…………'}</b> ریال در تاریخ <b>{detail.paidDate ? toPersianDigits(detail.paidDate) : '…………'}</b> واریز گردید.
          {detail.paymentRef && ` شمارهٔ سند: ${toPersianDigits(detail.paymentRef)}`}
        </p>
      </StepBox>
      <Foot />
    </div>
  );
};

/** F-HR-009 (the mission and its advance): the mission, the costs, each approval, payment and receipt. */
export const MissionSheet: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const round = currentRound(detail.events);
  const sent = round[0];
  const data = detail.data as unknown as MissionData;
  const steps = detail.steps.filter((s) => s.state !== 'skipped' && !s.settlement);
  const settlementSteps = detail.steps.filter((s) => s.state !== 'skipped' && s.settlement && s.task !== 'report');
  const settlement = data.settlement;
  const reported = [...round].reverse().find((e) => e.action === 'reported');
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={HR_FORMS.mission.title} />
      <Meta detail={detail} />
      <table className="staff-head">
        <tbody>
          <tr>
            <td>نام و نام خانوادگی: <b>{detail.subject.name}</b></td>
            <td>کد پرسنلی: <b>{toPersianDigits(detail.subject.code) || '—'}</b></td>
            <td>سمت: <b>{detail.subject.position || '—'}</b></td>
          </tr>
          <tr>
            <td>واحد: <b>{detail.department}</b></td>
            <td>مقصد: <b>{data.destination}</b></td>
            <td>
              از <b>{toPersianDigits(data.fromDate)}</b> تا <b>{toPersianDigits(data.toDate)}</b>
            </td>
          </tr>
        </tbody>
      </table>
      <section className="staff-box">
        <div className="staff-box-title">۱- شرح مأموریت و برآورد هزینه‌ها</div>
        <div className="staff-box-body">
          <p>
            <b>موضوع مأموریت:</b> {data.purpose}
          </p>
          {data.costs.length > 0 ? (
            <table className="staff-grid">
              <thead>
                <tr>
                  <th>ردیف</th>
                  <th>شرح هزینه</th>
                  <th>مبنای محاسبه</th>
                  <th>مبلغ (ریال)</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {data.costs.map((c, i) => (
                  <tr key={i}>
                    <td>{toPersianDigits(i + 1)}</td>
                    <td>{c.title}</td>
                    <td>{c.basis}</td>
                    <td>{formatRial(c.amount)}</td>
                    <td>{c.note}</td>
                  </tr>
                ))}
                <tr>
                  <td />
                  <td>
                    <b>جمع مساعدهٔ درخواستی</b>
                  </td>
                  <td />
                  <td>
                    <b>{formatRial(missionTotal(data.costs))}</b>
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          ) : (
            <p>مساعدهٔ مأموریت درخواست نشده است.</p>
          )}
        </div>
        <div className="staff-sign">
          <span>
            ثبت الکترونیکی: {detail.requester.name}
            {sent ? ` · ${formatDateTime(sent.at)}` : ''}
          </span>
        </div>
      </section>
      {steps.map((s, i) => (
        <StepBox key={s.step} index={i + 2} step={s} events={eventsAt(round, s.step)}>
          {s.task === 'pay' && detail.paymentRef && <p>شمارهٔ سند پرداخت: {toPersianDigits(detail.paymentRef)}</p>}
        </StepBox>
      ))}
      {detail.amount > 0 && detail.amount !== detail.requestedAmount && (
        <p className="staff-meta">
          مبلغ نهایی مساعدهٔ مأموریت: {formatRial(detail.amount)} ریال ({rialWords(detail.amount)})
        </p>
      )}
      {settlement && (
        <>
          <section className="staff-box">
            <div className="staff-box-title">گزارش تسویه مأموریت</div>
            <div className="staff-box-body">
              {settlement.costs.length > 0 ? (
                <table className="staff-grid">
                  <thead>
                    <tr>
                      <th>ردیف</th>
                      <th>شرح هزینه</th>
                      <th>مستند</th>
                      <th>مبلغ (ریال)</th>
                      <th>توضیحات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {settlement.costs.map((c, i) => (
                      <tr key={i}>
                        <td>{toPersianDigits(i + 1)}</td>
                        <td>{c.title}</td>
                        <td>{c.basis}</td>
                        <td>{formatRial(c.amount)}</td>
                        <td>{c.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>هزینه‌ای گزارش نشده است.</p>
              )}
              <p>
                مبلغ علی‌الحساب دریافتی: <b>{formatRial(detail.advancePaid)} ریال</b> · مجموع هزینه‌های گزارش‌شده: <b>{formatRial(settlement.reportedTotal)} ریال</b>
              </p>
              <p>
                مجموع هزینه‌های تأیید شده: <b>{formatRial(settlement.approvedTotal)} ریال</b> ({rialWords(settlement.approvedTotal)})
              </p>
              <p>
                وضعیت نهایی: <b>{balanceLabel(detail.balance ?? 0)}</b>
              </p>
              {settlement.note && <p>{settlement.note}</p>}
            </div>
            <div className="staff-sign">
              <span>
                گزارش الکترونیکی: {reported?.actorName ?? detail.subject.name}
                {reported ? ` · ${formatDateTime(reported.at)}` : ''}
              </span>
            </div>
          </section>
          {settlementSteps.map((s, i) => (
            <StepBox key={s.step} index={i + 1} step={s} events={eventsAt(round, s.step).filter((e) => e.action !== 'reported')}>
              {s.task === 'settle' && settlement.reference && <p>شمارهٔ سند تسویه: {toPersianDigits(settlement.reference)}</p>}
            </StepBox>
          ))}
        </>
      )}
      <Foot />
    </div>
  );
};

/** F-FI-007: the advances of one list, for the finance manager's signature and the payment. */
export const AdvanceListSheet: React.FC<{ batch: BatchDetail }> = ({ batch }) => {
  const rows = batch.items;
  const total = rows.filter((r) => r.status !== 'rejected').reduce((sum, r) => sum + r.amount, 0);
  const approved = batch.events.find((e) => e.action === 'list_approved');
  const paid = batch.paidDate ? [...batch.events].reverse().find((e) => e.action === 'list_paid') : undefined;
  const closed = batch.events.find((e) => e.action === 'list_closed');
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={`${ADVANCE_LIST_FORM.title} ${monthLabel(batch.number.split('-')[0])}`} date={undefined} />
      <div className="staff-meta">
        شمارهٔ سند: {ADVANCE_LIST_FORM.code} · شمارهٔ بازنگری: {toPersianDigits(ADVANCE_LIST_FORM.revision)} · فهرست: {batchLabel(batch.number)} · تاریخ: {toPersianDigits(batch.listDate)}
      </div>
      <table className="staff-grid">
        <thead>
          <tr>
            <th>ردیف</th>
            <th>نام و نام خانوادگی</th>
            <th>کد پرسنلی</th>
            <th>واحد</th>
            <th>مبلغ درخواستی (ریال)</th>
            <th>سقف مجاز</th>
            <th>وضعیت</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td>{toPersianDigits(i + 1)}</td>
              <td>{r.subject.name}</td>
              <td>{toPersianDigits(r.subject.code)}</td>
              <td>{r.department}</td>
              <td>{formatRial(r.amount)}</td>
              <td />
              <td>{r.status === 'rejected' ? 'حذف شد' : r.status === 'done' ? 'واریز شد' : 'تأیید منابع انسانی'}</td>
            </tr>
          ))}
          <tr>
            <td />
            <td>
              <b>جمع</b>
            </td>
            <td />
            <td />
            <td>
              <b>{formatRial(total)}</b>
            </td>
            <td />
            <td />
          </tr>
        </tbody>
      </table>
      <p className="staff-meta">جمع به حروف: {rialWords(total)}</p>
      <section className="staff-box">
        <div className="staff-box-title">تهیه‌کننده (منابع انسانی)</div>
        <div className="staff-sign">
          <span>
            {batch.preparedBy.name}
            {closed ? ` · ${formatDateTime(closed.at)}` : ''}
          </span>
        </div>
      </section>
      <section className="staff-box">
        <div className="staff-box-title">مدیر مالی</div>
        {approved?.comment && <div className="staff-box-body"><p>{approved.comment}</p></div>}
        <div className="staff-sign">
          {approved ? (
            <span>
              تأیید الکترونیکی: {approved.actorName} · {formatDateTime(approved.at)}
            </span>
          ) : (
            <span className="staff-sign-empty">تاریخ / امضا مدیر مالی</span>
          )}
        </div>
      </section>
      {paid && (
        <p className="staff-meta">
          واریز: {paid.comment} · ثبت: {paid.actorName}
        </p>
      )}
      <Foot />
    </div>
  );
};

/** F-HR-032 as the paper lays it out: the colleague, up to six people they support, the authorisation, and HR's check. */
export const InsuranceSheet: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const round = currentRound(detail.events);
  const sent = round[0];
  const data = detail.data as unknown as InsuranceData;
  const rows = Array.from({ length: Math.max(6, data.dependents.length) }, (_, i) => data.dependents[i]);
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={HR_FORMS.insurance.title} />
      <Meta detail={detail} />
      <section className="staff-box">
        <div className="staff-box-title">بیمه‌شدهٔ اصلی</div>
        <table className="staff-head">
          <tbody>
            <tr>
              <td>نام و نام خانوادگی: <b>{detail.subject.name}</b></td>
              <td>نام پدر: <b>{data.fatherName}</b></td>
              <td>کد پرسنلی: <b>{toPersianDigits(detail.subject.code) || '—'}</b></td>
            </tr>
            <tr>
              <td>کد ملی: <b>{toPersianDigits(data.nationalId)}</b></td>
              <td>شماره شناسنامه: <b>{toPersianDigits(data.idNumber)}</b></td>
              <td>محل صدور: <b>{data.issuePlace}</b></td>
            </tr>
            <tr>
              <td>تاریخ تولد: <b>{toPersianDigits(data.birthDate)}</b></td>
              <td>شماره حساب: <b>{toPersianDigits(data.accountNumber)}</b></td>
              <td>طرح انتخابی: <b>{data.plan}</b></td>
            </tr>
            <tr>
              <td colSpan={3}>
                شماره شبا: <b dir="ltr">{data.sheba}</b>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <section className="staff-box">
        <div className="staff-box-title">افراد تحت تکفل</div>
        <div className="staff-box-body">
          <table className="staff-grid">
            <thead>
              <tr>
                <th>ردیف</th>
                <th>نام و نام خانوادگی</th>
                <th>نام پدر</th>
                <th>کد ملی</th>
                <th>محل صدور</th>
                <th>شماره شناسنامه</th>
                <th>تاریخ تولد</th>
                <th>نسبت به بیمه‌شدهٔ اصلی</th>
                <th>طرح انتخابی</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={i}>
                  <td>{toPersianDigits(i + 1)}</td>
                  <td>{p?.name}</td>
                  <td>{p?.fatherName}</td>
                  <td>{p ? toPersianDigits(p.nationalId) : ''}</td>
                  <td>{p?.issuePlace}</td>
                  <td>{p ? toPersianDigits(p.idNumber) : ''}</td>
                  <td>{p ? toPersianDigits(p.birthDate) : ''}</td>
                  <td>{p?.relation}</td>
                  <td>{p?.plan}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="staff-box">
        <div className="staff-box-body">
          <p>{insuranceConsent(detail.subject.name)}</p>
        </div>
        <div className="staff-sign">
          <span>
            پذیرش الکترونیکی: {detail.subject.name}
            {data.consentAt ? ` · ${formatDateTime(data.consentAt)}` : sent ? ` · ${formatDateTime(sent.at)}` : ''}
          </span>
        </div>
      </section>
      <Approvals detail={detail} round={round} />
      <Foot />
    </div>
  );
};
