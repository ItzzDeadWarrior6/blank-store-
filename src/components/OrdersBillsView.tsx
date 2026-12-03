import React, { useEffect, useState } from 'react';
import { Download, FileText, Printer, Send } from 'lucide-react';
import { apiRequest } from '../api';
import type { BillData, CustomerSession, OrderRecord, ShopInfo } from '../types';
import { downloadDataUrl, renderReceiptPng } from '../utils/receiptCanvas';

interface OrdersBillsViewProps {
  shopInfo: ShopInfo;
  customer: CustomerSession | null;
  onRequireLogin: () => void;
}

export const OrdersBillsView: React.FC<OrdersBillsViewProps> = ({
  shopInfo,
  customer,
  onRequireLogin,
}) => {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeBill, setActiveBill] = useState<BillData | null>(null);
  const [receiptPngUrl, setReceiptPngUrl] = useState('');
  const [refInputs, setRefInputs] = useState<Record<number, string>>({});
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadOrders = () => {
    if (!customer) return;
    setLoading(true);
    apiRequest<{ orders: OrderRecord[] }>('/api/customer/orders', { token: customer.token })
      .then((res) => {
        setOrders(res.orders);
        if (res.orders.length > 0 && !activeBill) {
          apiRequest<{ bill: BillData }>(`/api/customer/orders/${res.orders[0].id}/bill`, {
            token: customer.token,
          })
            .then((billRes) => setActiveBill(billRes.bill))
            .catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOrders();
  }, [customer]);

  useEffect(() => {
    if (!activeBill) {
      setReceiptPngUrl('');
      return;
    }
    renderReceiptPng({
      shopName: activeBill.shopName,
      logoUrl: shopInfo.logoUrl,
      currency: activeBill.currency,
      invoiceNumber: activeBill.invoiceNumber,
      customer: activeBill.customer_username,
      orderType: activeBill.order_type,
      status: activeBill.status,
      paymentRef: activeBill.payment_reference,
      createdAt: activeBill.created_at,
      items: activeBill.items,
      discountCode: activeBill.discount_code,
      discountAmount: activeBill.discount_amount,
      total: activeBill.total,
      notes: activeBill.notes,
    })
      .then(setReceiptPngUrl)
      .catch(() => setReceiptPngUrl(''));
  }, [activeBill, shopInfo.logoUrl]);

  if (!customer) {
    return (
      <div className="mx-auto max-w-xl px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-white">My Orders &amp; Invoices</h1>
        <p className="mt-2 text-sm text-slate-400">
          Sign in with your Discord account to check your order history, submit payment references, and download PNG invoices.
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="mt-6 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  const handleOpenBill = async (orderId: number) => {
    setError('');
    try {
      const res = await apiRequest<{ bill: BillData }>(`/api/customer/orders/${orderId}/bill`, {
        token: customer.token,
      });
      setActiveBill(res.bill);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bill.');
    }
  };

  const handleSubmitRef = async (orderId: number) => {
    const ref = (refInputs[orderId] || '').trim();
    if (ref.length < 3) {
      setError('Payment reference must be at least 3 characters.');
      return;
    }
    setError('');
    setFeedback('');
    try {
      await apiRequest(`/api/customer/orders/${orderId}/payment-ref`, {
        method: 'POST',
        token: customer.token,
        body: { reference: ref },
      });
      setFeedback(`Payment reference submitted for Order #${orderId}.`);
      loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit payment reference.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-10 space-y-8">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            My Orders &amp; Invoices
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Account: <span className="text-white font-medium">{customer.username}</span> ·{' '}
            <span className="font-mono-tabular">{orders.length}</span>{' '}
            {orders.length === 1 ? 'order' : 'orders'}
          </p>
        </div>
      </div>

      {error && (
        <div className="no-print rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="no-print rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Orders List */}
        <div className="no-print lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#12151B] overflow-hidden">
          {loading ? (
            <p className="p-8 text-sm text-slate-400">Loading your orders...</p>
          ) : orders.length === 0 ? (
            <p className="p-8 text-sm text-slate-400">
              No orders placed yet. Add items from the shop to get started.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {orders.map((order) => (
                <div key={order.id} className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="font-mono-tabular text-sm font-semibold text-white">
                        Order #{order.id} · {order.order_type === 'manual_ticket' ? 'Manual Ticket' : 'Auto-Buy'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {order.created_at.slice(0, 10)} · Status: <span className="text-slate-200">{order.status}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular text-base font-semibold text-white">
                        {shopInfo.currency}
                        {order.total.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenBill(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D11] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white transition-colors cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>View Bill</span>
                      </button>
                    </div>
                  </div>

                  <div className="text-xs text-slate-400 space-y-1">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>
                          {item.product_name} × {item.quantity}
                        </span>
                        <span className="font-mono-tabular">
                          {shopInfo.currency}
                          {(item.unit_price * item.quantity).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {['awaiting_payment', 'ticket_open'].includes(order.status) && (
                    <div className="flex items-center gap-2 pt-2">
                      <input
                        type="text"
                        value={refInputs[order.id] || ''}
                        onChange={(e) =>
                          setRefInputs((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder="Enter transaction ID / payment reference..."
                        className="flex-1 rounded-lg border border-white/10 bg-[#0B0D11] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmitRef(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Submit Ref</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bill / Invoice Preview Panel */}
        <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#12151B] p-6">
          {activeBill ? (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
                <div>
                  <div className="flex items-center gap-3">
                    <p className="font-mono-tabular text-xs text-blue-400">
                      {activeBill.invoiceNumber}
                    </p>
                    <span
                      className={`border-2 px-2 py-0.5 font-mono-tabular text-[11px] font-bold tracking-wider ${
                        ['completed', 'paid'].includes(activeBill.status.toLowerCase())
                          ? 'border-emerald-500 text-emerald-400'
                          : 'border-red-500 text-red-400'
                      }`}
                    >
                      {['completed', 'paid'].includes(activeBill.status.toLowerCase())
                        ? 'PAID'
                        : 'UNPAID'}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-xl font-bold text-white">
                    {activeBill.shopName} Receipt
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Customer: {activeBill.customer_username} · {activeBill.created_at.slice(0, 10)}
                  </p>
                </div>
                <div className="no-print flex items-center gap-2">
                  {receiptPngUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadDataUrl(receiptPngUrl, `${activeBill.invoiceNumber}.png`)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PNG</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D11] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-sm">
                {activeBill.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-slate-300">
                    <span>
                      {item.product_name} × {item.quantity}
                    </span>
                    <span className="font-mono-tabular">
                      {activeBill.currency}
                      {(item.unit_price * item.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-white/[0.08] pt-4 space-y-1.5 text-sm">
                {activeBill.discount_amount > 0 && (
                  <div className="flex justify-between text-slate-400">
                    <span>Discount ({activeBill.discount_code})</span>
                    <span className="font-mono-tabular">
                      -{activeBill.currency}
                      {activeBill.discount_amount.toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-white">
                  <span>Total Paid / Due</span>
                  <span className="font-mono-tabular">
                    {activeBill.currency}
                    {activeBill.total.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-400 pt-1">
                  <span>Status</span>
                  <span>{activeBill.status}</span>
                </div>
                {activeBill.payment_reference && (
                  <div className="flex justify-between text-xs text-slate-400">
                    <span>Payment Reference</span>
                    <span className="font-mono-tabular">{activeBill.payment_reference}</span>
                  </div>
                )}
              </div>

              {activeBill.manualDeliveryNote && (
                <div className="border-t border-white/[0.08] pt-4">
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-amber-300">
                      Manual Delivery Instructions
                    </p>
                    <p className="text-xs leading-relaxed text-amber-100">
                      {activeBill.manualDeliveryNote}
                    </p>
                  </div>
                </div>
              )}

              {activeBill.deliveredItems.length > 0 && (
                <div className="border-t border-white/[0.08] pt-4">
                  <p className="text-xs font-semibold text-emerald-400">
                    Delivered Digital Credentials
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {activeBill.deliveredItems.map((cred, idx) => (
                      <pre
                        key={idx}
                        className="overflow-x-auto rounded-lg border border-white/10 bg-[#0B0D11] p-2.5 font-mono-tabular text-xs text-slate-200"
                      >
                        {cred}
                      </pre>
                    ))}
                  </div>
                </div>
              )}
              {receiptPngUrl && (
                <div className="no-print border-t border-white/[0.08] pt-4 space-y-2">
                  <p className="text-xs font-medium text-slate-400">
                    Official Receipt Image Preview
                  </p>
                  <img
                    src={receiptPngUrl}
                    alt={`Receipt ${activeBill.invoiceNumber}`}
                    className="w-full rounded-lg border border-white/10"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="py-12 text-center">
              <FileText className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-3 text-sm font-medium text-white">No invoice selected</p>
              <p className="mt-1 text-xs text-slate-400">
                Select any order on the left to view or download its invoice.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
