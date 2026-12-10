import { NextRequest, NextResponse } from "next/server";
import { logOrderAction } from "@/lib/audit";
import { normalizeOrder } from "@/lib/shopify/orders";
import type { ShopifyOrderRaw } from "@/lib/shopify/orders";
import { withShipmentTracking } from "@/lib/shipments";
import { withCustomerCountsAndActions } from "@/lib/shopify/customer-counts";
import { GOV_EN } from "@/lib/shopify/provinces";

const SHOP    = process.env.SHOPIFY_SHOP;
const TOKEN   = process.env.SHOPIFY_ACCESS_TOKEN;
const VERSION = process.env.SHOPIFY_API_VERSION ?? "2026-07";

function shopifyUrl(id: string) {
  return `https://${SHOP}/admin/api/${VERSION}/orders/${id}.json`;
}

function headers() {
  return { "X-Shopify-Access-Token": TOKEN!, "Content-Type": "application/json" };
}

// ── GET /api/shopify/orders/[id] ─────────────────────────────────────────────
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!SHOP || !TOKEN) return NextResponse.json({ error: "Shopify not configured" }, { status: 503 });

  try {
    const resp = await fetch(shopifyUrl(id), { headers: headers(), cache: "no-store" });
    if (!resp.ok) return NextResponse.json({ error: `Shopify ${resp.status}` }, { status: resp.status });

    const data  = await resp.json() as { order: ShopifyOrderRaw };
    const [order] = await withCustomerCountsAndActions(await withShipmentTracking([normalizeOrder(data.order)]));
    return NextResponse.json({ order });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

// ── PUT /api/shopify/orders/[id] ─────────────────────────────────────────────
// Body: { note?, tags?, phone?, address1?, city?, province?, name? }
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!SHOP || !TOKEN) return NextResponse.json({ error: "Shopify not configured" }, { status: 503 });

  const body = await req.json();
  const { note, tags, phone, address1, city, province } = body;

  // Customer name: trimmed, single-spaced, max 100 chars. Shopify derives the
  // display name from first_name/last_name, so both are set (first word / rest).
  let name: string | undefined;
  if (body.name !== undefined) {
    if (typeof body.name !== "string") return NextResponse.json({ error: "اسم العميل غير صالح" }, { status: 400 });
    name = body.name.trim().replace(/\s+/g, " ");
    if (!name)            return NextResponse.json({ error: "اسم العميل مطلوب" }, { status: 400 });
    if (name.length > 100) return NextResponse.json({ error: "اسم العميل طويل جدًا" }, { status: 400 });
  }

  // Build Shopify order update payload
  interface UpdatePayload {
    id: string;
    note?: string;
    tags?: string;
    shipping_address?: Record<string, string>;
  }
  const update: UpdatePayload = { id };
  if (note   !== undefined) update.note = note;
  if (tags   !== undefined) update.tags = Array.isArray(tags) ? tags.join(",") : tags;

  const addrFields: Record<string, string> = {};
  if (phone)    addrFields.phone    = phone;
  if (address1) addrFields.address1 = address1;
  if (city)     addrFields.city     = city;
  if (province) addrFields.province = GOV_EN[province] ?? province;
  if (name) {
    const [first, ...rest] = name.split(" ");
    addrFields.first_name = first;
    addrFields.last_name  = rest.join(" ");
  }
  if (Object.keys(addrFields).length) update.shipping_address = addrFields;

  try {
    const resp = await fetch(shopifyUrl(id), {
      method:  "PUT",
      headers: headers(),
      body:    JSON.stringify({ order: update }),
    });
    if (!resp.ok) {
      const text = await resp.text();
      return NextResponse.json({ error: text }, { status: resp.status });
    }
    const data  = await resp.json() as { order: ShopifyOrderRaw };
    const order = normalizeOrder(data.order);
    const changed = [phone && "الهاتف", (address1 || city || province) && "العنوان", name && "الاسم", note !== undefined && "الملاحظات", tags !== undefined && "التاجز"]
      .filter(Boolean).join("، ");
    await logOrderAction(id, "edit", `عدّل بيانات ${order.orderNumber}${changed ? ` (${changed})` : ""}`);
    return NextResponse.json({ ok: true, order });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
