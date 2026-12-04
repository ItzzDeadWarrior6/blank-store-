import React, { useState } from 'react';
import { Check, Copy, CreditCard, Minus, Plus, ShoppingBag, Ticket, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api';
import type { CartItem, CheckoutPaymentMethod, CustomerSession, ShopInfo } from '../types';
import { CRYPTO_OPTIONS, CryptoIcon, isCryptoCode } from './CryptoIcons';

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
    manualDeliveryNote?: string,
    checkoutUrl?: string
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
  const [selectedMethod, setSelectedMethod] = useState<CheckoutPaymentMethod | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [discountCode, setDiscountCode] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{ code: string; percent: number } | null>(
    null
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const cryptoAddresses = shopInfo.cryptoAddresses || { LTC: '', BTC: '', ETH: '', SOL: '' };
  const selectedCrypto = isCryptoCode(selectedMethod) ? selectedMethod : null;
  const selectedAddress = selectedCrypto ? (cryptoAddresses[selectedCrypto] || '').trim() : '';
  const isStripeSelected = selectedMethod === 'STRIPE';
  const stripeEnabled = Boolean(shopInfo.stripeEnabled);
  const stripeCurrencyLabel = (shopInfo.stripeCurrency || 'usd').toUpperCase();

  const discountAmount = appliedDiscount
    ? Number(((subtotal * appliedDiscount.percent) / 100).toFixed(2))
    : 0;
  const total = Math.max(0, Number((subtotal - discountAmount).toFixed(2)));

  const handleCopyAddress = async () => {
    if (!selectedAddress) return;
    try {
      await navigator.clipboard.writeText(selectedAddress);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked by browser policy
    }
  };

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
    if (mode === 'auto_buy' && !selectedMethod) {
      setError('Select Stripe Card or a cryptocurrency (LTC, BTC, ETH, or SOL) before placing your order.');
      return;
    }
    if (isStripeSelected && !stripeEnabled) {
      setError('Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Main Admin → Bot & Env Config.');
      return;
    }
    setError('');
    setCheckingOut(true);
    try {
      const res = await apiRequest<{
        orderId: number;
        mode: 'auto_buy' | 'manual_ticket';
        manualDeliveryNote?: string;
        checkoutUrl?: string;
        stripeSessionId?: string;
      }>('/api/customer/checkout', {
        method: 'POST',
        token: customer.token,
        body: {
          mode,
          paymentMethod: selectedMethod || (mode === 'manual_ticket' ? 'MANUAL_TICKET' : ''),
          discountCode: appliedDiscount?.code || '',
          paymentReference: mode === 'auto_buy' && !isStripeSelected ? paymentReference : '',
          notes,
        },
      });
      setPaymentReference('');
      setNotes('');
      setAppliedDiscount(null);
      setDiscountCode('');
      setSelectedMethod(null);
      onOrderComplete(res.orderId, res.mode, res.manualDeliveryNote, res.checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setCheckingOut(false);
    }
  };

  const hasManualItem = items.some((i) => i.delivery_type === 'manual');
  const checkoutBlocked =
    checkingOut ||
    (mode === 'auto_buy' && !selectedMethod) ||
    (isStripeSelected && !stripeEnabled);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-white/[0.09] bg-[#111114]">
        <div className="flex items-center justify-between border-b border-white/[0.09] px-6 py-4">
          <h2 className="font-display text-lg font-bold text-[#FAFAFA]">Shopping Cart</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {!customer ? (
            <div className="rounded-md border border-white/[0.09] bg-[#09090B] p-6 text-center">
              <p className="text-sm font-semibold text-[#FAFAFA]">Sign in required</p>
              <p className="mt-1.5 text-xs text-zinc-400">
                Sign in with your Discord account to manage your cart and place orders.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireLogin();
                }}
                className="mt-4 rounded bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center">
              <ShoppingBag className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-sm font-semibold text-[#FAFAFA]">Your cart is empty</p>
              <p className="mt-1 text-xs text-zinc-400">
                Add items from the catalog to pay with crypto or open a ticket.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-white/[0.06]">
                {items.map((item) => (
                  <div key={item.product_id} className="flex items-center justify-between gap-4 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#FAFAFA]">{item.name}</p>
                      <p className="mt-0.5 font-mono-tabular text-xs text-zinc-400">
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
                        className="rounded-sm border border-white/15 bg-[#09090B] p-1 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center font-mono-tabular text-xs font-semibold text-[#FAFAFA]">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={item.quantity >= item.stock_count}
                        onClick={() => onUpdateQty(item.product_id, item.quantity + 1)}
                        className="rounded-sm border border-white/15 bg-[#09090B] p-1 text-zinc-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.product_id)}
                        aria-label="Remove item"
                        className="ml-1 rounded-sm p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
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
                  className="text-xs text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                >
                  Clear Cart
                </button>
              </div>

              {/* Order Mode Switcher */}
              <div className="space-y-2 border-t border-white/[0.09] pt-5">
                <p className="text-xs font-semibold text-zinc-300">Order Method</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('auto_buy')}
                    className={`flex items-center justify-center gap-1.5 rounded border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === 'auto_buy'
                        ? 'border-amber-500 bg-amber-500/10 text-[#FAFAFA]'
                        : 'border-white/15 bg-[#09090B] text-zinc-400 hover:text-[#FAFAFA]'
                    }`}
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>Auto-Buy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('manual_ticket');
                      if (selectedMethod === 'STRIPE') setSelectedMethod(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === 'manual_ticket'
                        ? 'border-amber-500 bg-amber-500/10 text-[#FAFAFA]'
                        : 'border-white/15 bg-[#09090B] text-zinc-400 hover:text-[#FAFAFA]'
                    }`}
                  >
                    <Ticket className="h-3.5 w-3.5" />
                    <span>Manual Ticket</span>
                  </button>
                </div>
                <p className="text-xs text-zinc-400">
                  {mode === 'auto_buy'
                    ? 'Select a crypto currency, send payment, then optionally paste your TXID.'
                    : 'Opens a private ticket channel in Discord with our staff.'}
                </p>
                {(hasManualItem || mode === 'manual_ticket') && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                    Manual delivery: download your invoice PNG from Orders after checkout and message{' '}
                    <span className="font-mono-tabular font-semibold">
                      {shopInfo.ownerDiscordId || 'the store owner'}
                    </span>{' '}
                    on Discord to receive your order.
                  </p>
                )}
              </div>

              {/* Payment Method Selector (Crypto + Stripe Card) */}
              <div className="space-y-2.5 border-t border-white/[0.09] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-zinc-200">
                    {mode === 'auto_buy'
                      ? 'Select Payment Method (Required)'
                      : 'Preferred Crypto Currency (Optional)'}
                  </p>
                  {selectedMethod && (
                    <span className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                      {selectedMethod} Selected
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {CRYPTO_OPTIONS.map((coin) => {
                    const isSelected = selectedMethod === coin.code;
                    const hasAddr = Boolean((cryptoAddresses[coin.code] || '').trim());
                    return (
                      <button
                        key={coin.code}
                        type="button"
                        onClick={() => {
                          setSelectedMethod(coin.code);
                          setCopiedAddr(false);
                          setError('');
                        }}
                        className={`flex items-center gap-2.5 rounded border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-amber-500 bg-amber-500/10 text-[#FAFAFA]'
                            : 'border-white/15 bg-[#09090B] text-zinc-300 hover:border-white/30 hover:text-[#FAFAFA]'
                        }`}
                      >
                        <CryptoIcon code={coin.code} className="h-6 w-6 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-display text-xs font-bold leading-tight">{coin.code}</p>
                          <p className="truncate text-[11px] text-zinc-400">
                            {coin.name}
                            {!hasAddr ? ' · Ask staff' : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedMethod('STRIPE');
                    setCopiedAddr(false);
                    setError('');
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isStripeSelected
                      ? 'border-indigo-400 bg-indigo-500/15 text-[#FAFAFA]'
                      : 'border-white/15 bg-[#09090B] text-zinc-300 hover:border-white/30 hover:text-[#FAFAFA]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CryptoIcon code="STRIPE" className="h-6 w-6 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-display text-xs font-bold leading-tight">
                        Stripe Card (Credit / Debit)
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {stripeEnabled
                          ? `Instant Stripe Checkout · ${stripeCurrencyLabel}`
                          : 'Add STRIPE_SECRET_KEY in .env or Admin Config to activate'}
                      </p>
                    </div>
                  </div>
                  <CreditCard className="h-4 w-4 shrink-0 text-indigo-400" />
                </button>

                {isStripeSelected ? (
                  <div
                    className={`rounded border p-3 text-xs ${
                      stripeEnabled
                        ? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-100'
                        : 'border-red-500/35 bg-red-500/10 text-red-200'
                    }`}
                  >
                    {stripeEnabled ? (
                      <>
                        Placing your order creates a secure Stripe Checkout session ({stripeCurrencyLabel}) and gives you a direct Stripe payment link in Orders &amp; Bills.
                      </>
                    ) : (
                      <>
                        Stripe payments are currently disabled because <span className="font-mono-tabular font-semibold">STRIPE_SECRET_KEY</span> is not configured yet. Configure it in <span className="font-mono-tabular">.env</span> or Main Admin → Bot &amp; Env Config, or pick a cryptocurrency above.
                      </>
                    )}
                  </div>
                ) : selectedCrypto ? (
                  <div className="rounded border border-amber-500/35 bg-[#09090B] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-amber-300">
                        {selectedCrypto} Deposit Address
                      </span>
                      {selectedAddress && (
                        <button
                          type="button"
                          onClick={handleCopyAddress}
                          className="inline-flex items-center gap-1 rounded-sm border border-white/15 bg-[#16161A] px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:border-white/35 cursor-pointer"
                        >
                          {copiedAddr ? (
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
                    {selectedAddress ? (
                      <p className="font-mono-tabular text-xs text-[#FAFAFA] break-all select-all">
                        {selectedAddress}
                      </p>
                    ) : (
                      <p className="text-xs text-zinc-400">
                        No {selectedCrypto} wallet address configured in .env yet — ask staff for the deposit address or submit TXID later in Orders.
                      </p>
                    )}
                  </div>
                ) : (
                  mode === 'auto_buy' && (
                    <p className="text-xs text-amber-300/90">
                      Choose LTC, BTC, ETH, SOL, or Stripe Card above to unlock checkout.
                    </p>
                  )
                )}
              </div>

              {/* Discount Voucher */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-300">Discount Voucher</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={discountCode}
                    onChange={(e) => setDiscountCode(e.target.value)}
                    placeholder="Enter voucher code"
                    className="flex-1 rounded border border-white/15 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-[#FAFAFA] uppercase placeholder:normal-case placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyDiscount}
                    className="rounded border border-white/20 bg-[#09090B] px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-white/40 hover:text-white cursor-pointer"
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
                !isStripeSelected && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-zinc-300">
                      Transaction ID / Hash (Optional now)
                    </label>
                    <input
                      type="text"
                      disabled={!selectedCrypto}
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder={
                        selectedCrypto
                          ? `Enter ${selectedCrypto} TXID after sending payment`
                          : 'Select a payment method above first'
                      }
                      className="w-full rounded border border-white/15 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
                    />
                    <p className="text-[11px] text-zinc-500">{shopInfo.paymentInstructions}</p>
                  </div>
                )
              ) : (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-300">
                    Ticket Notes for Staff
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Delivery details or questions for staff..."
                    className="w-full rounded border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        {customer && items.length > 0 && (
          <form
            onSubmit={handleCheckout}
            className="border-t border-white/[0.09] bg-[#09090B] px-6 py-5 space-y-4"
          >
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-zinc-400">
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
              <div className="flex justify-between font-bold text-[#FAFAFA]">
                <span>Total</span>
                <span className="font-mono-tabular text-base">
                  {shopInfo.currency}
                  {total.toFixed(2)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={checkoutBlocked}
              className="w-full rounded bg-[#FAFAFA] px-4 py-2.5 text-sm font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {checkingOut
                ? isStripeSelected
                  ? 'Creating Stripe Session...'
                  : 'Processing...'
                : mode === 'auto_buy'
                  ? isStripeSelected
                    ? stripeEnabled
                      ? 'Continue to Stripe Card Payment'
                      : 'Configure Stripe Keys First'
                    : selectedCrypto
                      ? `Place Order (${selectedCrypto})`
                      : 'Select Payment Method First'
                  : 'Create Manual Ticket'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
