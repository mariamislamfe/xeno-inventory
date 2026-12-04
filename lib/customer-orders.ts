// Shared by /api/customers/[id]/orders and the CustomerOrdersModal (no server imports).
import type { ReviewStatus } from "@/lib/order-status";

export interface CustomerOrderRow {
  id: string;
  orderNumber: string;
  createdAt: string;
  total: number;
  items: { name: string; variant: string; quantity: number }[];
  status: ReviewStatus;          // "cancelled" also when cancelled in Shopify itself
  shipment: {
    status: string;              // pending | picked_up | in_transit | out_for_delivery | delivered | returned | failed
    trackingNumber: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
  } | null;
}

type Tone = "success" | "danger" | "warning" | "info" | "neutral" | "orange";

/** Did the customer receive it? One answer per order, from its shipment and status. */
export function receiptOf(o: CustomerOrderRow): { label: string; tone: Tone; group: "received" | "returned" | "onTheWay" | "notShipped" | "cancelled" } {
  const s = o.shipment?.status;
  if (s === "delivered")        return { label: "✓ استلمه",        tone: "success", group: "received" };
  if (s === "returned")         return { label: "↩ مرتجع",         tone: "danger",  group: "returned" };
  if (s === "failed")           return { label: "فشل التسليم",      tone: "danger",  group: "returned" };
  if (s === "out_for_delivery") return { label: "مع المندوب",       tone: "orange",  group: "onTheWay" };
  if (s === "in_transit" || s === "picked_up") return { label: "في الطريق", tone: "info", group: "onTheWay" };
  if (s === "pending")          return { label: "اتشحن، لسه ما اتسلمش للمندوب", tone: "warning", group: "onTheWay" };
  if (o.status === "cancelled") return { label: "ملغي",             tone: "neutral", group: "cancelled" };
  return { label: "لسه ما اتشحنش", tone: "neutral", group: "notShipped" };
}

export const REVIEW_LABEL: Record<ReviewStatus, { label: string; tone: Tone }> = {
  new:       { label: "جديد",   tone: "warning" },
  waiting:   { label: "انتظار", tone: "info"    },
  postponed: { label: "مؤجل",   tone: "neutral" },
  confirmed: { label: "مكتمل",  tone: "success" },
  cancelled: { label: "ملغي",   tone: "danger"  },
};
