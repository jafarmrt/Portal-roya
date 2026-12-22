import React from 'react';
import { Letterhead } from '../common/PrintSheet';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { gradeLabel, originLabel, STAFFING_FORM, STATUS_LABELS } from '../../../shared/recruitment';
import { currentRound, isAt } from './parts';
import type { RequestEventView, StaffingRequestDetail } from './recruitmentStore';

/** The box of a step: the comments of this round, and the electronic signatures in place of the paper ones. */
const StepBox: React.FC<{ index: number; title: string; events: RequestEventView[]; signer: string }> = ({ index, title, events, signer }) => {
  const signed = events.filter((e) => e.action === 'approved' || e.action === 'auto_approved');
  const comments = events.filter((e) => e.comment);
  return (
    <section className="staff-box">
      <div className="staff-box-title">
        {toPersianDigits(index)}- {title}:
      </div>
      <div className="staff-box-body">
        {comments.map((e) => (
          <p key={e.id}>{e.comment}</p>
        ))}
        {events.find((e) => e.grade) && <p>ردهٔ قطعی: {gradeLabel(events.find((e) => e.grade)!.grade)}</p>}
      </div>
      <div className="staff-sign">
        {signed.length > 0 ? (
          signed.map((e) => (
            <span key={e.id}>
              تأیید الکترونیکی: {e.actorName}
              {e.actorPosition ? ` (${e.actorPosition})` : ''} · {formatDateTime(e.at)}
            </span>
          ))
        ) : (
          <span className="staff-sign-empty">تاریخ / امضا {signer}</span>
        )}
      </div>
    </section>
  );
};

/** The paper form's own words for its three signatures. */
const SIGNERS: Record<string, string> = { deputy: 'معاونت واحد', hr: 'مدیر منابع انسانی', final: 'مدیریت عامل / قائم مقام' };

/**
 * The request as the paper F-HR-010 lays it out, with the names and times of the electronic approvals
 * where the signatures were. Steps the unit does not go through (no deputy) say so.
 */
export const StaffingRequestSheet: React.FC<{ detail: StaffingRequestDetail }> = ({ detail }) => {
  const round = currentRound(detail);
  const sent = round[0];
  const boxes = detail.formSteps.filter((s) => detail.steps.find((x) => x.step === s.step)?.state !== 'skipped');
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={STAFFING_FORM.title} />
      <div className="staff-meta">
        شمارهٔ سند: {detail.formCode} · شمارهٔ بازنگری: {toPersianDigits(detail.formRevision)} · شمارهٔ درخواست: {toPersianDigits(detail.number)} · وضعیت: {STATUS_LABELS[detail.status]}
      </div>
      <table className="staff-head">
        <tbody>
          <tr>
            <td>شغل مورد نیاز: <b>{detail.jobTitle}</b></td>
            <td>تعداد نیروهای مورد نیاز: <b>{toPersianDigits(detail.headcount)}</b></td>
            <td>تاریخ درخواست: <b>{toPersianDigits(detail.requestDate)}</b></td>
          </tr>
          <tr>
            <td>ردهٔ پیشنهادی: <b>{gradeLabel(detail.proposedGrade)}</b></td>
            <td>ردهٔ قطعی: <b>{detail.grade ? gradeLabel(detail.grade) : '—'}</b></td>
            <td>منشأ: <b>{originLabel(detail.origin)}</b></td>
          </tr>
        </tbody>
      </table>
      <section className="staff-box">
        <div className="staff-box-title">۱- واحد درخواست‌کننده: {detail.department}</div>
        <div className="staff-box-body">
          <p>
            <b>توضیحات:</b> {detail.jobNotes || '—'}
          </p>
          <p>
            <b>علت درخواست نیرو (علت نیاز به نیرو):</b> {detail.reason}
          </p>
        </div>
        <div className="staff-sign">
          <span>
            ثبت الکترونیکی: {detail.requester.name}
            {sent ? ` · ${formatDateTime(sent.at)}` : ''}
          </span>
        </div>
      </section>
      {boxes.map((s, i) =>
        s.present ? (
          <StepBox key={s.step} index={i + 2} title={s.label} events={round.filter((e) => isAt(e, s.step) && e.action !== 'submitted')} signer={SIGNERS[s.step] ?? s.signer} />
        ) : (
          <section key={s.step} className="staff-box">
            <div className="staff-box-title">
              {toPersianDigits(i + 2)}- {s.label}:
            </div>
            <div className="staff-box-body">
              <p>{s.step === 'deputy' ? 'این واحد زیر نظر معاونتی نیست؛ این مرحله ندارد.' : 'این مرحله برای این واحد نیست.'}</p>
            </div>
          </section>
        ),
      )}
      {detail.status !== 'pending' && detail.status !== 'approved' && detail.status !== 'closed' && (
        <p className="staff-meta">وضعیت پایانی: {STATUS_LABELS[detail.status]}</p>
      )}
      <p className="staff-foot">این برگه از پرتال رویا چاپ شده است. تأییدها به‌صورت الکترونیکی و با نام، زمان و نظر هر تأییدکننده در پرتال ثبت شده‌اند.</p>
    </div>
  );
};
