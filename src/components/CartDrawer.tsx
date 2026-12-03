import React, { useState } from 'react';
import { Minus, Plus, ShoppingBag, Ticket, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api';
import type { CartItem, CustomerSession, ShopInfo } from '../types';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  shopInfo: ShopInfo;
  customer: CustomerSession | null;
  items: CartItem[];
  subtotal: number;
  onUpdateQty: (productId: number, quantity: number) => Promise<void>;
  onRemoveItem: (productId: number) => Promise<void>;
  onClearCart: () => Promise<void>;
  onOrderComplete: (
    orderId: number,
    mode: 'auto_buy' | 'manual_ticket',
    manualDeliveryNote?: string
  ) => void;
  onRequireLogin: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  onClose,
  shopInfo,
  customer,
  items,
  subtotal,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderComplete,
  onRequireLogin,
}) => {
  const [mode, setMode] = useState<'auto_buy' | 'manual_ticket'>('auto_buy');
  const [discountCode, setDiscountCode] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{ code: string; percent: number } | null>(
    null
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const discountAmount = appliedDiscount
    ? Number(((subtotal * appliedDiscount.percent) / 100).toFixed(2))
    : 0;
  const total = Math.max(0, Number((subtotal - discountAmount).toFixed(2)));

  const handleApplyDiscount = async () => {
    if (!customer) {
      onRequireLogin();
      return;
    }
    setError('');
    try {
      const res = await apiRequest<{ code: string; percent: number }>(
        '/api/customer/discount/check',
        {
          method: 'POST',
          token: customer.token,
          body: { code: discountCode },
        }
      );
      setAppliedDiscount(res);
    } catch (err) {
      setAppliedDiscount(null);
      setError(err instanceof Error ? err.message : 'Invalid discount code.');
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) {
      onRequireLogin();
      return;
    }
    setError('');
    setCheckingOut(true);
    try {
      const res = await apiRequest<{
        orderId: number;
        mode: 'auto_buy' | 'manual_ticket';
        manualDeliveryNote?: string;
      }>('/api/customer/checkout', {
        method: 'POST',
        token: customer.token,
        body: {
          mode,
          discountCode: appliedDiscount?.code || '',
          paymentReference: mode === 'auto_buy' ? paymentReference : '',
          notes,
        },
      });
      setPaymentReference('');
      setNotes('');
      setAppliedDiscount(null);
      setDiscountCode('');
      onOrderComplete(res.orderId, res.mode, res.manualDeliveryNote);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setCheckingOut(false);
    }
  };

  const hasManualItem = items.some((i) => i.delivery_type === 'manual');

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-white/[0.08] bg-[#12151B]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-white">Shopping Cart</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {!customer ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#0B0D11] p-6 text-center">
              <p className="text-sm font-medium text-white">Sign in required</p>
              <p className="mt-1.5 text-xs text-slate-400">
                Sign in with your Discord account to manage your cart and place orders.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireLogin();
                }}
                className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center">
              <ShoppingBag className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-3 text-sm font-medium text-white">Your cart is empty</p>
              <p className="mt-1 text-xs text-slate-400">
                Add items from the shop to checkout or open a ticket.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-white/[0.06]">
                {items.map((item) => (
                  <div key={item.product_id} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{item.name}</p>
                      <p className="mt-0.5 font-mono-tabular text-xs text-slate-400">
                        {shopInfo.currency}
                        {item.price.toFixed(2)} each · Stock {item.stock_count}
                        {item.delivery_type === 'manual' ? ' · Manual' : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          item.quantity > 1
                            ? onUpdateQty(item.product_id, item.quantity - 1)
                            : onRemoveItem(item.product_id)
                        }
                        className="rounded-md border border-white/10 bg-[#0B0D11] p-1 text-slate-300 hover:text-white cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center font-mono-tabular text-xs font-semibold text-white">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={item.quantity >= item.stock_count}
                        onClick={() => onUpdateQty(item.product_id, item.quantity + 1)}
                        className="rounded-md border border-white/10 bg-[#0B0D11] p-1 text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.product_id)}
                        aria-label="Remove item"
                        className="ml-1 rounded-md p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClearCart}
                  className="text-xs text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                >
                  Clear Cart
                </button>
              </div>

              {/* Order Mode Switcher */}
              <div className="space-y-2 border-t border-white/[0.08] pt-5">
                <p className="text-xs font-medium text-slate-300">Order Method</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('auto_buy')}
                    className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === 'auto_buy'
                        ? 'border-blue-500 bg-blue-600/15 text-white'
                        : 'border-white/10 bg-[#0B0D11] text-slate-400 hover:text-white'
                    }`}
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>Auto-Buy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('manual_ticket')}
                    className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === 'manual_ticket'
                        ? 'border-blue-500 bg-blue-600/15 text-white'
                        : 'border-white/10 bg-[#0B0D11] text-slate-400 hover:text-white'
                    }`}
                  >
                    <Ticket className="h-3.5 w-3.5" />
                    <span>Manual Ticket</span>
                  </button>
                </div>
                <p className="text-xs text-slate-400">
                  {mode === 'auto_buy'
                    ? 'Places your order right away and sends details to your Discord DMs.'
                    : 'Opens a private ticket channel in Discord with our staff.'}
                </p>
                {(hasManualItem || mode === 'manual_ticket') && (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                    Manual delivery: download your invoice PNG from Orders after checkout and message{' '}
                    <span className="font-mono-tabular font-semibold">
                      {shopInfo.ownerDiscordId || 'the store owner'}
                    </span>{' '}
                    on Discord to receive your order.
                  </p>
                )}
              </div>

              {/* Discount Voucher */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-300">Discount Voucher</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={discountCode}
                    onChange={(e) => setDiscountCode(e.target.value)}
                    placeholder="Enter voucher code"
                    className="flex-1 rounded-lg border border-white/10 bg-[#0B0D11] px-3 py-2 font-mono-tabular text-xs text-white uppercase placeholder:normal-case placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyDiscount}
                    className="rounded-lg border border-white/15 bg-[#0B0D11] px-3 py-2 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
                {appliedDiscount && (
                  <p className="text-xs text-emerald-400">
                    Code {appliedDiscount.code} applied ({appliedDiscount.percent}% off)
                  </p>
                )}
              </div>

              {mode === 'auto_buy' ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Payment Reference (Optional now)
                  </label>
                  <input
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Transaction ID or note"
                    className="w-full rounded-lg border border-white/10 bg-[#0B0D11] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500">{shopInfo.paymentInstructions}</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Ticket Notes for Staff
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Preferred payment method or delivery instructions..."
                    className="w-full rounded-lg border border-white/10 bg-[#0B0D11] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        {customer && items.length > 0 && (
          <form
            onSubmit={handleCheckout}
            className="border-t border-white/[0.08] bg-[#0B0D11] px-6 py-5 space-y-4"
          >
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal</span>
                <span className="font-mono-tabular">
                  {shopInfo.currency}
                  {subtotal.toFixed(2)}
                </span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-400">
                  <span>Discount</span>
                  <span className="font-mono-tabular">
                    -{shopInfo.currency}
                    {discountAmount.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-white">
                <span>Total</span>
                <span className="font-mono-tabular text-base">
                  {shopInfo.currency}
                  {total.toFixed(2)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={checkingOut}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {checkingOut
                ? 'Processing...'
                : mode === 'auto_buy'
                  ? 'Place Auto-Buy Order'
                  : 'Create Manual Ticket'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
