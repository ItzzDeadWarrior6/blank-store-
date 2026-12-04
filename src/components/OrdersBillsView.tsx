import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Printer,
  Send,
} from 'lucide-react';
import { apiRequest } from '../api';
import type {
  BillData,
  CheckoutPaymentMethod,
  CryptoCurrency,
  CustomerSession,
  OrderRecord,
  ShopInfo,
} from '../types';
import { downloadDataUrl, renderReceiptPng } from '../utils/receiptCanvas';
import { CRYPTO_OPTIONS, CryptoIcon, formatPaymentMethodLabel, isCryptoCode } from './CryptoIcons';

interface OrdersBillsViewProps {
  shopInfo: ShopInfo;
  customer: CustomerSession | null;
  stripeCheckoutUrls?: Record<number, string>;
  onStripeUrlCreated?: (orderId: number, url: string) => void;
  onRequireLogin: () => void;
}

export const OrdersBillsView: React.FC<OrdersBillsViewProps> = ({
  shopInfo,
  customer,
  stripeCheckoutUrls = {},
  onStripeUrlCreated,
  onRequireLogin,
}) => {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeBill, setActiveBill] = useState<BillData | null>(null);
  const [receiptPngUrl, setReceiptPngUrl] = useState('');
  const [refInputs, setRefInputs] = useState<Record<number, string>>({});
  const [orderMethodChoices, setOrderMethodChoices] = useState<
    Record<number, CheckoutPaymentMethod>
  >({});
  const [localStripeUrls, setLocalStripeUrls] = useState<Record<number, string>>({});
  const [stripeBusyOrderId, setStripeBusyOrderId] = useState<number | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const cryptoAddresses = shopInfo.cryptoAddresses || { LTC: '', BTC: '', ETH: '', SOL: '' };
  const stripeEnabled = Boolean(shopInfo.stripeEnabled);

  const loadOrders = (refreshBillId?: number) => {
    if (!customer) return;
    setLoading(true);
    apiRequest<{ orders: OrderRecord[] }>('/api/customer/orders', { token: customer.token })
      .then((res) => {
        setOrders(res.orders);
        setOrderMethodChoices((prev) => {
          const next = { ...prev };
          for (const ord of res.orders) {
            const pm = String(ord.payment_method || '').trim().toUpperCase();
            if (!next[ord.id]) {
              if (pm === 'STRIPE') next[ord.id] = 'STRIPE';
              else if (isCryptoCode(pm)) next[ord.id] = pm as CryptoCurrency;
            }
          }
          return next;
        });

        const targetBillId = refreshBillId || activeBill?.id || (res.orders[0]?.id ?? 0);
        if (targetBillId) {
          apiRequest<{ bill: BillData }>(`/api/customer/orders/${targetBillId}/bill`, {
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
      paymentMethod: activeBill.payment_method,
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
        <h1 className="font-display text-2xl font-extrabold text-[#FAFAFA]">
          My Orders &amp; Invoices
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in with your Discord account to check your order history, select crypto payment, submit transaction IDs, and download PNG invoices.
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="mt-6 rounded bg-[#FAFAFA] px-5 py-2.5 text-sm font-bold text-[#09090B] hover:bg-zinc-200 transition-colors cursor-pointer"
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

  const handleCopyOrderWallet = async (orderId: number, address: string) => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopiedOrderId(orderId);
      window.setTimeout(() => setCopiedOrderId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmitRef = async (order: OrderRecord) => {
    const rawChoice =
      orderMethodChoices[order.id] ||
      (isCryptoCode(order.payment_method)
        ? (order.payment_method.toUpperCase() as CryptoCurrency)
        : null);

    if (!rawChoice || rawChoice === 'STRIPE') {
      setError('Select a cryptocurrency (LTC, BTC, ETH, or SOL) before submitting a TXID.');
      return;
    }

    const ref = (refInputs[order.id] || '').trim();
    if (ref.length < 3) {
      setError('Transaction ID / payment reference must be at least 3 characters.');
      return;
    }
    setError('');
    setFeedback('');
    try {
      await apiRequest(`/api/customer/orders/${order.id}/payment-ref`, {
        method: 'POST',
        token: customer.token,
        body: { paymentMethod: rawChoice, reference: ref },
      });
      setFeedback(`Payment reference (${rawChoice}) submitted for Order #${order.id}.`);
      loadOrders(order.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit payment reference.');
    }
  };

  const handleCreateStripeLink = async (order: OrderRecord) => {
    setError('');
    setFeedback('');
    setStripeBusyOrderId(order.id);
    try {
      const res = await apiRequest<{ checkoutUrl: string; stripeSessionId: string }>(
        `/api/customer/orders/${order.id}/stripe-session`,
        { method: 'POST', token: customer.token }
      );
      setLocalStripeUrls((prev) => ({ ...prev, [order.id]: res.checkoutUrl }));
      onStripeUrlCreated?.(order.id, res.checkoutUrl);
      setFeedback(`Stripe Checkout link ready for Order #${order.id}. Click "Open Stripe Checkout" below.`);
      loadOrders(order.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Stripe Checkout link.');
    } finally {
      setStripeBusyOrderId(null);
    }
  };

  const handleVerifyStripeOrder = async (order: OrderRecord) => {
    setError('');
    setFeedback('');
    setStripeBusyOrderId(order.id);
    try {
      const res = await apiRequest<{ ok: boolean; alreadyCompleted?: boolean; deliveredCount?: number }>(
        `/api/customer/orders/${order.id}/verify-stripe`,
        {
          method: 'POST',
          token: customer.token,
          body: { sessionId: order.stripe_session_id || '' },
        }
      );
      setFeedback(
        res.alreadyCompleted
          ? `Order #${order.id} is already paid & completed.`
          : `Stripe payment confirmed for Order #${order.id}! Check your invoice & delivery.`
      );
      loadOrders(order.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stripe verification check failed.');
    } finally {
      setStripeBusyOrderId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-10 space-y-8">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#FAFAFA]">
            My Orders &amp; Invoices
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Account: <span className="text-[#FAFAFA] font-semibold">{customer.username}</span> ·{' '}
            <span className="font-mono-tabular">{orders.length}</span>{' '}
            {orders.length === 1 ? 'order' : 'orders'}
          </p>
        </div>
      </div>

      {error && (
        <div className="no-print rounded border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="no-print rounded border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Orders List */}
        <div className="no-print lg:col-span-7 rounded-md border border-white/[0.09] bg-[#111114] overflow-hidden">
          {loading ? (
            <p className="p-8 text-sm text-zinc-400">Loading your orders...</p>
          ) : orders.length === 0 ? (
            <p className="p-8 text-sm text-zinc-400">
              No orders placed yet. Add items from the shop to get started.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {orders.map((order) => {
                const pmUpper = String(order.payment_method || '').trim().toUpperCase();
                const chosenMethod: CheckoutPaymentMethod | null =
                  orderMethodChoices[order.id] ||
                  (pmUpper === 'STRIPE'
                    ? 'STRIPE'
                    : isCryptoCode(pmUpper)
                      ? (pmUpper as CryptoCurrency)
                      : null);
                const chosenCrypto = isCryptoCode(chosenMethod) ? chosenMethod : null;
                const chosenAddr = chosenCrypto ? (cryptoAddresses[chosenCrypto] || '').trim() : '';
                const isStripeChosen = chosenMethod === 'STRIPE';
                const activeStripeUrl =
                  stripeCheckoutUrls[order.id] || localStripeUrls[order.id] || '';
                const busyStripe = stripeBusyOrderId === order.id;

                return (
                  <div key={order.id} className="p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="font-mono-tabular text-sm font-semibold text-[#FAFAFA]">
                          Order #{order.id} ·{' '}
                          {order.order_type === 'manual_ticket' ? 'Manual Ticket' : 'Auto-Buy'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                          <span>{order.created_at.slice(0, 10)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Status: <span className="text-zinc-200">{order.status}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1.5 font-mono-tabular text-amber-400">
                            <CryptoIcon
                              code={order.payment_method || ''}
                              className="h-3.5 w-3.5 shrink-0"
                            />
                            <span>{formatPaymentMethodLabel(order.payment_method)}</span>
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono-tabular text-base font-bold text-[#FAFAFA]">
                          {shopInfo.currency}
                          {order.total.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenBill(order.id)}
                          className="inline-flex items-center gap-1.5 rounded border border-white/20 bg-[#09090B] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-white/40 hover:text-white transition-colors cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>View Bill</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-zinc-400 space-y-1">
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
                      <div className="rounded border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-zinc-300">
                            1. Select Payment Method
                          </span>
                          {chosenMethod && (
                            <span className="font-mono-tabular text-[11px] text-amber-400">
                              {formatPaymentMethodLabel(chosenMethod)}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          {CRYPTO_OPTIONS.map((coin) => {
                            const active = chosenMethod === coin.code;
                            return (
                              <button
                                key={coin.code}
                                type="button"
                                onClick={() =>
                                  setOrderMethodChoices((prev) => ({
                                    ...prev,
                                    [order.id]: coin.code,
                                  }))
                                }
                                className={`flex items-center gap-2 rounded-sm border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                  active
                                    ? 'border-amber-500 bg-amber-500/10 text-[#FAFAFA]'
                                    : 'border-white/10 bg-[#111114] text-zinc-400 hover:border-white/30 hover:text-white'
                                }`}
                              >
                                <CryptoIcon code={coin.code} className="h-4 w-4 shrink-0" />
                                <span className="font-mono-tabular text-xs font-bold">
                                  {coin.code}
                                </span>
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() =>
                              setOrderMethodChoices((prev) => ({
                                ...prev,
                                [order.id]: 'STRIPE',
                              }))
                            }
                            className={`col-span-2 sm:col-span-1 flex items-center gap-2 rounded-sm border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                              isStripeChosen
                                ? 'border-indigo-400 bg-indigo-500/15 text-[#FAFAFA]'
                                : 'border-white/10 bg-[#111114] text-zinc-400 hover:border-white/30 hover:text-white'
                            }`}
                          >
                            <CryptoIcon code="STRIPE" className="h-4 w-4 shrink-0" />
                            <span className="font-mono-tabular text-xs font-bold">CARD</span>
                          </button>
                        </div>

                        {isStripeChosen ? (
                          <div className="rounded-sm border border-indigo-500/30 bg-[#111114] p-3 space-y-2.5">
                            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                              <CreditCard className="h-4 w-4 shrink-0" />
                              <span>
                                Pay {shopInfo.currency}
                                {order.total.toFixed(2)} via Stripe Card Checkout
                              </span>
                            </div>

                            {!stripeEnabled && (
                              <p className="text-[11px] text-red-300">
                                Stripe secret key is not set yet in .env or Main Admin → Bot &amp; Env Config.
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={!stripeEnabled || busyStripe}
                                onClick={() => handleCreateStripeLink(order)}
                                className="inline-flex items-center gap-1.5 rounded bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                <span>
                                  {busyStripe
                                    ? 'Contacting Stripe...'
                                    : activeStripeUrl || order.stripe_session_id
                                      ? 'Create Fresh Stripe Link'
                                      : 'Pay with Stripe (Card)'}
                                </span>
                              </button>

                              {activeStripeUrl && (
                                <a
                                  href={activeStripeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded bg-[#FAFAFA] px-3 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 transition-colors"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>Open Stripe Checkout</span>
                                </a>
                              )}

                              {(activeStripeUrl || order.stripe_session_id) && (
                                <button
                                  type="button"
                                  disabled={!stripeEnabled || busyStripe}
                                  onClick={() => handleVerifyStripeOrder(order)}
                                  className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Verify Stripe Payment</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <>
                            {chosenCrypto && (
                              <div className="rounded-sm border border-amber-500/25 bg-[#111114] px-3 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-amber-300 font-semibold">
                                    Send {shopInfo.currency}
                                    {order.total.toFixed(2)} in {chosenCrypto} to:
                                  </span>
                                  {chosenAddr && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopyOrderWallet(order.id, chosenAddr)}
                                      className="inline-flex items-center gap-1 rounded-sm border border-white/15 bg-[#09090B] px-2 py-0.5 text-[11px] text-zinc-200 hover:border-white/35 cursor-pointer"
                                    >
                                      {copiedOrderId === order.id ? (
                                        <>
                                          <Check className="h-3 w-3 text-emerald-400" />
                                          <span>Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="h-3 w-3" />
                                          <span>Copy</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                                <p className="mt-1 font-mono-tabular text-[11px] text-[#FAFAFA] break-all select-all">
                                  {chosenAddr ||
                                    `No ${chosenCrypto} wallet configured in .env — ask staff in Discord.`}
                                </p>
                              </div>
                            )}

                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                disabled={!chosenCrypto}
                                value={refInputs[order.id] || ''}
                                onChange={(e) =>
                                  setRefInputs((prev) => ({ ...prev, [order.id]: e.target.value }))
                                }
                                placeholder={
                                  chosenCrypto
                                    ? `2. Enter ${chosenCrypto} transaction ID / hash...`
                                    : 'Select a cryptocurrency above before entering TXID'
                                }
                                className="flex-1 rounded border border-white/15 bg-[#111114] px-3 py-2 font-mono-tabular text-xs text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
                              />
                              <button
                                type="button"
                                disabled={!chosenCrypto}
                                onClick={() => handleSubmitRef(order)}
                                className="inline-flex items-center gap-1.5 rounded bg-[#FAFAFA] px-3 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Submit Ref</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bill / Invoice Preview Panel */}
        <div className="lg:col-span-5 rounded-md border border-white/[0.09] bg-[#111114] p-6">
          {activeBill ? (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-white/[0.09] pb-4">
                <div>
                  <div className="flex items-center gap-3">
                    <p className="font-mono-tabular text-xs font-semibold text-amber-400">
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
                  <h2 className="mt-1 font-display text-xl font-bold text-[#FAFAFA]">
                    {activeBill.shopName} Receipt
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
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
                      className="inline-flex items-center gap-1.5 rounded bg-[#FAFAFA] px-3 py-1.5 text-xs font-bold text-[#09090B] hover:bg-zinc-200 transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PNG</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded border border-white/20 bg-[#09090B] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-sm">
                {activeBill.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-zinc-300">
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

              <div className="border-t border-white/[0.09] pt-4 space-y-2 text-sm">
                {activeBill.discount_amount > 0 && (
                  <div className="flex justify-between text-zinc-400">
                    <span>Discount ({activeBill.discount_code})</span>
                    <span className="font-mono-tabular">
                      -{activeBill.currency}
                      {activeBill.discount_amount.toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-[#FAFAFA]">
                  <span>Total Paid / Due</span>
                  <span className="font-mono-tabular">
                    {activeBill.currency}
                    {activeBill.total.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-400 pt-1">
                  <span>Payment Method</span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular font-semibold text-amber-400">
                    <CryptoIcon
                      code={activeBill.payment_method || ''}
                      className="h-4 w-4 shrink-0"
                    />
                    <span>{formatPaymentMethodLabel(activeBill.payment_method)}</span>
                  </span>
                </div>
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>Status</span>
                  <span>{activeBill.status}</span>
                </div>
                {activeBill.payment_reference && (
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>Payment Reference</span>
                    <span className="font-mono-tabular">{activeBill.payment_reference}</span>
                  </div>
                )}
              </div>

              {activeBill.manualDeliveryNote && (
                <div className="border-t border-white/[0.09] pt-4">
                  <div className="rounded border border-amber-500/35 bg-amber-500/10 p-3 space-y-1.5">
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
                <div className="border-t border-white/[0.09] pt-4">
                  <p className="text-xs font-semibold text-emerald-400">
                    Delivered Digital Credentials
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {activeBill.deliveredItems.map((cred, idx) => (
                      <pre
                        key={idx}
                        className="overflow-x-auto rounded border border-white/10 bg-[#09090B] p-2.5 font-mono-tabular text-xs text-zinc-200"
                      >
                        {cred}
                      </pre>
                    ))}
                  </div>
                </div>
              )}

              {receiptPngUrl && (
                <div className="no-print border-t border-white/[0.09] pt-4 space-y-2">
                  <p className="text-xs font-medium text-zinc-400">
                    Official Receipt Image
                  </p>
                  <img
                    src={receiptPngUrl}
                    alt={`Receipt ${activeBill.invoiceNumber}`}
                    className="w-full rounded border border-white/10"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="py-12 text-center">
              <FileText className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-sm font-semibold text-[#FAFAFA]">No invoice selected</p>
              <p className="mt-1 text-xs text-zinc-400">
                Select any order on the left to view or download its invoice.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
