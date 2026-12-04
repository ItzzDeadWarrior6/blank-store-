import React from 'react';
import type { CryptoCurrency } from '../types';

export interface CryptoOptionMeta {
  code: CryptoCurrency;
  name: string;
  network: string;
  color: string;
}

export const CRYPTO_OPTIONS: CryptoOptionMeta[] = [
  { code: 'LTC', name: 'Litecoin', network: 'LTC Network', color: '#345D9D' },
  { code: 'BTC', name: 'Bitcoin', network: 'Bitcoin Network', color: '#F7931A' },
  { code: 'ETH', name: 'Ethereum', network: 'ERC-20 / ETH', color: '#627EEA' },
  { code: 'SOL', name: 'Solana', network: 'Solana SPL', color: '#14F195' },
];

export function formatPaymentMethodLabel(method?: string | null): string {
  const raw = String(method || '').trim().toUpperCase();
  if (!raw || raw === 'UNSPECIFIED') return 'Not Selected';
  if (raw === 'MANUAL_TICKET') return 'Manual Ticket';
  if (raw === 'STRIPE') return 'Stripe Card (STRIPE)';
  const hit = CRYPTO_OPTIONS.find((c) => c.code === raw);
  return hit ? `${hit.name} (${hit.code})` : raw;
}

export function isCryptoCode(method?: string | null): method is CryptoCurrency {
  const raw = String(method || '').trim().toUpperCase();
  return raw === 'LTC' || raw === 'BTC' || raw === 'ETH' || raw === 'SOL';
}

export const CryptoIcon: React.FC<{ code: string; className?: string }> = ({
  code,
  className = 'h-5 w-5',
}) => {
  const norm = String(code || '').trim().toUpperCase();

  if (norm === 'STRIPE') {
    return (
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <rect x="2" y="2" width="28" height="28" rx="6" fill="#635BFF" />
        <rect x="6" y="10" width="20" height="12" rx="2" fill="#FFFFFF" fillOpacity="0.95" />
        <rect x="6" y="13" width="20" height="3" fill="#312E81" />
        <rect x="8.5" y="18" width="6" height="2" rx="0.5" fill="#635BFF" />
      </svg>
    );
  }

  if (norm === 'BTC') {
    return (
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#F7931A" />
        <path
          d="M20.6 14.3c.4-1.9-1.1-3-3.1-3.6l.6-2.5-1.5-.4-.6 2.4c-.4-.1-.8-.2-1.2-.3l.6-2.4-1.5-.4-.6 2.5c-.3-.1-.7-.2-1-.2l-2.1-.5-.4 1.6s1.1.3 1.1.3c.6.2.7.6.7.9l-.7 2.8c.1 0 .1 0 .2.1h-.2l-1 4c-.1.2-.3.5-.7.4 0 0-1.1-.3-1.1-.3l-.8 1.8 2 .5c.4.1.7.2 1.1.3l-.6 2.5 1.5.4.6-2.5c.4.1.8.2 1.2.3l-.6 2.5 1.5.4.6-2.5c2.6.5 4.5.3 5.3-2 .7-1.9 0-3-.9-3.7.8-.2 1.4-.8 1.5-1.9zm-2.7 3.8c-.5 1.9-3.7.9-4.7.6l.8-3.4c1 .3 4.4.8 3.9 2.8zm.5-3.8c-.4 1.7-3.1.9-4 .6l.8-3.1c.9.2 3.7.7 3.2 2.5z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (norm === 'LTC') {
    return (
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#345D9D" />
        <path
          d="M14.3 18.8l-.8 2.9h8.2l-.7 2.8H9.5l1.4-5.2-1.9.7.5-2 1.9-.7 2.1-8.1h3.5l-1.7 6.7 2.7-1-.5 2-3.2 1.9z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (norm === 'ETH') {
    return (
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#627EEA" />
        <polygon points="16,5.5 15.8,6 15.8,19.4 16,19.6 22.3,15.9" fill="#FFFFFF" fillOpacity="0.85" />
        <polygon points="16,5.5 9.7,15.9 16,19.6 16,13.1" fill="#FFFFFF" />
        <polygon points="16,20.8 15.9,21 15.9,25.7 16,26.1 22.3,17.2" fill="#FFFFFF" fillOpacity="0.85" />
        <polygon points="16,26.1 16,20.8 9.7,17.2" fill="#FFFFFF" />
      </svg>
    );
  }

  if (norm === 'SOL') {
    return (
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#18181B" stroke="#14F195" strokeWidth="1.5" />
        <path
          d="M9.6 20.5c.2-.2.4-.3.7-.3h12.6c.4 0 .6.5.3.8l-2 2c-.2.2-.4.3-.7.3H7.9c-.4 0-.6-.5-.3-.8l2-2zm0-11.2c.2-.2.4-.3.7-.3h12.6c.4 0 .6.5.3.8l-2 2c-.2.2-.4.3-.7.3H7.9c-.4 0-.6-.5-.3-.8l2-2zm11.2 5.6c-.2-.2-.4-.3-.7-.3H7.5c-.4 0-.6.5-.3.8l2 2c.2.2.4.3.7.3h12.6c.4 0 .6-.5.3-.8l-2-2z"
          fill="#14F195"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="4" fill="#27272A" />
      <path d="M9 12h14v2H9zm0 6h10v2H9z" fill="#FAFAFA" />
    </svg>
  );
};
