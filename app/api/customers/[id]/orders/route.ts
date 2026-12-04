// All orders of one Shopify customer, each with its J&T shipment status from our
// `shipments` table — answers "the customer has 3 orders: which ones, and did they
// receive them?" (used by the 🔁 "3 طلبات" badge in the orders list).
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/client";
import { currentQty, orderTotal } from "@/lib/shopify/orders";
import { reviewStatus } from "@/lib/order-status";
import type { CustomerOrderRow } from "@/lib/customer-orders";

const SHOP    = process.env.SHOPIFY_SHOP;
const TOKEN   = process.env.SHOPIFY_ACCESS_TOKEN;
const VERSION = process.env.SHOPIFY_API_VERSION ?? "2026-07";

export const revalidate = 0;

interface RawOrder {
  id: number;
  name: string;
  created_at: string;
  cancelled_at: string | null;
  tags: string;
  total_price?: string | null;
  current_total_price?: string | null;
  line_items: { title: string; variant_title: string | null; quantity: number; current_quantity?: number | null }[];
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!SHOP || !TOKEN) return NextResponse.json({ error: "Shopify not configured" }, { status: 503 });
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) return NextResponse.json({ error: "Invalid customer id" }, { status: 400 });

  try {
    const fields = "id,name,created_at,cancelled_at,tags,total_price,current_total_price,line_items";
    const resp = await fetch(
      `https://${SHOP}/admin/api/${VERSION}/orders.json?customer_id=${id}&status=any&limit=50&fields=${fields}`,
      { headers: { "X-Shopify-Access-Token": TOKEN }, cache: "no-store" },
    );
    if (!resp.ok) return NextResponse.json({ error: await resp.text() }, { status: resp.status });
    const { orders } = (await resp.json()) as { orders: RawOrder[] };

    // Shipments for these orders (one row per order)
    const ids = orders.map((o) => o.id);
    const ships = new Map<number, { status: string; tracking_number: string | null; shipped_at: string | null; delivered_at: string | null }>();
    if (ids.length) {
      const { data } = await supabaseAdmin
        .from("shipments")
        .select("shopify_order_id, status, tracking_number, shipped_at, delivered_at")
        .in("shopify_order_id", ids);
      for (const s of data ?? []) ships.set(Number(s.shopify_order_id), s);
    }

    const rows: CustomerOrderRow[] = orders
      .map((o) => {
        const s = ships.get(o.id);
        return {
          id:           String(o.id),
          orderNumber:  o.name,
          createdAt:    o.created_at,
          total:        orderTotal(o),
          items:        o.line_items
            .filter((li) => currentQty(li) > 0)
            .map((li) => ({ name: li.title, variant: li.variant_title ?? "", quantity: currentQty(li) })),
          status:       o.cancelled_at ? "cancelled" : reviewStatus((o.tags ?? "").split(",")),
          shipment:     s ? { status: s.status, trackingNumber: s.tracking_number, shippedAt: s.shipped_at, deliveredAt: s.delivered_at } : null,
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return NextResponse.json({ orders: rows });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
