// «بیمهٔ تکمیلی» (F-HR-032 rev01): a colleague enrols themselves and the people they support in the
// company's supplementary health insurance, and authorises finance to take their share from their pay.
// Shared by the server, which checks every field, and the form, which checks them as they are typed.

import { toLatinDigits } from './jalali.js';

/** «نسبت به بیمه‌شدهٔ اصلی», as the form's authorisation names them: spouse, child, father and mother. */
export const INSURANCE_RELATIONS = ['همسر', 'فرزند', 'پدر', 'مادر'] as const;
export type InsuranceRelation = (typeof INSURANCE_RELATIONS)[number];
export const isInsuranceRelation = (value: unknown): value is InsuranceRelation => INSURANCE_RELATIONS.includes(value as InsuranceRelation);

/** The paper form has six rows for the people a colleague supports. */
export const INSURANCE_DEPENDENTS_MAX = 6;
export const INSURANCE_PLANS_MAX = 8;
export const INSURANCE_TEXT_MAX = 80;

/** The identity fields the form asks for each insured person. */
export interface InsuredPerson {
  fatherName: string;
  nationalId: string;
  /** «محل صدور» of the birth certificate. */
  issuePlace: string;
  /** «شماره شناسنامه». */
  idNumber: string;
  /** Jalali YYYY/MM/DD. */
  birthDate: string;
  /** «طرح انتخابی»: the insurer's plan, from the list HR sets (or typed when HR has set none). */
  plan: string;
}

export interface InsuranceDependent extends InsuredPerson {
  name: string;
  relation: InsuranceRelation;
}

/** F-HR-032's fields; the colleague's name and personnel code come from their profile. */
export interface InsuranceData extends InsuredPerson {
  accountNumber: string;
  /** «IR» and 24 digits. */
  sheba: string;
  dependents: InsuranceDependent[];
  /** The colleague accepted INSURANCE_CONSENT when they sent the form (ISO time). */
  consentAt: string;
}

/**
 * The form's authorisation. The colleague's name is put in place of the dots, and they accept it with a
 * tick instead of a signature.
 */
export const insuranceConsent = (name: string) =>
  `اینجانب ${name || '…'} ضمن آگاهی از شرایط قرارداد بیمهٔ مزبور به امور مالی شرکت رویاطرح داخلی وکالت می‌دهم مبلغ سهم حق بیمهٔ اینجانب (اصلی) و افراد تحت تکفل (همسر، فرزند و پدر و مادر) را از حقوق اینجانب کسر و به همراه سهم شرکت به شرکت بیمهٔ طرف قرارداد پرداخت نماید. همچنین در صورتی که اینجانب به هر نحوی قطع همکاری شوم، به امور مالی شرکت وکالت می‌دهم تمامی مبلغ باقی‌ماندهٔ کل حق بیمه تا پایان قرارداد به ازای هر فرد از آخرین دریافتی اینجانب کسر گردد، و در صورت عدم تحقق این امر، تعهد می‌نمایم که مبلغ حق بیمهٔ مزبور را به هر حسابی که شرکت اعلام کند پرداخت نمایم.`;

/** Digits typed in Persian or Arabic become Latin, and spaces and dashes go. */
export const plainDigits = (value: string) => toLatinDigits(value).replace(/[\s\-_]/g, '');

/** An Iranian national ID: ten digits whose last one is the check digit of the other nine. */
export function isValidNationalId(value: string): boolean {
  const code = plainDigits(value);
  if (!/^\d{10}$/.test(code) || /^(\d)\1{9}$/.test(code)) return false;
  const sum = [...code.slice(0, 9)].reduce((s, d, i) => s + Number(d) * (10 - i), 0) % 11;
  const check = Number(code[9]);
  return sum < 2 ? check === sum : check === 11 - sum;
}

/** «IR» and 24 digits, written as one block: «IR062960000000100324200001». */
export function normalizeSheba(value: string): string {
  const v = plainDigits(value).toUpperCase();
  return /^\d{24}$/.test(v) ? `IR${v}` : v;
}

/** A Sheba number (IBAN) whose ISO 7064 check (mod 97) holds. */
export function isValidSheba(value: string): boolean {
  const iban = normalizeSheba(value);
  if (!/^IR\d{24}$/.test(iban)) return false;
  // The first four characters go to the end, and I = 18, R = 27.
  const digits = `${iban.slice(4)}1827${iban.slice(2, 4)}`;
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

/** The colleague and the people they support. */
export const insuredCount = (data: Pick<InsuranceData, 'dependents'>) => 1 + data.dependents.length;
