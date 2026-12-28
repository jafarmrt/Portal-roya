/** A role to open in «نقش‌ها» (settings), and the unit to give it for, asked for from another page. */
export interface AskedRole {
  roleId: string;
  unitId?: string;
}

let asked: AskedRole | null = null;

export const askForRole = (role: AskedRole) => {
  asked = role;
};
/** What was asked for, still kept: React may read it twice while the page is being drawn. */
export const askedRole = () => asked;
export const forgetAskedRole = () => {
  asked = null;
};
