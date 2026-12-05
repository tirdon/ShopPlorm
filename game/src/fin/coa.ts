// Chart of accounts (GDD section 5.1).
export type AcctType = 'asset' | 'liability' | 'equity' | 'revenue' | 'contra' | 'cogs' | 'expense' | 'other';

export interface Account { no: number; name: string; type: AcctType }

export const ACCOUNTS: Account[] = [
  { no: 1000, name: 'Till cash', type: 'asset' },
  { no: 1010, name: 'Bank, operating', type: 'asset' },
  { no: 1020, name: 'Card receipts clearing', type: 'asset' },
  { no: 1030, name: 'Cash in safe, deposits in transit', type: 'asset' },
  { no: 1200, name: 'Inventory', type: 'asset' },
  { no: 1300, name: 'Price protection (prepaid caps)', type: 'asset' },
  { no: 2000, name: 'Accounts payable', type: 'liability' },
  { no: 2010, name: 'Goods received, not invoiced', type: 'liability' },
  { no: 2100, name: 'Sales tax payable', type: 'liability' },
  { no: 2200, name: 'Accrued wages', type: 'liability' },
  { no: 2300, name: 'Store credit liability', type: 'liability' },
  { no: 2900, name: 'Suspense', type: 'liability' },
  { no: 3000, name: 'Head-office equity', type: 'equity' },
  { no: 3100, name: 'Retained earnings', type: 'equity' },
  { no: 4000, name: 'Sales', type: 'revenue' },
  { no: 4100, name: 'Returns and allowances', type: 'contra' },
  { no: 4200, name: 'Coupon discounts', type: 'contra' },
  { no: 5000, name: 'Cost of goods sold', type: 'cogs' },
  { no: 5100, name: 'Shrink and spoilage', type: 'cogs' },
  { no: 5200, name: 'Purchase price variance', type: 'cogs' },
  { no: 5300, name: 'Freight in', type: 'cogs' },
  { no: 6000, name: 'Wages', type: 'expense' },
  { no: 6100, name: 'Repairs and maintenance', type: 'expense' },
  { no: 6200, name: 'IT and communications', type: 'expense' },
  { no: 6300, name: 'Card fees', type: 'expense' },
  { no: 6400, name: 'Cash over and short', type: 'expense' },
  { no: 6500, name: 'Bank charges', type: 'expense' },
  { no: 6600, name: 'Utilities', type: 'expense' },
  { no: 6900, name: 'Fraud losses', type: 'expense' },
  { no: 7000, name: 'Supplier discounts taken', type: 'other' },
  { no: 7100, name: 'Price protection gains and costs', type: 'other' },
  { no: 7200, name: 'Late payment fees', type: 'other' },
];

export const ACCT: Record<number, Account> = Object.fromEntries(ACCOUNTS.map(a => [a.no, a]));

/** Accounts whose balance is normally a credit (shown as positive when credit). */
export const isCreditNormal = (no: number) => ['liability', 'equity', 'revenue'].includes(ACCT[no].type) || no === 7000 || no === 7100;

export const isPnl = (no: number) => no >= 4000;
