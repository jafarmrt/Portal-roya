import React from 'react';
import {
  APPLICATION_STATUS_LABELS,
  type ApplicationStatus,
  MANAGER_REVIEW_LABELS,
  type ManagerReview,
  SCREENING_LABELS,
  type Screening,
  stageLabel,
} from '../../../shared/candidates';
import type { ApplicationView } from './candidatesStore';

const STATUS_TONES: Record<ApplicationStatus, string> = {
  active: 'bg-sky-100 text-sky-900',
  rejected: 'bg-danger-100 text-danger-800',
  withdrawn: 'bg-stone-200 text-stone-700',
  waitlist: 'bg-violet-100 text-violet-900',
  hired: 'bg-emerald-100 text-emerald-900',
};

const pill = 'px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap';

/** Where the candidate is: the stage while active, otherwise how it ended (rejected, withdrawn, …). */
export const ApplicationStatusPill: React.FC<{ application: Pick<ApplicationView, 'status' | 'stage'> }> = ({ application: a }) =>
  a.status === 'active' ? (
    <span className={`${pill} ${STATUS_TONES.active}`}>{stageLabel(a.stage)}</span>
  ) : (
    <span className={`${pill} ${STATUS_TONES[a.status]}`}>{APPLICATION_STATUS_LABELS[a.status]}</span>
  );

const SCREEN_TONES: Record<Screening, string> = {
  pending: 'bg-stone-100 text-stone-700',
  accepted: 'bg-emerald-50 text-emerald-800',
  rejected: 'bg-danger-50 text-danger-800',
};

export const ScreeningPill: React.FC<{ screening: Screening; grade: string | null }> = ({ screening, grade }) => (
  <span className={`${pill} ${SCREEN_TONES[screening]}`}>
    {SCREENING_LABELS[screening]}
    {grade ? ` · گرید ${grade}` : ''}
  </span>
);

const REVIEW_TONES: Record<ManagerReview, string> = {
  none: '',
  pending: 'bg-amber-100 text-amber-900',
  approved: 'bg-emerald-100 text-emerald-900',
  rejected: 'bg-danger-100 text-danger-800',
};

export const ReviewPill: React.FC<{ review: ManagerReview }> = ({ review }) =>
  review === 'none' ? null : <span className={`${pill} ${REVIEW_TONES[review]}`}>{MANAGER_REVIEW_LABELS[review]}</span>;

export const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('fa-IR')} کیلوبایت` : `${(bytes / 1024 / 1024).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} مگابایت`;
