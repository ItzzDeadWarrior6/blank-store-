import React, { useState } from 'react';
import { Minus, Package, Plus, Search, ShoppingBag, Ticket } from 'lucide-react';
import type { Product, ShopInfo } from '../types';

const HERO_IMAGE = '/src/assets/images/store_hero_vault_1796314950551.jpg';
const DEFAULT_PRODUCT_IMAGE = '/src/assets/images/product_digital_key_1796314950779.jpg';

interface StorefrontViewProps {
  shopInfo: ShopInfo;
  products: Product[];
  loading: boolean;
  onAddToCart: (product: Product, mode: 'auto_buy' | 'manual_ticket', quantity: number) => void;
  onGoToEnquiry: () => void;
}

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  shopInfo,
  products,
  loading,
  onAddToCart,
  onGoToEnquiry,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const categories = ['All', ...Array.from(new Set(products.map((p) => p.category || 'General')))];

  const filteredProducts = products.filter((p) => {
    const matchesCat = selectedCategory === 'All' || (p.category || 'General') === selectedCategory;
    const q = searchTerm.trim().toLowerCase();
    const matchesQ =
      !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  return (
    <div className="mx-auto max-w-7xl px-6 py-10 space-y-12">
      {/* Storefront Hero */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151B] grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between p-8 lg:p-10">
          <div className="space-y-4">
            <p className="text-xs font-medium text-blue-400">
              {shopInfo.shopName}
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              Accounts, Boosts & Digital Goods.
            </h1>
            <p className="max-w-xl text-sm sm:text-base leading-relaxed text-slate-400">
              Buy listed items with instant delivery, open a ticket for manual orders, or send a price request directly to our Discord team.
            </p>
          </div>

          <div className="mt-8 space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <a
                href="#catalog-grid"
                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
              >
                Shop Products
              </a>
              <button
                type="button"
                onClick={onGoToEnquiry}
                className="rounded-lg border border-white/15 bg-[#0B0D11] px-5 py-2.5 text-sm font-medium text-slate-200 hover:border-white/30 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Request an Item
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4 text-xs text-slate-400">
              <span className="font-mono-tabular">{products.length} items listed</span>
              <span aria-hidden="true">·</span>
              <span>Instant &amp; manual delivery</span>
              <span aria-hidden="true">·</span>
              <span>PNG invoices included</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[240px] bg-[#0B0D11]">
          {!heroImgFailed ? (
            <>
              <img
                src={HERO_IMAGE}
                alt={shopInfo.shopName}
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 hidden lg:block bg-gradient-to-r from-[#12151B] via-transparent to-transparent" />
            </>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161B26] to-[#0B0D11]">
              <Package className="h-12 w-12 text-slate-600" />
            </div>
          )}
        </div>
      </section>

      {/* Product Catalog */}
      <section id="catalog-grid" className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Products</h2>
            <p className="mt-1 text-sm text-slate-400">
              <span className="font-mono-tabular">{filteredProducts.length}</span>{' '}
              {filteredProducts.length === 1 ? 'item' : 'items'} shown · Prices in {shopInfo.currency}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search products..."
                className="w-56 rounded-lg border border-white/10 bg-[#12151B] py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.06] bg-[#12151B] p-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-96 animate-pulse rounded-xl border border-white/[0.08] bg-[#12151B]"
              />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#12151B] p-12 text-center">
            <p className="text-base font-medium text-white">No products match that filter</p>
            <p className="mt-2 text-sm text-slate-400">
              Try another search term or send a custom item request with your budget.
            </p>
            <button
              type="button"
              onClick={onGoToEnquiry}
              className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
            >
              Request an Item
            </button>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                currency={shopInfo.currency}
                onAddToCart={onAddToCart}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

interface ProductCardProps {
  product: Product;
  currency: string;
  onAddToCart: (product: Product, mode: 'auto_buy' | 'manual_ticket', quantity: number) => void;
}

const ProductCard: React.FC<ProductCardProps> = ({ product, currency, onAddToCart }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [qty, setQty] = useState(1);
  const imgSrc = product.image_url || DEFAULT_PRODUCT_IMAGE;
  const isManualDelivery = product.delivery_type === 'manual';
  const maxSelectable = product.stock_count > 0 ? Math.min(25, product.stock_count) : 1;

  const updateQty = (next: number) => {
    const clamped = Math.max(1, Math.min(maxSelectable, Number.isFinite(next) ? next : 1));
    setQty(clamped);
  };

  return (
    <article className="group flex flex-col justify-between overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151B] transition-transform duration-200 hover:-translate-y-0.5">
      <div>
        <div className="aspect-[4/3] w-full overflow-hidden bg-[#0B0D11]">
          {!imgFailed ? (
            <img
              src={imgSrc}
              alt={product.name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#171B24] to-[#0B0D11]">
              <Package className="h-10 w-10 text-slate-600" />
            </div>
          )}
        </div>

        <div className="p-6">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>{product.category || 'General'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {product.stock_count > 0
                ? `${product.stock_count} in stock${isManualDelivery ? ' · Manual' : ''}`
                : isManualDelivery
                  ? 'Out of stock'
                  : 'Ticket only'}
            </span>
          </div>

          <h3 className="mt-2 font-display text-base font-semibold text-white">
            {product.name}
          </h3>

          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-400">
            {product.description ||
              (isManualDelivery
                ? 'Delivered manually by staff after checkout.'
                : 'Instant delivery after payment confirmation.')}
          </p>
        </div>
      </div>

      <div className="border-t border-white/[0.06] px-6 py-4 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <span className="font-mono-tabular text-lg font-semibold text-white">
            {currency}
            {product.price.toFixed(2)}
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400 mr-1">Qty</span>
            <button
              type="button"
              onClick={() => updateQty(qty - 1)}
              aria-label="Decrease quantity"
              className="rounded-md border border-white/10 bg-[#0B0D11] p-1 text-slate-300 hover:text-white cursor-pointer"
            >
              <Minus className="h-3 w-3" />
            </button>
            <input
              type="number"
              min={1}
              max={maxSelectable}
              value={qty}
              onChange={(e) => updateQty(parseInt(e.target.value, 10))}
              aria-label="Quantity"
              className="w-11 rounded-md border border-white/10 bg-[#0B0D11] py-1 text-center font-mono-tabular text-xs font-semibold text-white focus:border-blue-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => updateQty(qty + 1)}
              aria-label="Increase quantity"
              className="rounded-md border border-white/10 bg-[#0B0D11] p-1 text-slate-300 hover:text-white cursor-pointer"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onAddToCart(product, 'manual_ticket', qty)}
            title="Order via Discord staff ticket"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D11] px-3 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Ticket className="h-3.5 w-3.5" />
            <span>Ticket</span>
          </button>
          <button
            type="button"
            disabled={product.stock_count < 1}
            onClick={() => onAddToCart(product, 'auto_buy', qty)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>{isManualDelivery ? 'Order Now' : 'Add to Cart'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};
