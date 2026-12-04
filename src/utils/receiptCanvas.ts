import { formatPaymentMethodLabel } from '../components/CryptoIcons';

export interface ReceiptRenderInput {
  shopName: string;
  logoUrl?: string;
  currency: string;
  invoiceNumber: string;
  customer: string;
  orderType: string;
  status: string;
  paymentMethod?: string;
  paymentRef?: string;
  createdAt: string;
  items: Array<{ product_name: string; quantity: number; unit_price: number }>;
  discountCode?: string;
  discountAmount?: number;
  total: number;
  notes?: string;
  paidMark?: 'PAID' | 'UNPAID';
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function renderReceiptPng(input: ReceiptRenderInput): Promise<string> {
  const width = 760;
  const itemRows = Math.max(1, input.items.length);
  const height = 500 + itemRows * 38 + (input.notes ? 44 : 0);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Outer obsidian field
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, width, height);

  // Inner sharp onyx receipt card
  ctx.fillStyle = '#111114';
  ctx.strokeStyle = '#27272A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(24, 24, width - 48, height - 48, 6);
  ctx.fill();
  ctx.stroke();

  let titleX = 48;
  const logoImg = input.logoUrl ? await loadImage(input.logoUrl) : null;
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(48, 44, 44, 44, 4);
    ctx.clip();
    ctx.drawImage(logoImg, 48, 44, 44, 44);
    ctx.restore();
    titleX = 104;
  }

  // Brand & Invoice Header
  ctx.fillStyle = '#FAFAFA';
  ctx.font = '700 24px "Archivo", system-ui, sans-serif';
  ctx.fillText(input.shopName, titleX, 70);

  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(input.invoiceNumber, width - 48, 70);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '400 13px "Manrope", system-ui, sans-serif';
  ctx.fillText(`Store Invoice · ${input.createdAt.slice(0, 10)}`, 48, 104);

  // Divider
  ctx.strokeStyle = '#27272A';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(48, 122);
  ctx.lineTo(width - 48, 122);
  ctx.stroke();

  const isPaid = input.paidMark
    ? input.paidMark === 'PAID'
    : ['completed', 'paid'].includes(input.status.toLowerCase());

  const payMethodText = formatPaymentMethodLabel(input.paymentMethod);

  // Customer, Payment Method & Status metadata
  ctx.fillStyle = '#FAFAFA';
  ctx.font = '600 14px "Manrope", system-ui, sans-serif';
  ctx.fillText(`Customer: ${input.customer}`, 48, 150);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 13px "Manrope", system-ui, sans-serif';
  ctx.fillText(`Order Mode: ${input.orderType}`, 48, 176);

  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText(`Payment Method: ${payMethodText}`, 48, 202);

  ctx.fillStyle = isPaid ? '#34D399' : '#FBBF24';
  ctx.font = '600 14px "Manrope", system-ui, sans-serif';
  ctx.fillText(`Status: ${input.status.toUpperCase()}`, 420, 150);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '400 13px "JetBrains Mono", monospace';
  ctx.fillText(`Ref: ${(input.paymentRef || 'Pending').slice(0, 26)}`, 420, 176);

  ctx.beginPath();
  ctx.moveTo(48, 222);
  ctx.lineTo(width - 48, 222);
  ctx.stroke();

  // Table Header
  let y = 248;
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '600 12px "Manrope", system-ui, sans-serif';
  ctx.fillText('ITEM', 48, y);
  ctx.fillText('QTY', 470, y);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', width - 48, y);
  ctx.textAlign = 'left';
  y += 28;

  let subtotal = 0;
  for (const item of input.items) {
    const lineTotal = item.quantity * item.unit_price;
    subtotal += lineTotal;
    ctx.fillStyle = '#FAFAFA';
    ctx.font = '500 14px "Manrope", system-ui, sans-serif';
    ctx.fillText(item.product_name.slice(0, 44), 48, y);

    ctx.fillStyle = '#D4D4D8';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillText(String(item.quantity), 474, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FAFAFA';
    ctx.fillText(`${input.currency}${lineTotal.toFixed(2)}`, width - 48, y);
    ctx.textAlign = 'left';
    y += 34;
  }

  y += 8;
  ctx.beginPath();
  ctx.moveTo(48, y);
  ctx.lineTo(width - 48, y);
  ctx.stroke();
  y += 28;

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 14px "Manrope", system-ui, sans-serif';
  ctx.fillText('Subtotal', 420, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FAFAFA';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText(`${input.currency}${subtotal.toFixed(2)}`, width - 48, y);
  ctx.textAlign = 'left';
  y += 26;

  if (input.discountAmount && input.discountAmount > 0) {
    ctx.fillStyle = '#34D399';
    ctx.font = '500 14px "Manrope", system-ui, sans-serif';
    ctx.fillText(
      input.discountCode ? `Discount (${input.discountCode})` : 'Discount',
      420,
      y
    );
    ctx.textAlign = 'right';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillText(`-${input.currency}${input.discountAmount.toFixed(2)}`, width - 48, y);
    ctx.textAlign = 'left';
    y += 26;
  }

  ctx.fillStyle = '#FAFAFA';
  ctx.font = '700 18px "Archivo", system-ui, sans-serif';
  ctx.fillText('Total', 420, y + 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#F59E0B';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(`${input.currency}${input.total.toFixed(2)}`, width - 48, y + 6);
  ctx.textAlign = 'left';

  if (input.notes) {
    ctx.fillStyle = '#A1A1AA';
    ctx.font = '400 13px "Manrope", system-ui, sans-serif';
    ctx.fillText(`Notes: ${input.notes.slice(0, 76)}`, 48, y + 44);
  }

  ctx.fillStyle = '#71717A';
  ctx.font = '400 12px "Manrope", system-ui, sans-serif';
  ctx.fillText(
    `${input.shopName} · Official Invoice`,
    48,
    height - 48
  );

  // Rotated PAID / UNPAID ink stamp seal
  const stampLabel = isPaid ? 'PAID' : 'UNPAID';
  const stampSub = isPaid ? 'PAYMENT VERIFIED' : 'PAYMENT DUE';
  const stampColor = isPaid ? '#10B981' : '#EF4444';
  const stampFill = isPaid ? 'rgba(16, 185, 129, 0.10)' : 'rgba(239, 68, 68, 0.10)';
  const stampX = 152;
  const stampY = Math.max(320, height - 132);

  ctx.save();
  ctx.translate(stampX, stampY);
  ctx.rotate((-12 * Math.PI) / 180);
  ctx.globalAlpha = 0.9;

  ctx.fillStyle = stampFill;
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-96, -38, 192, 76, 4);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(-90, -32, 180, 64, 2);
  ctx.stroke();

  ctx.fillStyle = stampColor;
  ctx.textAlign = 'center';
  ctx.font = '800 28px "Archivo", system-ui, sans-serif';
  ctx.fillText(stampLabel, 0, 2);
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillText(stampSub, 0, 22);
  ctx.restore();
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
