/** Creating a new sale starts another invoice. Updates close normally. */
export function continueSalesEntry(type: string | null, editingVoucherId: string) {
  return type === "sale" && !editingVoucherId;
}

/** New receipts support batch entry; editing a posted receipt must not create another. */
export function continueReceiptEntry(type: string | null, editingVoucherId: string) {
  return type === "payment" && !editingVoucherId;
}

/** Only the active editor may select an update target, not a previously closed editor. */
export function accountingEntryTarget(type: string | null, voucherId: string, productId: string) {
  const voucher = (type === "sale" || type === "payment") && voucherId ? voucherId : undefined;
  const product = type === "product" && productId ? productId : undefined;
  return {
    method: voucher || product ? "PUT" as const : "POST" as const,
    voucherId: voucher,
    productId: product,
  };
}

export function nextInvoicePreview(savedSequence: unknown): number | null {
  const value = Number(savedSequence);
  return Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER ? value + 1 : null;
}

export function saleNumberKey(series: unknown): "sale" | "sale_non_vat" {
  return series === "non_vat" ? "sale_non_vat" : "sale";
}

export function salesNumberPreview(next: {sale: number; sale_non_vat?: number}, billCategory: string) {
  return billCategory === "non_vat" ? `NB ${next.sale_non_vat || 1}` : String(next.sale);
}
