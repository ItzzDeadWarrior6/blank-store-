import React, { useEffect, useState } from 'react';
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
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  const linkClass = (page: ActivePage) =>
    `text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      activePage === page
        ? 'text-[#FAFAFA] border-amber-500'
        : 'text-zinc-400 border-transparent hover:text-[#FAFAFA]'
    }`;

  return (
    <header className="no-print sticky top-0 z-30 border-b border-white/[0.09] bg-[#09090B]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('store')}
          className="flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-[#FAFAFA] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {logoUrl && !logoFailed && (
            <img
              src={logoUrl}
              alt={shopName}
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="h-7 w-7 rounded object-cover border border-white/10"
            />
          )}
          <span>{shopName}</span>
        </button>

        {/* Zone 2: Clean Single-Line Nav Links */}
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
            className="text-sm font-medium pb-1 border-b-2 border-transparent text-zinc-400 hover:text-[#FAFAFA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          {session ? (
            <button
              type="button"
              onClick={onLogout}
              className="rounded border border-white/20 bg-[#111114] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:border-white/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out ({session.username})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="rounded bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
