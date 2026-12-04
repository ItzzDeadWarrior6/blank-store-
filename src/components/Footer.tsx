import React, { useEffect, useState } from 'react';
import type { AuthSession, ShopInfo } from '../types';
import type { ActivePage } from './Navbar';

interface FooterProps {
  shopInfo: ShopInfo;
  session: AuthSession;
  onNavigate: (page: ActivePage) => void;
  onOpenCart: () => void;
  onOpenStaffLogin: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  shopInfo,
  session,
  onNavigate,
  onOpenCart,
  onOpenStaffLogin,
}) => {
  const year = new Date().getFullYear();
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [shopInfo.logoUrl]);

  const linkBtnClass =
    'text-left text-xs text-zinc-400 hover:text-[#FAFAFA] transition-colors cursor-pointer';

  return (
    <footer className="no-print border-t border-white/[0.09] bg-[#070709]">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="grid gap-10 md:grid-cols-12">
          {/* Column 1: Brand & Store Summary */}
          <div className="md:col-span-5 space-y-4">
            <div className="flex items-center gap-2.5">
              {shopInfo.logoUrl && !logoFailed && (
                <img
                  src={shopInfo.logoUrl}
                  alt={shopInfo.shopName}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-7 w-7 rounded object-cover border border-white/10"
                />
              )}
              <span className="font-display text-base font-extrabold tracking-tight text-[#FAFAFA]">
                {shopInfo.shopName}
              </span>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-zinc-400">
              Digital goods, aged accounts, boosts, and subscriptions. Orders are backed by Discord verification with downloadable PNG invoices.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span className="font-mono-tabular">Currency: {shopInfo.currency}</span>
              {shopInfo.ownerDiscordId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Owner ID: {shopInfo.ownerDiscordId}</span>
                </>
              )}
            </div>
          </div>

          {/* Column 2: Shop */}
          <div className="md:col-span-2 space-y-3">
            <h3 className="text-xs font-semibold text-[#FAFAFA]">Store</h3>
            <ul className="space-y-2.5">
              <li>
                <button type="button" onClick={() => onNavigate('store')} className={linkBtnClass}>
                  All Products
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('enquiry')} className={linkBtnClass}>
                  Request an Item
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenCart} className={linkBtnClass}>
                  Shopping Cart
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('orders')} className={linkBtnClass}>
                  Orders &amp; Invoices
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Ordering */}
          <div className="md:col-span-2 space-y-3">
            <h3 className="text-xs font-semibold text-[#FAFAFA]">Ordering</h3>
            <ul className="space-y-2.5 text-xs text-zinc-400">
              <li>
                <button type="button" onClick={() => onNavigate('store')} className={linkBtnClass}>
                  Instant Checkout
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('store')} className={linkBtnClass}>
                  Manual Tickets
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('login')} className={linkBtnClass}>
                  Discord Verification
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('orders')} className={linkBtnClass}>
                  Receipt Download
                </button>
              </li>
            </ul>
          </div>

          {/* Column 4: Payment & Support */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="text-xs font-semibold text-[#FAFAFA]">Payment &amp; Support</h3>
            <p className="text-xs leading-relaxed text-zinc-400">
              {shopInfo.paymentInstructions}
            </p>
            <div className="pt-1 flex items-center gap-4">
              {session?.role === 'customer' ? (
                <button
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
                >
                  Signed in as {session.username}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
                >
                  Member Sign In
                </button>
              )}
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <button
                type="button"
                onClick={onOpenStaffLogin}
                className="text-xs font-medium text-zinc-400 hover:text-[#FAFAFA] transition-colors cursor-pointer"
              >
                Staff Login
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Copyright & Utility Bar */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-6 text-xs text-zinc-500">
          <span>
            &copy; {year} {shopInfo.shopName}. All rights reserved.
          </span>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onNavigate('store')}
              className="hover:text-zinc-300 transition-colors cursor-pointer"
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => onNavigate('enquiry')}
              className="hover:text-zinc-300 transition-colors cursor-pointer"
            >
              Requests
            </button>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="hover:text-zinc-300 transition-colors cursor-pointer"
            >
              Invoices
            </button>
            <button
              type="button"
              onClick={onOpenStaffLogin}
              className="hover:text-zinc-300 transition-colors cursor-pointer"
            >
              Admin
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
