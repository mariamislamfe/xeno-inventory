"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "@/components/ui/AppLink";
import { Printer, Loader2, RefreshCw, Search, CheckCircle2, CalendarDays, Package, X, XCircle, Truck, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { printOrderLabel, printOrderLabels } from "@/lib/print-label";
import { useConfirm } from "@/components/ui/ConfirmDialog";

// Shipped orders waiting for their J&T waybill to be printed. Printing goes through
// J&T's print API, which is what moves the order to "Printed" on the J&T side.
interface PrintRow {
  id:               string;
  shopify_order_id: number;
  order_number:     string;
  tracking_number:  string;
  customer_name:    string | null;
  phone:            string | null;
  city:             string | null;
  governorate:      string | null;
  status:           string | null;   // J&T status from the tracking sync ("pending" = not picked up yet)
  created_at:       string;
  shipped_at:       string | null;   // first J&T scan (pickup)
  items:            { sku: string; name: string; variant: string; qty: number }[];
}

// Day the order was shipped, in the viewer's local time (YYYY-MM-DD)
function localDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA");
}
function dayLabel(day: string) {
  const today = localDay(new Date().toISOString());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (day === today) return "النهارده";
  if (day === localDay(y.toISOString())) return "امبارح";
  return new Date(day + "T12:00:00").toLocaleDateString("ar-EG", { weekday: "short", day: "numeric", month: "short" });
}
const skuKey = (s: string) => s.trim().toUpperCase();

type Tab = "pending" | "printed";
// Has J&T picked it up from the warehouse? Any scan at all (pickup or later) = it left
type Stage = "" | "picked" | "warehouse";
const isPicked = (r: PrintRow) => !!r.status && r.status !== "pending";
const JT_STATUS: Record<string, string> = {
  picked_up: "Picked up", in_transit: "في الطريق", out_for_delivery: "مع المندوب",
  delivered: "اتسلم", returned: "مرتجع", failed: "مشكلة",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ar-EG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function PrintPage() {
  const [tab,        setTab]        = useState<Tab>("pending");
  const [rows,       setRows]       = useState<PrintRow[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [search,     setSearch]     = useState("");
  const [printingId, setPrintingId] = useState<number | null>(null);
  const [selected,   setSelected]   = useState<Set<string>>(new Set());
  const [bulk,       setBulk]       = useState<{ done: number; total: number } | null>(null);
  const [day,        setDay]        = useState("");   // "" = all days
  const [sku,        setSku]        = useState("");   // "" = all products
  const [stage,      setStage]      = useState<Stage>("");
  const [syncing,    setSyncing]    = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const { success, error } = useToast();

  async function fetchRows(t: Tab): Promise<PrintRow[]> {
    const res  = await fetch(`/api/print?printed=${t === "printed" ? 1 : 0}`);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error ?? "فشل التحميل");
    return data.shipments;
  }

  // Pull fresh J&T statuses (picked up or not) for exactly the orders on this page,
  // then refresh the list quietly
  async function syncJT(t: Tab, list: PrintRow[]) {
    const codes = list.filter((r) => r.tracking_number && !["delivered", "returned"].includes(r.status ?? "")).map((r) => r.tracking_number);
    if (!codes.length) return;
    setSyncing(true);
    try {
      const res  = await fetch("/api/shipments/sync", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ tracking_numbers: codes }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.updated > 0) setRows(await fetchRows(t));
    } catch { /* keep the statuses we have */ } finally {
      setSyncing(false);
    }
  }

  function reload(t: Tab) {
    setLoading(true);
    setSelected(new Set());
    fetchRows(t)
      .then((list) => { setRows(list); syncJT(t, list); })
      .catch((err) => { error("خطأ", String(err)); setRows([]); })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchRows("pending")
      .then((list) => { setRows(list); syncJT("pending", list); })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Days that have shipments, newest first, with counts (quick-pick chips)
  const days = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => { const d = localDay(r.created_at); m.set(d, (m.get(d) ?? 0) + 1); });
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  // SKUs in the current list (for the suggestions), counted in pieces
  const skus = useMemo(() => {
    const m = new Map<string, { label: string; pieces: number }>();
    rows.forEach((r) => r.items.forEach((i) => {
      if (!i.sku.trim()) return;
      const k = skuKey(i.sku);
      const cur = m.get(k) ?? { label: `${i.sku.trim()} — ${i.name}`, pieces: 0 };
      cur.pieces += i.qty;
      m.set(k, cur);
    }));
    return [...m.entries()].sort((a, b) => b[1].pieces - a[1].pieces);
  }, [rows]);

  const skuQuery = skuKey(sku);
  // exact SKU when it's one we know (NK2 shouldn't also pick NK20), else partial
  const skuExact = skuQuery !== "" && skus.some(([k]) => k === skuQuery);
  function hasSku(r: PrintRow) {
    return r.items.some((i) => skuExact ? skuKey(i.sku) === skuQuery : skuKey(i.sku).includes(skuQuery));
  }

  // Rows matching the other filters (the J&T picked-up counts are taken from these)
  const baseFiltered = useMemo(() => {
    const q = search.trim();
    return rows.filter((r) =>
      (!day || localDay(r.created_at) === day) &&
      (!skuQuery || hasSku(r)) &&
      (!q || [r.order_number, r.tracking_number, r.customer_name, r.phone].some((v) => v?.includes(q))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, day, skuQuery, skuExact]);
  const pickedCount = baseFiltered.filter(isPicked).length;
  const filtered = useMemo(() =>
    baseFiltered.filter((r) => !stage || (stage === "picked") === isPicked(r)),
  [baseFiltered, stage]);

  // Pieces of the chosen SKU across the filtered orders
  const skuPieces = skuQuery
    ? filtered.reduce((n, r) => n + r.items.filter((i) => skuExact ? skuKey(i.sku) === skuQuery : skuKey(i.sku).includes(skuQuery)).reduce((a, i) => a + i.qty, 0), 0)
    : 0;

  // Selected rows (or all shown rows) in one print job
  const selectedRows = filtered.filter((r) => selected.has(r.id));
  function toggle(id: string) {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  function toggleAll() {
    setSelected(selectedRows.length === filtered.length ? new Set() : new Set(filtered.map((r) => r.id)));
  }
  async function printMany(list: PrintRow[]) {
    if (!list.length) return;
    if (!(await confirm({
      title:        `طباعة ${list.length} بوليصة؟`,
      message:      `${list.length === 1 ? "البوليصة" : `الـ ${list.length} بوليصة`} هتتطبع وهتتعلّم Printed على J&T.`,
      confirmLabel: "طباعة",
    }))) return;
    setBulk({ done: 0, total: list.length });
    try {
      const { printed, failed } = await printOrderLabels(
        list.map((r) => r.shopify_order_id),
        (done, total) => setBulk({ done, total }),
      );
      const ok = new Set(printed);
      if (tab === "pending") setRows((prev) => prev.filter((r) => !ok.has(r.shopify_order_id)));
      setSelected(new Set(list.filter((r) => !ok.has(r.shopify_order_id)).map((r) => r.id)));
      if (printed.length) success("تمت الطباعة", `${printed.length} بوليصة — اتنقلوا لـ Printed على J&T`);
      if (failed.length) {
        const nums = failed.slice(0, 3).map((f) => list.find((r) => r.shopify_order_id === f.id)?.order_number).join("، ");
        error(`فشل ${failed.length} بوليصة`, `${nums}${failed.length > 3 ? " ..." : ""} — ${failed[0].error.slice(0, 120)}`);
      }
    } finally {
      setBulk(null);
    }
  }

  // Cancel the shipment on J&T (even if the label was printed) and set the order to ملغي
  async function cancelShipment(row: PrintRow) {
    if (!(await confirm({
      title:        `إلغاء شحنة ${row.order_number}؟`,
      message:      `الشحنة ${row.tracking_number} هتتلغي على J&T${tab === "printed" ? " (حتى لو البوليصة اتطبعت)" : ""} والطلب هيتحول لـ "ملغي" عندنا. لو المندوب استلمها خلاص، J&T ممكن ترفض.`,
      confirmLabel: "إلغاء الشحنة",
      danger:       true,
    }))) return;
    setPrintingId(row.shopify_order_id);
    try {
      const res  = await fetch("/api/shipments/cancel", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ shopify_order_id: row.shopify_order_id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error ?? "فشل الإلغاء");
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setSelected((prev) => { const n = new Set(prev); n.delete(row.id); return n; });
      if (data.warning) error("اتلغت على J&T", data.warning);
      else success("اتلغت الشحنة", `${row.order_number} — اتلغت على J&T والطلب بقى ملغي`);
    } catch (err) {
      error("فشل إلغاء الشحنة", err instanceof Error ? err.message : String(err));
    } finally {
      setPrintingId(null);
    }
  }

  async function printLabel(row: PrintRow) {
    if (!(await confirm({
      title:        `${tab === "pending" ? "طباعة" : "إعادة طباعة"} بوليصة ${row.order_number}؟`,
      message:      "البوليصة هتتطبع وهتتعلّم Printed على J&T.",
      confirmLabel: "طباعة",
    }))) return;
    setPrintingId(row.shopify_order_id);
    try {
      await printOrderLabel(row.shopify_order_id);
      if (tab === "pending") setRows((prev) => prev.filter((r) => r.id !== row.id));
      success("تمت الطباعة", `${row.order_number} — اتنقل لـ Printed على J&T`);
    } catch (err) {
      error("فشل الطباعة", err instanceof Error ? err.message : String(err));
    } finally {
      setPrintingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-page-title">الطباعة</h1>
          <p className="text-small mt-0.5">
            الطلبات المشحونة على J&T — بعد طباعة البوليصة الطلب بيتنقل لـ Printed عند J&T
          </p>
        </div>
        <Button variant="secondary" size="sm"
          icon={loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={14} />}
          onClick={() => reload(tab)} disabled={loading || syncing}>
          تحديث
        </Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {([["pending", "لم تُطبع"], ["printed", "تمت طباعتها"]] as const).map(([key, label]) => (
          <button key={key} onClick={() => { if (key !== tab) { setTab(key); setRows([]); reload(key); } }}
            className={`px-3 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-all ${
              tab === key ? "bg-[var(--primary)] text-white" : "bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}>
            {label}{tab === key && !loading ? ` (${rows.length})` : ""}
          </button>
        ))}
        {filtered.length > 0 && (
          <Button size="sm" variant="primary" disabled={bulk !== null || printingId !== null}
            icon={bulk ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
            onClick={() => printMany(selectedRows.length ? selectedRows : filtered)}>
            {bulk
              ? `جارٍ جلب البوالص ${bulk.done} / ${bulk.total}`
              : selectedRows.length
                ? `طباعة المحدد (${selectedRows.length})`
                : `طباعة الكل (${filtered.length})`}
          </Button>
        )}
        <div className="relative mr-auto w-full sm:w-64">
          <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            className="form-input pr-9" placeholder="رقم الطلب / التتبع / العميل" />
        </div>
      </div>

      {/* Day + product filters — "طباعة الكل" prints exactly what's shown */}
      <div className="card p-3 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Truck size={15} className="text-[var(--text-muted)]" />
          <span className="text-xs font-semibold text-[var(--text-secondary)]">J&T:</span>
          {([
            ["",          `الكل (${baseFiltered.length})`],
            ["picked",    `J&T استلمتها — Picked up (${pickedCount})`],
            ["warehouse", `لسه في المخزن (${baseFiltered.length - pickedCount})`],
          ] as const).map(([key, label]) => (
            <button key={key} onClick={() => setStage(key)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                stage === key
                  ? key === "picked" ? "bg-[var(--success)] text-white" : key === "warehouse" ? "bg-[var(--warning)] text-white" : "bg-[var(--primary)] text-white"
                  : "bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}>
              {label}
            </button>
          ))}
          {syncing && (
            <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <Loader2 size={12} className="animate-spin" /> بنحدّث الحالة من J&T...
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <CalendarDays size={15} className="text-[var(--text-muted)]" />
          <span className="text-xs font-semibold text-[var(--text-secondary)]">اليوم:</span>
          <button onClick={() => setDay("")}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${!day ? "bg-[var(--primary)] text-white" : "bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}>
            كل الأيام
          </button>
          {days.slice(0, 8).map(([d, n]) => (
            <button key={d} onClick={() => setDay(day === d ? "" : d)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${day === d ? "bg-[var(--primary)] text-white" : "bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}>
              {dayLabel(d)} ({n})
            </button>
          ))}
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)}
            className="form-input w-auto py-1 text-xs" title="اختار يوم من الكالندر" />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Package size={15} className="text-[var(--text-muted)]" />
          <span className="text-xs font-semibold text-[var(--text-secondary)]">المنتج (SKU):</span>
          <div className="relative w-full sm:w-72">
            <input value={sku} onChange={(e) => setSku(e.target.value)} list="print-skus"
              className="form-input py-1 text-xs pl-8" placeholder="اكتب أو اختار الكود — مثلاً NK2" dir="ltr" />
            {sku && (
              <button onClick={() => setSku("")} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--danger)]" title="مسح">
                <X size={13} />
              </button>
            )}
            <datalist id="print-skus">
              {skus.map(([k, v]) => <option key={k} value={k}>{v.label} ({v.pieces} قطعة)</option>)}
            </datalist>
          </div>
          {skuQuery && (
            <span className="text-xs text-[var(--text-secondary)]">
              {filtered.length} طلب — {skuPieces} قطعة {skuExact ? "" : "(بحث جزئي)"}
            </span>
          )}
        </div>
      </div>

      <div className="card">
        {loading ? (
          <div className="flex items-center justify-center gap-3 p-16">
            <Loader2 size={22} className="animate-spin text-[var(--primary)]" />
            <p className="text-sm text-[var(--text-muted)]">جارٍ التحميل...</p>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={tab === "pending" ? <CheckCircle2 size={28} /> : <Printer size={28} />}
            title={rows.length && (day || sku || stage) ? "مفيش طلبات بالفلتر ده" : tab === "pending" ? "مفيش بوالص مستنية طباعة" : "لا توجد بوالص مطبوعة"}
            description={tab === "pending" ? "أي طلب يتشحن على J&T هيظهر هنا لحد ما تطبعي البوليصة" : ""}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-10 text-center">
                    <input type="checkbox" className="rounded" disabled={bulk !== null}
                      checked={filtered.length > 0 && selectedRows.length === filtered.length}
                      onChange={toggleAll} />
                  </th>
                  <th>رقم الطلب</th>
                  <th>العميل</th>
                  <th>الهاتف</th>
                  <th>المنتجات</th>
                  <th>رقم التتبع</th>
                  <th>حالة J&T</th>
                  <th>تاريخ الشحن</th>
                  <th className="text-center">البوليصة</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className={selected.has(r.id) ? "bg-(--primary-light)" : ""}>
                    <td className="text-center">
                      <input type="checkbox" className="rounded" disabled={bulk !== null}
                        checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                    </td>
                    <td>
                      <Link href={`/dashboard/orders/${r.shopify_order_id}`}
                        className="text-xs font-bold text-[var(--primary)] hover:underline">
                        {r.order_number}
                      </Link>
                    </td>
                    <td className="text-xs">{r.customer_name ?? "—"}</td>
                    <td className="text-xs" dir="ltr">{r.phone ?? "—"}</td>
                    {/* One chip per item; chips wrap onto new lines, so a big order grows down, not sideways */}
                    <td className="min-w-[120px] max-w-[220px]">
                      {r.items.length ? (
                        <div className="flex flex-wrap gap-1" dir="ltr">
                          {r.items.map((i, k) => (
                            <span key={k} title={`${i.name}${i.variant ? ` (${i.variant})` : ""}`}
                              className="inline-block max-w-full truncate rounded bg-[var(--bg-base)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10.5px] font-semibold leading-tight">
                              {i.sku || i.name} ×{i.qty}
                            </span>
                          ))}
                        </div>
                      ) : <span className="text-[11px] text-[var(--text-muted)]">—</span>}
                    </td>
                    <td><span className="font-mono text-xs font-semibold">{r.tracking_number}</span></td>
                    <td>
                      {isPicked(r) ? (
                        <span className="inline-flex flex-col items-start gap-0.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-light)] text-[var(--success)] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap">
                            <Truck size={12} /> {JT_STATUS[r.status ?? ""] ?? "Picked up"}
                          </span>
                          {r.shipped_at && <span className="text-[10px] text-[var(--text-muted)] whitespace-nowrap">{formatDate(r.shipped_at)}</span>}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-light)] text-[var(--warning)] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap">
                          <Warehouse size={12} /> لسه في المخزن
                        </span>
                      )}
                    </td>
                    <td><span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">{formatDate(r.created_at)}</span></td>
                    <td className="text-center">
                      <div className="flex items-center justify-center gap-1.5">
                      <Button size="sm" variant={tab === "pending" ? "primary" : "secondary"}
                        icon={printingId === r.shopify_order_id ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
                        disabled={printingId !== null}
                        onClick={() => printLabel(r)}>
                        {tab === "pending" ? "طباعة البوليصة" : "إعادة طباعة"}
                      </Button>
                      <button title="إلغاء الشحنة على J&T" disabled={printingId !== null || bulk !== null}
                        onClick={() => cancelShipment(r)}
                        className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--danger-light)] hover:text-[var(--danger)] transition-colors disabled:opacity-40">
                        <XCircle size={16} />
                      </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
