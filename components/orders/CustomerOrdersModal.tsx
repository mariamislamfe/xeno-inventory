"use client";

// Opened from the 🔁 "3 طلبات" badge: every order of this customer, and whether
// they received it (J&T shipment status).
import React, { useEffect, useState } from "react";
import Link from "@/components/ui/AppLink";
import { Loader2, Package } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { receiptOf, REVIEW_LABEL, type CustomerOrderRow } from "@/lib/customer-orders";

interface Props {
  open: boolean;
  onClose: () => void;
  customerId: number | string;
  customerName: string;
  currentOrderId?: string;     // highlighted as "الطلب ده"
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("ar-EG", { year: "numeric", month: "short", day: "numeric" });
}

export function CustomerOrdersModal({ open, onClose, customerId, customerName, currentOrderId }: Props) {
  const [orders, setOrders] = useState<CustomerOrderRow[] | null>(null);
  const [err,    setErr]    = useState<string | null>(null);

  // Callers mount this only while it's open, so each opening loads fresh data
  useEffect(() => {
    let alive = true;
    fetch(`/api/customers/${customerId}/orders`)
      .then((r) => r.json())
      .then((d) => { if (!alive) return; if (d.error) throw new Error(d.error); setOrders(d.orders); })
      .catch(() => { if (alive) setErr("تعذر تحميل طلبات العميل"); });
    return () => { alive = false; };
  }, [customerId]);

  const counts = { received: 0, returned: 0, onTheWay: 0, notShipped: 0, cancelled: 0 };
  for (const o of orders ?? []) counts[receiptOf(o).group]++;

  return (
    <Modal open={open} onClose={onClose} title={`طلبات ${customerName}`} size="xl">
      {err ? (
        <p className="text-sm text-[var(--danger)] text-center py-8">{err}</p>
      ) : !orders ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
          <Loader2 size={16} className="animate-spin text-[var(--primary)]" /> جارٍ التحميل...
        </div>
      ) : orders.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)] text-center py-8">لا توجد طلبات لهذا العميل</p>
      ) : (
        <div className="space-y-3">
          {/* Summary */}
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span className="font-semibold text-[var(--text-primary)] me-1">{orders.length} طلب:</span>
            {counts.received   > 0 && <Badge variant="success" size="sm">استلم {counts.received}</Badge>}
            {counts.returned   > 0 && <Badge variant="danger"  size="sm">مرتجع {counts.returned}</Badge>}
            {counts.onTheWay   > 0 && <Badge variant="info"    size="sm">في الطريق {counts.onTheWay}</Badge>}
            {counts.notShipped > 0 && <Badge variant="neutral" size="sm">لسه ما اتشحنش {counts.notShipped}</Badge>}
            {counts.cancelled  > 0 && <Badge variant="neutral" size="sm">ملغي {counts.cancelled}</Badge>}
          </div>

          <ul className="space-y-2 max-h-[60vh] overflow-y-auto">
            {orders.map((o) => {
              const r = receiptOf(o);
              const rev = REVIEW_LABEL[o.status];
              const isCurrent = o.id === currentOrderId;
              return (
                <li key={o.id}
                  className={`rounded-[var(--radius-md)] border p-3 ${isCurrent ? "border-[var(--primary)] bg-[var(--primary-light)]" : "border-[var(--border-subtle)]"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Link href={`/dashboard/orders/${o.id}`} onClick={onClose}
                        className="font-mono text-xs font-bold text-[var(--primary)] hover:underline py-2" dir="ltr">
                        {o.orderNumber}
                      </Link>
                      {isCurrent && <span className="text-[10px] font-semibold text-[var(--primary)]">(الطلب ده)</span>}
                      <span className="text-[11px] text-[var(--text-muted)]">{fmtDate(o.createdAt)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={rev.tone} size="sm">{rev.label}</Badge>
                      <Badge variant={r.tone} size="sm" dot>{r.label}</Badge>
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-end justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      {o.items.length === 0 ? (
                        <p className="text-[11px] text-[var(--text-muted)]">—</p>
                      ) : o.items.map((it, i) => (
                        <p key={i} className="text-[11px] text-[var(--text-secondary)] flex items-start gap-1 break-words">
                          <Package size={11} className="mt-0.5 flex-shrink-0 text-[var(--text-muted)]" />
                          <span>
                            {it.name}{it.variant && <span className="opacity-60"> · {it.variant}</span>}
                            {it.quantity > 1 && <span className="font-semibold"> ×{it.quantity}</span>}
                          </span>
                        </p>
                      ))}
                    </div>
                    <div className="text-end">
                      <p className="text-xs font-bold text-[var(--text-primary)]">
                        <span dir="ltr">{o.total.toLocaleString("en-US")}</span> ج.م
                      </p>
                      {o.shipment?.trackingNumber && (
                        <p className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">{o.shipment.trackingNumber}</p>
                      )}
                      {o.shipment?.deliveredAt && (
                        <p className="text-[10px] text-[var(--success-text)]">اتسلم {fmtDate(o.shipment.deliveredAt)}</p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Modal>
  );
}
