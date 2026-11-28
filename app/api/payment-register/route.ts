import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "../../../lib/supabase-server";
import { getBusinessContext } from "../../../lib/company-context";
import { requireFeature } from "../../../lib/feature-access";
import {
  loadPaymentRegister,
  paymentRegisterOptions,
} from "../../../lib/payment-register";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await requireFeature("accounting");
    const db = getSupabaseAdmin();
    if (!db) throw new Error("Supabase server configuration is missing");
    const { company } = await getBusinessContext(db),
      params = new URL(request.url).searchParams;
    let options;
    try {
      options = paymentRegisterOptions(params);
    } catch (error) {
      return NextResponse.json(
        { error: (error as Error).message },
        { status: 400 },
      );
    }
    const fiscalYearId = params.get("fy");
    if (!fiscalYearId)
      return NextResponse.json(
        { error: "Select a fiscal year" },
        { status: 400 },
      );
    const year = await db
      .from("fiscal_years")
      .select("id")
      .eq("company_id", company.id)
      .eq("id", fiscalYearId)
      .maybeSingle();
    if (year.error) throw year.error;
    if (!year.data)
      return NextResponse.json(
        { error: "Fiscal year not found in this company" },
        { status: 404 },
      );
    return NextResponse.json(
      await loadPaymentRegister(db, company.id, year.data.id, options),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          (error as Error)?.message ||
          "Payment receipt register could not load",
      },
      { status: 500 },
    );
  }
}
