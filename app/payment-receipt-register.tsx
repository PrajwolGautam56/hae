"use client";
import { useEffect, useState } from "react";
import "./sales-bill-register.css";
type Receipt = {
  id: string;
  voucher_no: string;
  sequence_no: number;
  voucher_date: string;
  total: number;
  document_status: string;
  payment_mode: string;
  cheque_status: string | null;
  party: { name: string } | null;
  handler: { name: string } | null;
  generator: { name: string } | null;
};
type Register = {
  rows: Receipt[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
};
const money = (amount: number) =>
  `Rs. ${Number(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export default function PaymentReceiptRegister({
  fiscalYearId,
  refreshVersion,
  onOpenReceipt,
  formatDate,
}: {
  fiscalYearId?: string;
  refreshVersion: number;
  onOpenReceipt: (id: string) => void;
  formatDate: (date: string) => string;
}) {
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [retry, setRetry] = useState(0),
    [result, setResult] = useState<{
      key: string;
      data?: Register;
      error?: string;
    } | null>(null);
  const key = JSON.stringify([
      fiscalYearId,
      search,
      page,
      refreshVersion,
      retry,
    ]),
    current = result?.key === key ? result : null,
    data = current?.data;
  useEffect(() => {
    if (!fiscalYearId) return;
    const controller = new AbortController(),
      timer = setTimeout(async () => {
        try {
          const params = new URLSearchParams({
              fy: fiscalYearId,
              search,
              page: String(page),
            }),
            response = await fetch(`/api/payment-register?${params}`, {
              cache: "no-store",
              signal: controller.signal,
            }),
            body = await response.json();
          if (!response.ok)
            throw new Error(body.error || "Receipts could not load");
          if (controller.signal.aborted) return;
          if (page > body.pages) {
            setPage(body.pages);
            return;
          }
          setResult({ key, data: body });
        } catch (error) {
          if (!controller.signal.aborted)
            setResult({
              key,
              error:
                error instanceof Error
                  ? error.message
                  : "Receipts could not load",
            });
        }
      }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fiscalYearId, key, page, search]);
  const status = (receipt: Receipt) =>
    receipt.document_status === "cancelled"
      ? "Cancelled receipt"
      : receipt.payment_mode === "Cheque"
        ? receipt.cheque_status === "cancelled"
          ? "Cheque cancelled · ledger reversal recorded"
          : receipt.cheque_status === "cleared"
            ? "Cheque cleared"
            : "Cheque clearance pending"
        : "Received";
  const amount = (receipt: Receipt) =>
    money(receipt.document_status === "cancelled" ? 0 : receipt.total);
  const empty = search
    ? "No matching receipt in this fiscal year. Clear the search or check the selected year."
    : "No payment receipts in this fiscal year.";
  return (
    <article className="card sales-list sales-bill-register payment-receipt-register">
      <div className="card-title">
        <div>
          <h3>Payment receipt register</h3>
          <p>
            All receipts in the selected fiscal year · independent of recent
            transactions
          </p>
        </div>
      </div>
      <div className="bill-register-filters">
        <label>
          Find receipt number
          <input
            type="search"
            value={search}
            maxLength={100}
            placeholder="e.g. 1 or 25"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        {search && (
          <button
            className="primary soft"
            onClick={() => {
              setSearch("");
              setPage(1);
            }}
          >
            Clear search
          </button>
        )}
        <p>
          Searches the entire fiscal year. Receipt amounts are original document
          amounts; cancelled cheques have a separate ledger reversal.
        </p>
      </div>
      <div className="bill-register-feedback" role="status" aria-live="polite">
        {!current ? (
          "Loading receipts…"
        ) : current.error ? (
          <>
            <span role="alert">
              {current.error} Existing receipts have not been removed.
            </span>
            <button
              className="primary soft"
              onClick={() => setRetry((value) => value + 1)}
            >
              Retry
            </button>
          </>
        ) : data ? (
          `${data.total} receipt${data.total === 1 ? "" : "s"} found${data.total ? ` · Showing ${(page - 1) * data.pageSize + 1}–${Math.min(page * data.pageSize, data.total)}` : ""}`
        ) : null}
      </div>
      {data && (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>RECEIPT</th>
                  <th>DATE</th>
                  <th>PARTY</th>
                  <th>RECEIPT AMOUNT</th>
                  <th>MODE</th>
                  <th>COLLECTED BY</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((receipt) => (
                  <tr key={receipt.id}>
                    <td>
                      <button
                        className="bill-register-reference"
                        aria-label={`View receipt ${receipt.voucher_no || receipt.sequence_no}`}
                        onClick={() => onOpenReceipt(receipt.id)}
                      >
                        {receipt.voucher_no || receipt.sequence_no}
                      </button>
                    </td>
                    <td>{formatDate(receipt.voucher_date)}</td>
                    <td>{receipt.party?.name || "Cash / General"}</td>
                    <td>{amount(receipt)}</td>
                    <td>{receipt.payment_mode || "—"}</td>
                    <td>
                      {receipt.handler?.name ||
                        receipt.generator?.name ||
                        "Not recorded"}
                    </td>
                    <td>{status(receipt)}</td>
                  </tr>
                ))}
                {!data.rows.length && (
                  <tr>
                    <td colSpan={7} className="empty-year">
                      {empty}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mobile-register-list">
            {data.rows.map((receipt) => (
              <button
                key={receipt.id}
                onClick={() => onOpenReceipt(receipt.id)}
              >
                <span>
                  <strong>
                    Receipt #{receipt.voucher_no || receipt.sequence_no}
                  </strong>
                  <small>{receipt.party?.name || "Cash / General"}</small>
                </span>
                <span className="mobile-register-amount">
                  <strong>{amount(receipt)}</strong>
                  <small>{formatDate(receipt.voucher_date)}</small>
                </span>
                <span className="mobile-register-meta">
                  <span>
                    {receipt.payment_mode} ·{" "}
                    {receipt.handler?.name ||
                      receipt.generator?.name ||
                      "Not recorded"}
                  </span>
                  <span>{status(receipt)} · View details ›</span>
                </span>
              </button>
            ))}
            {!data.rows.length && (
              <div className="dashboard-empty">{empty}</div>
            )}
          </div>
          {data.total > 0 && (
            <nav
              className="bill-register-pagination"
              aria-label="Payment receipt pages"
            >
              <span>
                Page {page} of {data.pages}
              </span>
              <div>
                <button
                  className="primary soft"
                  disabled={page === 1}
                  onClick={() => setPage(1)}
                >
                  First
                </button>
                <button
                  className="primary soft"
                  disabled={page === 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <button
                  className="primary soft"
                  disabled={page >= data.pages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
                <button
                  className="primary soft"
                  disabled={page >= data.pages}
                  onClick={() => setPage(data.pages)}
                >
                  Last
                </button>
              </div>
            </nav>
          )}
        </>
      )}
    </article>
  );
}
