import { adToBsParts, bsToAd } from "./nepali-date";
export type EntryDateDefaults = {
  companyId: string;
  fiscalYearId: string;
  sale: string | null;
  receipt: string | null;
};
type FiscalYear = { id: string; start_ad: string; end_ad: string };
function validDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
/** Last created entry, not the greatest/backdated business date or recent-50 list. */
export function latestEntryDates(
  rows: Array<{
    id?: string;
    voucher_type: string;
    voucher_date: string;
    created_at?: string;
    document_status?: string;
  }>,
) {
  const result: { sale: string | null; receipt: string | null } = {
      sale: null,
      receipt: null,
    },
    latest = new Map<string, { time: number; id: string }>();
  for (const row of rows) {
    if (
      !["sale", "receipt"].includes(row.voucher_type) ||
      row.document_status === "draft" ||
      !validDate(row.voucher_date)
    )
      continue;
    const time = Date.parse(row.created_at || "");
    if (!Number.isFinite(time)) continue;
    const key = row.voucher_type as "sale" | "receipt",
      prior = latest.get(key),
      id = String(row.id || "");
    if (!prior || time > prior.time || (time === prior.time && id > prior.id)) {
      latest.set(key, { time, id });
      result[key] = row.voucher_date;
    }
  }
  return result;
}
export function defaultVoucherDate(
  defaults: EntryDateDefaults | null,
  companyId: string | undefined,
  year: FiscalYear | null,
  kind: "sale" | "receipt",
  today: string,
) {
  const previous =
    defaults?.companyId === companyId && defaults?.fiscalYearId === year?.id
      ? defaults?.[kind]
      : null;
  if (
    validDate(previous) &&
    year &&
    previous >= year.start_ad &&
    previous <= year.end_ad
  )
    return previous;
  return year && today >= year.start_ad && today <= year.end_ad
    ? today
    : year?.end_ad || today;
}
export function rememberVoucherDate(
  defaults: EntryDateDefaults | null,
  companyId: string,
  fiscalYearId: string,
  kind: "sale" | "receipt",
  date: string,
): EntryDateDefaults | null {
  if (!validDate(date)) return defaults;
  const prior =
    defaults?.companyId === companyId && defaults?.fiscalYearId === fiscalYearId
      ? defaults
      : { sale: null, receipt: null };
  return { ...prior, companyId, fiscalYearId, [kind]: date };
}
/** Three BS calendar months, clamped to the target month's actual last day. */
export function threeMonthDueDate(invoiceDate: string) {
  if (!validDate(invoiceDate)) return "";
  try {
    const parts = adToBsParts(invoiceDate),
      absolute = parts.year * 12 + parts.month - 1 + 3,
      year = Math.floor(absolute / 12),
      month = (absolute % 12) + 1;
    const lastDay = adToBsParts(bsToAd(year, month + 1, 0));
    if (lastDay.year !== year || lastDay.month !== month) return "";
    return bsToAd(year, month, Math.min(parts.day, lastDay.day));
  } catch {
    return "";
  }
}
