import React from 'react';
import type { AuthSession } from '../types';

export type ActivePage = 'store' | 'enquiry' | 'orders' | 'login' | 'admin';

interface NavbarProps {
  shopName: string;
  logoUrl?: string;
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  session: AuthSession;
  cartCount: number;
  onOpenCart: () => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  shopName,
  logoUrl,
  activePage,
  onNavigate,
  session,
  cartCount,
  onOpenCart,
  onLogout,
}) => {
  const linkClass = (page: ActivePage) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      activePage === page
        ? 'text-white underline underline-offset-8 decoration-blue-500'
        : 'text-slate-400 hover:text-white'
    }`;

  return (
    <header className="no-print sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0D11]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
        {/* Zone 1: Brand Mark */}
        <button
          type="button"
          onClick={() => onNavigate('store')}
          className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {logoUrl && (
            <img
              src={logoUrl}
              alt={shopName}
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-md object-cover border border-white/10"
            />
          )}
          <span>{shopName}</span>
        </button>

        {/* Zone 2: Navigation Links */}
        <nav className="flex items-center gap-6 overflow-x-auto">
          <button type="button" onClick={() => onNavigate('store')} className={linkClass('store')}>
            Shop
          </button>
          <button type="button" onClick={() => onNavigate('enquiry')} className={linkClass('enquiry')}>
            Request Item
          </button>
          <button
            type="button"
            onClick={onOpenCart}
            className="text-sm font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cart{cartCount > 0 ? ` (${cartCount})` : ''}
          </button>
          <button type="button" onClick={() => onNavigate('orders')} className={linkClass('orders')}>
            Orders
          </button>
          <button type="button" onClick={() => onNavigate('admin')} className={linkClass('admin')}>
            Admin
          </button>
        </nav>

        {/* Zone 3: Primary Action */}
        <div className="shrink-0">
          {session ? (
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-white/15 bg-[#12151B] px-4 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out ({session.username})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
