import type { SupabaseClient } from "@supabase/supabase-js";
export const PAYMENT_PAGE_SIZE = 25;
export type PaymentRegisterOptions = { search: string; page: number };
export function paymentRegisterOptions(
  params: URLSearchParams,
): PaymentRegisterOptions {
  const search = (params.get("search") || "")
      .trim()
      .replace(/[०-९]/g, (digit) => String("०१२३४५६७८९".indexOf(digit))),
    page = Number(params.get("page") || 1);
  if (search.length > 100)
    throw new Error("Receipt search must be 100 characters or fewer");
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000)
    throw new Error("Invalid page number");
  return { search, page };
}
/** Query receipts before pagination. Overview sales must never hide payments. */
export async function loadPaymentRegister(
  db: SupabaseClient,
  companyId: string,
  fiscalYearId: string,
  options: PaymentRegisterOptions,
) {
  let query = db
    .from("vouchers")
    .select(
      "id,voucher_no,sequence_no,voucher_date,total,document_status,payment_mode,cheque_status,cheque_no,cheque_bank,party:parties!vouchers_company_party_fkey(name),handler:team_members!vouchers_handled_by_fkey(name),generator:team_members!vouchers_generated_by_fkey(name)",
      { count: "exact" },
    )
    .eq("company_id", companyId)
    .eq("fiscal_year_id", fiscalYearId)
    .eq("voucher_type", "receipt");
  if (/^\d+$/.test(options.search)) {
    const number = Number(options.search);
    if (!Number.isSafeInteger(number))
      throw new Error("Invalid receipt number");
    query = query.eq("sequence_no", number);
  } else if (options.search) {
    const literal = options.search.replace(/[\\%_]/g, (value) => `\\${value}`);
    query = query.ilike("voucher_no", `%${literal}%`);
  }
  const offset = (options.page - 1) * PAYMENT_PAGE_SIZE;
  const { data, count, error } = await query
    .order("voucher_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + PAYMENT_PAGE_SIZE - 1);
  if (error) throw error;
  if (count === null) throw new Error("Receipt count could not be loaded");
  return {
    rows: data || [],
    total: count,
    page: options.page,
    pageSize: PAYMENT_PAGE_SIZE,
    pages: Math.max(1, Math.ceil(count / PAYMENT_PAGE_SIZE)),
  };
}
