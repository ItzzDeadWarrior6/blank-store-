import React, { useEffect, useState } from 'react';
import { Search, Send } from 'lucide-react';
import { apiRequest } from '../api';
import type { CustomerSession, EnquiryRecord, Product, ShopInfo } from '../types';

interface EnquiryViewProps {
  shopInfo: ShopInfo;
  customer: CustomerSession | null;
  onRequireLogin: () => void;
  onQuickBuyMatch: (product: Product) => void;
}

export const EnquiryView: React.FC<EnquiryViewProps> = ({
  shopInfo,
  customer,
  onRequireLogin,
  onQuickBuyMatch,
}) => {
  const [queryProduct, setQueryProduct] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [liveMatches, setLiveMatches] = useState<Product[]>([]);
  const [myEnquiries, setMyEnquiries] = useState<EnquiryRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const q = queryProduct.trim();
    const maxP = Number(targetPrice);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (Number.isFinite(maxP) && maxP > 0) params.set('maxPrice', String(maxP));

    apiRequest<{ products: Product[] }>(`/api/products?${params.toString()}`)
      .then((res) => setLiveMatches(res.products))
      .catch(() => {});
  }, [queryProduct, targetPrice]);

  const loadEnquiries = () => {
    if (!customer) return;
    apiRequest<{ enquiries: EnquiryRecord[] }>('/api/customer/enquiries', {
      token: customer.token,
    })
      .then((res) => setMyEnquiries(res.enquiries))
      .catch(() => {});
  };

  useEffect(() => {
    loadEnquiries();
  }, [customer]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) {
      onRequireLogin();
      return;
    }
    setError('');
    setFeedback('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        enquiryId: number;
        status: string;
        matched: { id: number; name: string; price: number; stock_count: number } | null;
        discordDispatched: boolean;
      }>('/api/customer/enquiries', {
        method: 'POST',
        token: customer.token,
        body: {
          queryProduct,
          targetPrice: Number(targetPrice),
          notes,
        },
      });

      setFeedback(
        `Enquiry #${res.enquiryId} submitted${
          res.discordDispatched ? ' and sent to our Discord log channel.' : '.'
        } Staff will DM you on Discord with an offer if available.`
      );
      setQueryProduct('');
      setTargetPrice('');
      setNotes('');
      loadEnquiries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit enquiry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-10 space-y-10">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#FAFAFA]">
          Request an Item
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          Looking for a specific account or price? Check what is in stock below, or send a request directly to our team on Discord.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Request Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-md border border-white/[0.09] bg-[#111114] p-6 space-y-5"
        >
          <h2 className="font-display text-lg font-bold text-[#FAFAFA]">
            Send Request to Staff
          </h2>

          {error && (
            <div className="rounded border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}
          {feedback && (
            <div className="rounded border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
              {feedback}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-zinc-300">
              What are you looking for?
            </label>
            <input
              type="text"
              required
              value={queryProduct}
              onChange={(e) => setQueryProduct(e.target.value)}
              placeholder="Account, subscription, or service name"
              className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300">
              Your Budget ({shopInfo.currency})
            </label>
            <input
              type="number"
              required
              step="0.01"
              min="0.01"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder="0.00"
              className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 font-mono-tabular text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300">
              Details or Quantity (Optional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Quantity needed, payment method, or any specific details..."
              className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded bg-[#FAFAFA] px-4 py-2.5 text-sm font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Send className="h-4 w-4" />
            <span>
              {customer
                ? submitting
                  ? 'Sending...'
                  : 'Send Request'
                : 'Sign In to Send Request'}
            </span>
          </button>
        </form>

        {/* Live Price-Matched Catalogue Results */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-md border border-white/[0.09] bg-[#111114] p-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-lg font-bold text-[#FAFAFA]">
                  In Stock Now
                </h2>
              </div>
              <span className="font-mono-tabular text-xs text-zinc-400">
                {liveMatches.length} {liveMatches.length === 1 ? 'match' : 'matches'}
              </span>
            </div>

            <div className="mt-4 divide-y divide-white/[0.06]">
              {liveMatches.length === 0 ? (
                <p className="py-6 text-sm text-zinc-400">
                  Nothing in current stock matches that price. Submit the form on the left and our staff will reply on Discord if we can supply it.
                </p>
              ) : (
                liveMatches.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#FAFAFA]">{p.name}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {p.category} ·{' '}
                        <span className="font-mono-tabular">
                          {p.stock_count} in stock
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono-tabular text-sm font-bold text-[#FAFAFA]">
                        {shopInfo.currency}
                        {p.price.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        disabled={p.stock_count < 1}
                        onClick={() => onQuickBuyMatch(p)}
                        className="rounded bg-[#FAFAFA] px-3 py-1.5 text-xs font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        Add to Cart
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {customer && (
            <div className="rounded-md border border-white/[0.09] bg-[#111114] p-6">
              <h2 className="font-display text-lg font-bold text-[#FAFAFA]">
                Your Requests
              </h2>
              <div className="mt-4 divide-y divide-white/[0.06]">
                {myEnquiries.length === 0 ? (
                  <p className="py-4 text-sm text-zinc-400">
                    You have not sent any item requests yet.
                  </p>
                ) : (
                  myEnquiries.map((enq) => (
                    <div key={enq.id} className="py-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#FAFAFA]">
                          #{enq.id} · {enq.query_product}
                        </p>
                        <span className="font-mono-tabular text-xs text-zinc-400">
                          Budget {shopInfo.currency}
                          {enq.target_price.toFixed(2)} · {enq.status}
                        </span>
                      </div>
                      {enq.staff_offer && (
                        <p className="rounded bg-[#09090B] border border-emerald-500/25 px-3 py-2 text-xs text-emerald-300">
                          Staff Offer: {enq.staff_offer}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
