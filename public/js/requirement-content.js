// A linked activity, a case or a form selection alone is not a demand.
export const demandFields = ['name','problem','input','output','acceptance'];
export const hasText = value => typeof value === 'string' && /[^\s\u200B-\u200D\uFEFF]/u.test(value);
export const hasDemand = r => demandFields.some(k => hasText(r?.[k]));
export const hasPoolContent = row => row.slice(3,8).some(hasText);
