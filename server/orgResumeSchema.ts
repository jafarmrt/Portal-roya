import { z } from 'zod';
import {
  DISLIKES,
  EXPECTATIONS,
  FEARS,
  LEISURE,
  LONG_MAX,
  QUESTIONS,
  ROLES_SEEN,
  ROWS_MAX,
  type ResumeGeneral,
  type ResumePrivate,
  SHORT_MAX,
  SPECIALTY_LEVELS,
} from '../shared/orgResume.js';

// The organizational resume (F-HR-017) as it may be saved, by HR or by the candidate through their link:
// every text bounded, every choice one of the form's, every table a few rows. Unknown keys are dropped.

// A text over its limit is cut, not dropped: a long answer loses its end, not all of it.
const short = z.string().catch('').transform((x) => x.trim().slice(0, SHORT_MAX));
const long = z.string().catch('').transform((x) => x.trim().slice(0, LONG_MAX));
const level = z.enum(['weak', 'medium', 'good', 'excellent', '']).catch('');
const yesNo = z.enum(['yes', 'no', '']).catch('');
// A table past its limit keeps its first rows, like a long text keeps its start.
const rows = <T extends z.ZodTypeAny>(row: T) => z.array(row).catch([]).transform((list) => list.slice(0, ROWS_MAX));
const ranked = (options: string[]) =>
  z
    .array(z.string())
    .catch([])
    .transform((list) => [...new Set(list.filter((x) => options.includes(x)))]);
const oneOf = (options: string[]) => z.string().catch('').transform((x) => (options.includes(x) ? x : ''));

const job = z.object({ org: short.default(''), position: short.default(''), from: short.default(''), to: short.default(''), duties: long.default(''), leaveReason: long.default(''), notes: long.default('') });
const ref = z.object({ lastPay: short.default(''), managerName: short.default(''), phone: short.default('') });

export const generalSchema: z.ZodType<ResumeGeneral> = z.object({
  jobWanted: short.default(''),
  education: rows(z.object({ level: short.default(''), place: short.default(''), institution: short.default(''), field: short.default(''), gpa: short.default(''), from: short.default(''), to: short.default('') })).default([]),
  jobs: rows(job).default([]),
  sideJobs: rows(job).default([]),
  courses: rows(z.object({ title: short.default(''), institute: short.default(''), hours: short.default(''), finishedOn: short.default(''), score: short.default('') })).default([]),
  languages: rows(z.object({ name: short.default(''), speaking: level.default(''), writing: level.default('') })).default([]),
  software: rows(z.object({ name: short.default(''), level: level.default(''), notes: short.default('') })).default([]),
  employed: z.enum(['employed', 'unemployed', '']).catch('').default(''),
  otherExpertise: long.default(''),
  answers: z
    .record(z.string(), z.unknown())
    .catch({})
    .default({})
    .transform((a) => Object.fromEntries(QUESTIONS.map((q) => [q.id, long.parse(a[q.id] ?? '')]).filter(([, v]) => v))),
  fears: ranked(FEARS).default([]),
  dislikes: ranked(DISLIKES).default([]),
  rolesSeen: ranked(ROLES_SEEN).default([]),
  specialtyLevel: oneOf(SPECIALTY_LEVELS).default(''),
  expectations: ranked(EXPECTATIONS).default([]),
  leisure: oneOf(LEISURE).default(''),
}) as unknown as z.ZodType<ResumeGeneral>;

export const privateSchema: z.ZodType<ResumePrivate> = z.object({
  fatherName: short.default(''),
  birthDate: short.default(''),
  birthPlace: short.default(''),
  nationalId: short.default(''),
  idNumber: short.default(''),
  marital: z.enum(['single', 'married', '']).catch('').default(''),
  children: short.default(''),
  spouseJob: short.default(''),
  spouseEducation: short.default(''),
  dependants: short.default(''),
  housing: z.enum(['own', 'mortgage', 'rent', '']).catch('').default(''),
  phone: short.default(''),
  address: long.default(''),
  emergency: z.object({ name: short.default(''), relation: short.default(''), phone: short.default('') }).catch({ name: '', relation: '', phone: '' }).default({ name: '', relation: '', phone: '' }),
  military: z
    .object({
      status: z.enum(['done', 'not_done', 'exempt', '']).catch('').default(''),
      exemptionType: short.default(''),
      exemptionReason: short.default(''),
      degree: short.default(''),
      field: short.default(''),
      from: short.default(''),
      to: short.default(''),
    })
    .catch({ status: '', exemptionType: '', exemptionReason: '', degree: '', field: '', from: '', to: '' })
    .default({ status: '', exemptionType: '', exemptionReason: '', degree: '', field: '', from: '', to: '' }),
  jobRefs: rows(ref).default([]),
  sideJobRefs: rows(ref).default([]),
  referrers: rows(z.object({ name: short.default(''), job: short.default(''), relation: short.default(''), years: short.default(''), phone: short.default('') })).default([]),
  currentWorkplace: short.default(''),
  workPhone: short.default(''),
  mayContactEmployers: yesNo.default(''),
  lastSalary: short.default(''),
  expectedSalary: short.default(''),
  acquaintances: z.object({ has: yesNo.default(''), details: long.default('') }).catch({ has: '', details: '' }).default({ has: '', details: '' }),
  criminal: long.default(''),
  debt: z.object({ has: yesNo.default(''), amount: short.default(''), reason: long.default('') }).catch({ has: '', amount: '', reason: '' }).default({ has: '', amount: '', reason: '' }),
  health: long.default(''),
}) as unknown as z.ZodType<ResumePrivate>;

export const resumeSchema = z.object({
  general: generalSchema.catch(generalSchema.parse({})),
  private: privateSchema.catch(privateSchema.parse({})),
});
