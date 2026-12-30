import { NextRequest, NextResponse } from "next/server";
import { getShippingRate } from "@/lib/shopify/shipping-rates";

// GET /api/shopify/shipping-rates?province=&total= — price shown in the create-order form
export async function GET(req: NextRequest) {
  const province = req.nextUrl.searchParams.get("province") ?? "";
  const total    = parseFloat(req.nextUrl.searchParams.get("total") ?? "0") || 0;
  const { rate, title } = await getShippingRate(province, total);
  return NextResponse.json({ rate, title });
}
