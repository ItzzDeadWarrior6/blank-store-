(() => {
  'use strict';

  const HERO_IMAGE = '/src/assets/images/store_hero_vault_1796314950551.jpg';
  const DEFAULT_PRODUCT_IMG = '/src/assets/images/product_digital_key_1796314950779.jpg';

  const CRYPTO_OPTIONS = [
    { code: 'LTC', name: 'Litecoin', network: 'LTC Network', color: '#345D9D' },
    { code: 'BTC', name: 'Bitcoin', network: 'Bitcoin Network', color: '#F7931A' },
    { code: 'ETH', name: 'Ethereum', network: 'ERC-20 / ETH', color: '#627EEA' },
    { code: 'SOL', name: 'Solana', network: 'Solana SPL', color: '#14F195' },
  ];

  function isCryptoCode(method) {
    const raw = String(method || '').trim().toUpperCase();
    return raw === 'LTC' || raw === 'BTC' || raw === 'ETH' || raw === 'SOL';
  }

  function formatPaymentMethodLabel(method) {
    const raw = String(method || '').trim().toUpperCase();
    if (!raw || raw === 'UNSPECIFIED') return 'Not Selected';
    if (raw === 'MANUAL_TICKET') return 'Manual Ticket';
    if (raw === 'STRIPE') return 'Stripe Card (STRIPE)';
    const hit = CRYPTO_OPTIONS.find((c) => c.code === raw);
    return hit ? `${hit.name} (${hit.code})` : raw;
  }

  function cryptoSvgHtml(code, size = 20) {
    const norm = String(code || '').trim().toUpperCase();
    const wh = `width="${size}" height="${size}" style="flex-shrink:0; display:inline-block; vertical-align:middle;"`;
    if (norm === 'STRIPE') {
      return `<svg viewBox="0 0 32 32" ${wh} aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="6" fill="#635BFF"/><rect x="6" y="10" width="20" height="12" rx="2" fill="#FFFFFF" fill-opacity="0.95"/><rect x="6" y="13" width="20" height="3" fill="#312E81"/><rect x="8.5" y="18" width="6" height="2" rx="0.5" fill="#635BFF"/></svg>`;
    }
    if (norm === 'BTC') {
      return `<svg viewBox="0 0 32 32" ${wh} aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#F7931A"/><path d="M20.6 14.3c.4-1.9-1.1-3-3.1-3.6l.6-2.5-1.5-.4-.6 2.4c-.4-.1-.8-.2-1.2-.3l.6-2.4-1.5-.4-.6 2.5c-.3-.1-.7-.2-1-.2l-2.1-.5-.4 1.6s1.1.3 1.1.3c.6.2.7.6.7.9l-.7 2.8c.1 0 .1 0 .2.1h-.2l-1 4c-.1.2-.3.5-.7.4 0 0-1.1-.3-1.1-.3l-.8 1.8 2 .5c.4.1.7.2 1.1.3l-.6 2.5 1.5.4.6-2.5c.4.1.8.2 1.2.3l-.6 2.5 1.5.4.6-2.5c2.6.5 4.5.3 5.3-2 .7-1.9 0-3-.9-3.7.8-.2 1.4-.8 1.5-1.9zm-2.7 3.8c-.5 1.9-3.7.9-4.7.6l.8-3.4c1 .3 4.4.8 3.9 2.8zm.5-3.8c-.4 1.7-3.1.9-4 .6l.8-3.1c.9.2 3.7.7 3.2 2.5z" fill="#FFFFFF"/></svg>`;
    }
    if (norm === 'LTC') {
      return `<svg viewBox="0 0 32 32" ${wh} aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#345D9D"/><path d="M14.3 18.8l-.8 2.9h8.2l-.7 2.8H9.5l1.4-5.2-1.9.7.5-2 1.9-.7 2.1-8.1h3.5l-1.7 6.7 2.7-1-.5 2-3.2 1.9z" fill="#FFFFFF"/></svg>`;
    }
    if (norm === 'ETH') {
      return `<svg viewBox="0 0 32 32" ${wh} aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#627EEA"/><polygon points="16,5.5 15.8,6 15.8,19.4 16,19.6 22.3,15.9" fill="#FFFFFF" fill-opacity="0.85"/><polygon points="16,5.5 9.7,15.9 16,19.6 16,13.1" fill="#FFFFFF"/><polygon points="16,20.8 15.9,21 15.9,25.7 16,26.1 22.3,17.2" fill="#FFFFFF" fill-opacity="0.85"/><polygon points="16,26.1 16,20.8 9.7,17.2" fill="#FFFFFF"/></svg>`;
    }
    if (norm === 'SOL') {
      return `<svg viewBox="0 0 32 32" ${wh} aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#18181B" stroke="#14F195" stroke-width="1.5"/><path d="M9.6 20.5c.2-.2.4-.3.7-.3h12.6c.4 0 .6.5.3.8l-2 2c-.2.2-.4.3-.7.3H7.9c-.4 0-.6-.5-.3-.8l2-2zm0-11.2c.2-.2.4-.3.7-.3h12.6c.4 0 .6.5.3.8l-2 2c-.2.2-.4.3-.7.3H7.9c-.4 0-.6-.5-.3-.8l2-2zm11.2 5.6c-.2-.2-.4-.3-.7-.3H7.5c-.4 0-.6.5-.3.8l2 2c.2.2.4.3.7.3h12.6c.4 0 .6-.5.3-.8l-2-2z" fill="#14F195"/></svg>`;
    }
    return `<svg viewBox="0 0 32 32" ${wh} aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="4" fill="#27272A"/><path d="M9 12h14v2H9zm0 6h10v2H9z" fill="#FAFAFA"/></svg>`;
  }

  const PERMISSION_LABELS = {
    manage_products: 'Add / Edit / Remove / Mass Import Products',
    manage_stock: 'Add / Remove / Clear Stock',
    manage_orders: 'Approve / Reject Orders & Respond to Enquiries',
    view_revenue: 'View Revenue & Financial Analytics',
    manage_users: 'Manage Verified Discord Users',
    manage_admins: 'Add & Manage Sub-Admins',
  };

  function parseInitialStripeReturn() {
    const params = new URLSearchParams(window.location.search);
    const oid = Number(params.get('order_id') || '0');
    let parsed = null;
    if (params.get('stripe_success') === '1' && oid > 0) {
      parsed = {
        type: 'success',
        orderId: oid,
        sessionId: String(params.get('session_id') || '').trim(),
      };
    } else if (params.get('stripe_cancel') === '1' && oid > 0) {
      parsed = { type: 'cancel', orderId: oid };
    }
    if (params.has('stripe_success') || params.has('stripe_cancel')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    return parsed;
  }

  const state = {
    shopInfo: {
      shopName: 'BLANK STORE',
      logoUrl: '',
      currency: '$',
      paymentInstructions: 'Select LTC, BTC, ETH, SOL, or Stripe Card at checkout.',
      ownerDiscordId: '',
      discordConnected: false,
      cryptoAddresses: { LTC: '', BTC: '', ETH: '', SOL: '' },
      stripeEnabled: false,
      stripePublishableKey: '',
      stripeCurrency: 'usd',
    },
    products: [],
    loadingProducts: true,
    activePage: 'store',
    loginTab: 'customer',
    bootstrapStatus: { needsSetup: false, envManaged: false },
    session: null,

    // Storefront filters & per-product qty
    storeSearch: '',
    storeCategory: 'All',
    cardQty: {},

    // Cart
    cartOpen: false,
    cartItems: [],
    cartSubtotal: 0,
    cartMode: 'auto_buy',
    cartSelectedCoin: null,
    cartCopiedAddr: false,
    cartDiscountCode: '',
    cartAppliedDiscount: null,
    cartError: '',
    cartCheckingOut: false,

    // Enquiries
    enqProduct: '',
    enqPrice: '',
    enqNotes: '',
    enqMatches: [],
    myEnquiries: [],
    enqMsg: '',
    enqErr: '',

    // Orders & Bills + Stripe
    orders: [],
    activeBill: null,
    activeBillPng: '',
    orderCoinChoices: {},
    orderRefInputs: {},
    orderStripeUrls: {},
    stripeBusyOrderId: null,
    pendingStripeReturn: parseInitialStripeReturn(),
    copiedOrderId: null,
    ordersMsg: '',
    ordersErr: '',

    // Admin
    adminTab: 'overview',
    adminOverview: null,
    adminProducts: [],
    adminOrders: [],
    adminEnquiries: [],
    adminDiscounts: [],
    adminUsers: [],
    adminAccounts: [],
    adminAuditLogs: [],
    adminBackups: [],
    adminEnvConfig: null,
    selectedStockPid: 0,
    stockUnits: [],
    editingVoucherCode: null,
    newAdminPerms: ['manage_products', 'manage_stock', 'manage_orders'],
    rcpPreviewUrl: '',
    restoringBackup: false,
    adminMsg: '',
    adminErr: '',

    toastTimer: null,
  };

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(n) {
    return `${esc(state.shopInfo.currency)}${Number(n || 0).toFixed(2)}`;
  }

  function showToast(msg) {
    const el = document.getElementById('toast-mount');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 4200);
  }

  async function api(path, opts = {}) {
    const headers = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // ---------------- Canvas PNG Receipt Renderer ----------------

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function renderReceiptPng(input) {
    const width = 760;
    const itemRows = Math.max(1, input.items.length);
    const height = 500 + itemRows * 38 + (input.notes ? 44 : 0);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#09090B';
    ctx.fillRect(0, 0, width, height);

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
    ctx.fillText(`Store Invoice · ${String(input.createdAt || '').slice(0, 10)}`, 48, 104);

    ctx.strokeStyle = '#27272A';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(48, 122);
    ctx.lineTo(width - 48, 122);
    ctx.stroke();

    const isPaid = input.paidMark
      ? input.paidMark === 'PAID'
      : ['completed', 'paid'].includes(String(input.status || '').toLowerCase());

    const payMethodText = formatPaymentMethodLabel(input.paymentMethod);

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
    ctx.fillText(`Status: ${String(input.status || '').toUpperCase()}`, 420, 150);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '400 13px "JetBrains Mono", monospace';
    ctx.fillText(`Ref: ${String(input.paymentRef || 'Pending').slice(0, 26)}`, 420, 176);

    ctx.beginPath();
    ctx.moveTo(48, 222);
    ctx.lineTo(width - 48, 222);
    ctx.stroke();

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
    for (const it of input.items) {
      const lineTotal = Number(it.quantity) * Number(it.unit_price);
      subtotal += lineTotal;
      ctx.fillStyle = '#FAFAFA';
      ctx.font = '500 14px "Manrope", system-ui, sans-serif';
      ctx.fillText(String(it.product_name || '').slice(0, 44), 48, y);

      ctx.fillStyle = '#D4D4D8';
      ctx.font = '500 14px "JetBrains Mono", monospace';
      ctx.fillText(String(it.quantity), 474, y);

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
      ctx.fillText(input.discountCode ? `Discount (${input.discountCode})` : 'Discount', 420, y);
      ctx.textAlign = 'right';
      ctx.font = '500 14px "JetBrains Mono", monospace';
      ctx.fillText(`-${input.currency}${Number(input.discountAmount).toFixed(2)}`, width - 48, y);
      ctx.textAlign = 'left';
      y += 26;
    }

    ctx.fillStyle = '#FAFAFA';
    ctx.font = '700 18px "Archivo", system-ui, sans-serif';
    ctx.fillText('Total', 420, y + 6);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#F59E0B';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(`${input.currency}${Number(input.total).toFixed(2)}`, width - 48, y + 6);
    ctx.textAlign = 'left';

    if (input.notes) {
      ctx.fillStyle = '#A1A1AA';
      ctx.font = '400 13px "Manrope", system-ui, sans-serif';
      ctx.fillText(`Notes: ${String(input.notes).slice(0, 76)}`, 48, y + 44);
    }

    ctx.fillStyle = '#71717A';
    ctx.font = '400 12px "Manrope", system-ui, sans-serif';
    ctx.fillText(`${input.shopName} · Official Invoice`, 48, height - 48);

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

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // ---------------- Data Loaders ----------------

  async function loadShopData() {
    try {
      const info = await api('/api/shop/info');
      state.shopInfo = info;
      document.title = info.shopName || 'BLANK STORE';
    } catch (_) {}
    state.loadingProducts = true;
    renderMain();
    try {
      const res = await api('/api/products');
      state.products = res.products || [];
    } catch (_) {
      state.products = [];
    } finally {
      state.loadingProducts = false;
      renderAll();
    }
  }

  async function loadCart() {
    if (!state.session || state.session.role !== 'customer') {
      state.cartItems = [];
      state.cartSubtotal = 0;
      return;
    }
    try {
      const res = await api('/api/customer/cart', { token: state.session.token });
      state.cartItems = res.items || [];
      state.cartSubtotal = Number(res.subtotal || 0);
    } catch (_) {
      state.cartItems = [];
      state.cartSubtotal = 0;
    }
  }

  async function loadOrdersAndBill(orderIdToOpen) {
    if (!state.session || state.session.role !== 'customer') return;
    try {
      const res = await api('/api/customer/orders', { token: state.session.token });
      state.orders = res.orders || [];
      for (const ord of state.orders) {
        const pm = String(ord.payment_method || '').trim().toUpperCase();
        if (!state.orderCoinChoices[ord.id]) {
          if (pm === 'STRIPE') state.orderCoinChoices[ord.id] = 'STRIPE';
          else if (isCryptoCode(pm)) state.orderCoinChoices[ord.id] = pm;
        }
      }
      const targetId = orderIdToOpen || (state.activeBill ? state.activeBill.id : (state.orders[0] && state.orders[0].id));
      if (targetId) {
        const bres = await api(`/api/customer/orders/${targetId}/bill`, { token: state.session.token });
        state.activeBill = bres.bill;
        state.activeBillPng = await renderReceiptPng({
          shopName: bres.bill.shopName,
          logoUrl: state.shopInfo.logoUrl,
          currency: bres.bill.currency,
          invoiceNumber: bres.bill.invoiceNumber,
          customer: bres.bill.customer_username,
          orderType: bres.bill.order_type,
          status: bres.bill.status,
          paymentMethod: bres.bill.payment_method,
          paymentRef: bres.bill.payment_reference,
          createdAt: bres.bill.created_at,
          items: bres.bill.items,
          discountCode: bres.bill.discount_code,
          discountAmount: bres.bill.discount_amount,
          total: bres.bill.total,
          notes: bres.bill.notes,
        });
      } else {
        state.activeBill = null;
        state.activeBillPng = '';
      }
    } catch (_) {}
    renderMain();
  }

  async function processPendingStripeReturn() {
    const pending = state.pendingStripeReturn;
    if (!pending) return;
    if (!state.session || state.session.role !== 'customer') {
      navigate('login', 'customer');
      showToast(
        pending.type === 'success'
          ? `Sign in to finalize your Stripe payment for Order #${pending.orderId}.`
          : `Sign in to view your unpaid Order #${pending.orderId}.`
      );
      return;
    }
    state.pendingStripeReturn = null;
    if (pending.type === 'cancel') {
      navigate('orders');
      showToast(`Stripe checkout cancelled for Order #${pending.orderId}.`);
      return;
    }
    try {
      await api(`/api/customer/orders/${pending.orderId}/verify-stripe`, {
        method: 'POST',
        token: state.session.token,
        body: { sessionId: pending.sessionId },
      });
      await loadCart();
      await loadShopData();
      navigate('orders');
      await loadOrdersAndBill(pending.orderId);
      showToast(`Stripe payment verified for Order #${pending.orderId}!`);
    } catch (err) {
      navigate('orders');
      showToast(err.message || 'Unable to verify Stripe payment automatically.');
    }
  }

  async function loadEnquiryMatches() {
    const params = new URLSearchParams();
    if (state.enqProduct.trim()) params.set('q', state.enqProduct.trim());
    const mp = Number(state.enqPrice);
    if (Number.isFinite(mp) && mp > 0) params.set('maxPrice', String(mp));
    try {
      const res = await api(`/api/products?${params.toString()}`);
      state.enqMatches = res.products || [];
    } catch (_) {
      state.enqMatches = [];
    }
    const box = document.getElementById('live-matches-box');
    if (box) box.innerHTML = renderEnquiryMatchesHtml();
  }

  async function loadMyEnquiries() {
    if (!state.session || state.session.role !== 'customer') return;
    try {
      const res = await api('/api/customer/enquiries', { token: state.session.token });
      state.myEnquiries = res.enquiries || [];
      renderMain();
    } catch (_) {}
  }

  function hasAdminPerm(perm) {
    const adm = state.session && state.session.role === 'admin' ? state.session : null;
    if (!adm) return false;
    return adm.isSuperAdmin || (adm.permissions || []).includes(perm);
  }

  async function loadAdminAll() {
    const adm = state.session && state.session.role === 'admin' ? state.session : null;
    if (!adm) return;
    const tok = adm.token;
    const jobs = [
      api('/api/admin/overview', { token: tok }).then((r) => (state.adminOverview = r)).catch(() => {}),
      api('/api/admin/products', { token: tok })
        .then((r) => {
          state.adminProducts = r.products || [];
          if (!state.selectedStockPid && state.adminProducts.length > 0) {
            state.selectedStockPid = state.adminProducts[0].id;
          }
        })
        .catch(() => {}),
    ];
    if (hasAdminPerm('manage_orders')) {
      jobs.push(api('/api/admin/orders', { token: tok }).then((r) => (state.adminOrders = r.orders || [])).catch(() => {}));
      jobs.push(api('/api/admin/enquiries', { token: tok }).then((r) => (state.adminEnquiries = r.enquiries || [])).catch(() => {}));
    }
    if (hasAdminPerm('manage_products')) {
      jobs.push(api('/api/admin/discounts', { token: tok }).then((r) => (state.adminDiscounts = r.discounts || [])).catch(() => {}));
    }
    if (hasAdminPerm('manage_users')) {
      jobs.push(api('/api/admin/users', { token: tok }).then((r) => (state.adminUsers = r.users || [])).catch(() => {}));
    }
    if (hasAdminPerm('manage_admins')) {
      jobs.push(api('/api/admin/admins', { token: tok }).then((r) => (state.adminAccounts = r.admins || [])).catch(() => {}));
      jobs.push(api('/api/admin/audit-logs', { token: tok }).then((r) => (state.adminAuditLogs = r.logs || [])).catch(() => {}));
    }
    if (adm.isSuperAdmin) {
      jobs.push(api('/api/admin/backups', { token: tok }).then((r) => (state.adminBackups = r.backups || [])).catch(() => {}));
      jobs.push(api('/api/admin/env-config', { token: tok }).then((r) => (state.adminEnvConfig = r.config || null)).catch(() => {}));
    }
    await Promise.all(jobs);
    await loadAdminStockUnits();
    renderMain();
  }

  async function loadAdminStockUnits() {
    if (!state.selectedStockPid || !hasAdminPerm('manage_stock')) return;
    const target = state.adminProducts.find((p) => p.id === state.selectedStockPid);
    if (target && target.delivery_type === 'manual') {
      state.stockUnits = [];
      return;
    }
    try {
      const r = await api(`/api/admin/products/${state.selectedStockPid}/stock`, {
        token: state.session.token,
      });
      state.stockUnits = r.stock || [];
    } catch (_) {
      state.stockUnits = [];
    }
  }

  // ---------------- Navigation & Actions ----------------

  function navigate(page, loginDefaultTab) {
    if (page === 'admin' && (!state.session || state.session.role !== 'admin')) {
      state.loginTab = 'admin';
      state.activePage = 'login';
      loadBootstrapStatus();
      renderAll();
      return;
    }
    if (page === 'login') {
      state.loginTab = loginDefaultTab || 'customer';
      loadBootstrapStatus();
    }
    state.activePage = page;
    renderAll();
    if (page === 'orders' && state.session?.role === 'customer') loadOrdersAndBill();
    if (page === 'enquiry') {
      loadEnquiryMatches();
      if (state.session?.role === 'customer') loadMyEnquiries();
    }
    if (page === 'admin' && state.session?.role === 'admin') loadAdminAll();
  }

  async function loadBootstrapStatus() {
    try {
      state.bootstrapStatus = await api('/api/auth/admin/bootstrap-status');
      renderMain();
    } catch (_) {}
  }

  async function addToCart(productId, mode, quantity) {
    if (!state.session || state.session.role !== 'customer') {
      navigate('login', 'customer');
      showToast('Sign in with your Discord-verified account to continue.');
      return;
    }
    try {
      const existing = state.cartItems.find((i) => i.product_id === productId);
      const safeAdd = Math.max(1, Math.min(25, Math.floor(quantity || 1)));
      const nextQty = Math.min(25, (existing ? existing.quantity : 0) + safeAdd);
      await api('/api/customer/cart', {
        method: 'POST',
        token: state.session.token,
        body: { productId, quantity: nextQty },
      });
      await loadCart();
      state.cartMode = mode === 'manual_ticket' ? 'manual_ticket' : 'auto_buy';
      state.cartOpen = true;
      renderAll();
      if (mode === 'manual_ticket') {
        showToast('Added to cart — Manual Ticket selected for staff support.');
      }
    } catch (err) {
      showToast(err.message || 'Unable to add item to cart.');
    }
  }

  async function logout() {
    if (state.session?.token) {
      await api('/api/auth/logout', { method: 'POST', token: state.session.token }).catch(() => {});
    }
    state.session = null;
    state.cartItems = [];
    state.cartSubtotal = 0;
    state.cartOpen = false;
    state.activePage = 'store';
    renderAll();
    showToast('Signed out.');
  }

  // ---------------- Renderers ----------------

  function renderNavbar() {
    const mount = document.getElementById('navbar-mount');
    if (!mount) return;
    const totalCart = state.cartItems.reduce((s, i) => s + Number(i.quantity || 0), 0);
    const isAdmin = state.session?.role === 'admin';

    mount.innerHTML = `
      <div class="nav-inner">
        <button type="button" class="brand-btn" data-nav="store">
          ${state.shopInfo.logoUrl ? `<img class="brand-logo" src="${esc(state.shopInfo.logoUrl)}" alt="${esc(state.shopInfo.shopName)}" referrerpolicy="no-referrer" onerror="this.style.display='none'" />` : ''}
          <span class="brand-name">${esc(state.shopInfo.shopName)}</span>
        </button>

        <nav class="nav-links">
          <button type="button" class="nav-link ${state.activePage === 'store' ? 'active' : ''}" data-nav="store">Shop</button>
          <button type="button" class="nav-link ${state.activePage === 'enquiry' ? 'active' : ''}" data-nav="enquiry">Request Item</button>
          <button type="button" class="nav-link ${state.activePage === 'orders' ? 'active' : ''}" data-nav="orders">Orders &amp; Invoices</button>
          ${isAdmin ? `<button type="button" class="nav-link ${state.activePage === 'admin' ? 'active' : ''}" data-nav="admin">Admin Console</button>` : ''}
        </nav>

        <div class="nav-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-cart">
            Cart <span class="mono">(${totalCart})</span>
          </button>
          ${
            state.session
              ? `<span class="text-xs text-muted">${esc(state.session.username)}</span>
                 <button type="button" class="btn btn-secondary btn-sm" id="btn-logout">Sign Out</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-nav="login">Sign In</button>`
          }
        </div>
      </div>
    `;
  }

  function renderCatalogGridHtml() {
    const q = state.storeSearch.trim().toLowerCase();
    const filtered = state.products.filter((p) => {
      const matchesCat = state.storeCategory === 'All' || (p.category || 'General') === state.storeCategory;
      const matchesQ =
        !q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });

    if (state.loadingProducts) {
      return `<div class="card card-pad text-sm text-muted">Loading catalog...</div>`;
    }

    if (filtered.length === 0) {
      return `
        <div class="card card-pad" style="text-align:center; padding:3rem;">
          <p style="font-size:1rem; font-weight:600; color:#fff;">No products match that filter</p>
          <p class="text-sm text-muted" style="margin-top:0.5rem;">Try another search term or send a custom item request with your budget.</p>
          <button type="button" class="btn btn-primary btn-sm" style="margin-top:1.25rem;" data-nav="enquiry">Request an Item</button>
        </div>
      `;
    }

    return `
      <div class="product-grid">
        ${filtered
          .map((p) => {
            const isManual = p.delivery_type === 'manual';
            const stockCount = Number(p.stock_count || 0);
            const maxQty = stockCount > 0 ? Math.min(25, stockCount) : 1;
            const qty = Math.max(1, Math.min(maxQty, Number(state.cardQty[p.id] || 1)));
            const stockLabel =
              stockCount > 0
                ? `${stockCount} in stock${isManual ? ' · Manual' : ''}`
                : isManual
                  ? 'Out of stock'
                  : 'Ticket only';
            const imgSrc = p.image_url || DEFAULT_PRODUCT_IMG;
            const desc =
              p.description ||
              (isManual
                ? 'Delivered manually by staff after checkout.'
                : 'Instant delivery after payment confirmation.');
            return `
              <article class="product-card" data-pid="${p.id}">
                <div>
                  <div class="product-img-wrap">
                    <img src="${esc(imgSrc)}" alt="${esc(p.name)}" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${DEFAULT_PRODUCT_IMG}'" />
                  </div>
                  <div class="product-body">
                    <div class="product-meta">
                      <span>${esc(p.category || 'General')}</span>
                      <span>·</span>
                      <span class="mono">${esc(stockLabel)}</span>
                    </div>
                    <h3 class="product-title">${esc(p.name)}</h3>
                    <p class="product-desc">${esc(desc)}</p>
                  </div>
                </div>
                <div class="product-footer">
                  <div class="price-qty-row">
                    <span class="product-price">${money(p.price)}</span>
                    <div class="qty-stepper">
                      <span class="text-xs text-muted">Qty</span>
                      <button type="button" class="qty-btn" data-qty-dec="${p.id}">-</button>
                      <input type="number" class="qty-input" min="1" max="${maxQty}" value="${qty}" data-qty-input="${p.id}" />
                      <button type="button" class="qty-btn" data-qty-inc="${p.id}">+</button>
                    </div>
                  </div>
                  <div class="action-2col">
                    <button type="button" class="btn btn-secondary btn-sm" data-buy-ticket="${p.id}">Ticket</button>
                    <button type="button" class="btn btn-primary btn-sm" ${stockCount < 1 ? 'disabled' : ''} data-buy-auto="${p.id}">
                      ${isManual ? 'Order Now' : 'Add to Cart'}
                    </button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderStorefrontView() {
    const categories = ['All', ...new Set(state.products.map((p) => p.category || 'General'))];
    return `
      <div class="container">
        <section class="hero-box">
          <div class="hero-body">
            <div>
              <p class="hero-eyebrow">${esc(state.shopInfo.shopName)} · Crypto Vault</p>
              <h1 class="hero-title">Digital Goods, Aged Accounts &amp; Instant Delivery.</h1>
              <p class="hero-sub">
                Pay securely with Litecoin, Bitcoin, Ethereum, or Solana for verified instant stock, or open a dedicated Discord ticket for manual fulfillment.
              </p>
            </div>
            <div class="stack-lg">
              <div class="hero-actions">
                <a href="#catalog-grid" class="btn btn-primary">Shop Catalog</a>
                <button type="button" class="btn btn-secondary" data-nav="enquiry">Request an Item</button>
              </div>
              <div class="hero-meta">
                <span class="mono">${state.products.length} items listed</span>
                <span>·</span>
                <span>LTC · BTC · ETH · SOL</span>
                <span>·</span>
                <span>Signed PNG invoices</span>
              </div>
            </div>
          </div>
          <div class="hero-media">
            <img src="${esc(HERO_IMAGE)}" alt="${esc(state.shopInfo.shopName)}" referrerpolicy="no-referrer" onerror="this.style.display='none'" />
          </div>
        </section>

        <section id="catalog-grid">
          <div class="catalog-header">
            <div>
              <h2 style="font-size:1.5rem; font-weight:700; color:#fff;">Products</h2>
              <p class="text-sm text-muted" style="margin-top:0.25rem;">
                Prices in ${esc(state.shopInfo.currency)}
              </p>
            </div>
            <div class="catalog-controls">
              <input id="store-search" type="search" class="input" style="width:220px;" value="${esc(state.storeSearch)}" placeholder="Search products..." />
              <div class="category-tabs">
                ${categories
                  .map(
                    (c) => `
                    <button type="button" class="cat-btn ${state.storeCategory === c ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>
                  `
                  )
                  .join('')}
              </div>
            </div>
          </div>
          <div id="catalog-results">${renderCatalogGridHtml()}</div>
        </section>
      </div>
    `;
  }

  function renderEnquiryMatchesHtml() {
    if (state.enqMatches.length === 0) {
      return `<p class="text-sm text-muted" style="padding:1.25rem 0;">Nothing in current stock matches that price. Submit the form on the left and our staff will reply on Discord if we can supply it.</p>`;
    }
    return `
      <div class="list-divide">
        ${state.enqMatches
          .map(
            (p) => `
            <div class="row-between" style="padding:0.9rem 0;">
              <div>
                <p class="text-sm" style="font-weight:600; color:#fff;">${esc(p.name)}</p>
                <p class="text-xs text-muted" style="margin-top:0.2rem;">${esc(p.category)} · <span class="mono">${p.stock_count} in stock</span></p>
              </div>
              <div class="row-gap">
                <span class="mono text-sm" style="font-weight:600; color:#fff;">${money(p.price)}</span>
                <button type="button" class="btn btn-primary btn-sm" ${p.stock_count < 1 ? 'disabled' : ''} data-quick-buy="${p.id}">Add to Cart</button>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    `;
  }

  function renderEnquiryView() {
    const isCust = state.session?.role === 'customer';
    return `
      <div class="container stack-lg">
        <div style="max-width:40rem;">
          <h1 style="font-size:1.85rem; font-weight:700; color:#fff;">Request an Item</h1>
          <p class="text-sm text-muted" style="margin-top:0.45rem; line-height:1.6;">
            Looking for a specific account or price? Check what is in stock below, or send a request directly to our team on Discord.
          </p>
        </div>

        <div class="grid-12">
          <form id="enquiry-form" class="col-5 card card-pad stack-md">
            <h2 style="font-size:1.1rem; font-weight:600; color:#fff;">Send Request to Staff</h2>
            ${state.enqErr ? `<div class="alert alert-error">${esc(state.enqErr)}</div>` : ''}
            ${state.enqMsg ? `<div class="alert alert-success">${esc(state.enqMsg)}</div>` : ''}
            <div>
              <label class="field-label">What are you looking for?</label>
              <input id="enq-product" type="text" required class="input" value="${esc(state.enqProduct)}" placeholder="Account, subscription, or service name" />
            </div>
            <div>
              <label class="field-label">Your Budget (${esc(state.shopInfo.currency)})</label>
              <input id="enq-price" type="number" step="0.01" min="0.01" required class="input mono" value="${esc(state.enqPrice)}" placeholder="0.00" />
            </div>
            <div>
              <label class="field-label">Details or Quantity (Optional)</label>
              <textarea id="enq-notes" rows="3" class="textarea" placeholder="Quantity needed, payment method, or specific details...">${esc(state.enqNotes)}</textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-full">${isCust ? 'Send Request' : 'Sign In to Send Request'}</button>
          </form>

          <div class="col-7 stack-lg">
            <div class="card card-pad">
              <div class="row-between" style="margin-bottom:0.75rem;">
                <h2 style="font-size:1.1rem; font-weight:600; color:#fff;">In Stock Now</h2>
                <span class="mono text-xs text-muted">${state.enqMatches.length} match(es)</span>
              </div>
              <div id="live-matches-box">${renderEnquiryMatchesHtml()}</div>
            </div>

            ${
              isCust
                ? `
              <div class="card card-pad">
                <h2 style="font-size:1.1rem; font-weight:600; color:#fff; margin-bottom:0.75rem;">Your Requests</h2>
                ${
                  state.myEnquiries.length === 0
                    ? `<p class="text-sm text-muted">You have not sent any item requests yet.</p>`
                    : `<div class="list-divide">
                        ${state.myEnquiries
                          .map(
                            (e) => `
                            <div style="padding:0.85rem 0;">
                              <div class="row-between">
                                <span class="text-sm" style="font-weight:600; color:#fff;">#${e.id} · ${esc(e.query_product)}</span>
                                <span class="mono text-xs text-muted">Budget ${money(e.target_price)} · ${esc(e.status)}</span>
                              </div>
                              ${e.staff_offer ? `<div class="alert alert-success" style="margin-top:0.5rem; margin-bottom:0;">Staff Offer: ${esc(e.staff_offer)}</div>` : ''}
                            </div>
                          `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            `
                : ''
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderOrdersView() {
    if (!state.session || state.session.role !== 'customer') {
      return `
        <div class="container" style="max-width:560px; text-align:center; padding-top:4rem;">
          <h1 style="font-size:1.65rem; font-weight:700; color:#fff;">My Orders &amp; Invoices</h1>
          <p class="text-sm text-muted" style="margin-top:0.6rem;">
            Sign in with your Discord account to check your order history, select crypto payment, submit transaction IDs, and download PNG invoices.
          </p>
          <button type="button" class="btn btn-primary" style="margin-top:1.5rem;" data-nav="login">Sign In</button>
        </div>
      `;
    }

    const bill = state.activeBill;
    const isPaid = bill && ['completed', 'paid'].includes(String(bill.status || '').toLowerCase());
    const cryptoAddresses = state.shopInfo.cryptoAddresses || {};

    return `
      <div class="container stack-lg">
        <div class="no-print">
          <h1 style="font-size:1.85rem; font-weight:700; color:#fff;">My Orders &amp; Invoices</h1>
          <p class="text-sm text-muted" style="margin-top:0.35rem;">
            Account: <strong style="color:#fff;">${esc(state.session.username)}</strong> · <span class="mono">${state.orders.length}</span> order(s)
          </p>
        </div>

        ${state.ordersErr ? `<div class="alert alert-error no-print">${esc(state.ordersErr)}</div>` : ''}
        ${state.ordersMsg ? `<div class="alert alert-success no-print">${esc(state.ordersMsg)}</div>` : ''}

        <div class="grid-12">
          <div class="col-7 card no-print" style="overflow:hidden;">
            ${
              state.orders.length === 0
                ? `<p class="card-pad text-sm text-muted">No orders placed yet. Add items from the shop to get started.</p>`
                : `<div class="list-divide">
                    ${state.orders
                      .map((o) => {
                        const pmUpper = String(o.payment_method || '').trim().toUpperCase();
                        const chosenCoin =
                          state.orderCoinChoices[o.id] ||
                          (pmUpper === 'STRIPE'
                            ? 'STRIPE'
                            : isCryptoCode(pmUpper)
                              ? pmUpper
                              : '');
                        const chosenCrypto = isCryptoCode(chosenCoin) ? chosenCoin : '';
                        const chosenAddr = chosenCrypto ? String(cryptoAddresses[chosenCrypto] || '').trim() : '';
                        const isStripeChosen = chosenCoin === 'STRIPE';
                        const activeStripeUrl = String(state.orderStripeUrls[o.id] || '').trim();
                        const busyStripe = state.stripeBusyOrderId === o.id;
                        const stripeEnabled = Boolean(state.shopInfo.stripeEnabled);
                        const isOpenOrder = ['awaiting_payment', 'ticket_open'].includes(o.status);
                        return `
                        <div class="card-pad stack-sm">
                          <div class="row-between">
                            <div>
                              <p class="mono text-sm" style="font-weight:600; color:#fff;">
                                Order #${o.id} · ${o.order_type === 'manual_ticket' ? 'Manual Ticket' : 'Auto-Buy'}
                              </p>
                              <div class="row-gap text-xs text-muted" style="margin-top:0.25rem;">
                                <span>${esc(String(o.created_at).slice(0, 10))}</span>
                                <span>·</span>
                                <span>Status: <span style="color:#fafafa;">${esc(o.status)}</span></span>
                                <span>·</span>
                                <span class="pay-method-inline">${cryptoSvgHtml(o.payment_method, 14)}<span>${esc(formatPaymentMethodLabel(o.payment_method))}</span></span>
                              </div>
                            </div>
                            <div class="row-gap">
                              <span class="mono" style="font-size:1rem; font-weight:700; color:#fff;">${money(o.total)}</span>
                              <button type="button" class="btn btn-secondary btn-sm" data-open-bill="${o.id}">View Bill</button>
                            </div>
                          </div>
                          <div class="stack-xs text-xs text-muted">
                            ${(o.items || [])
                              .map(
                                (it) => `<div class="row-between"><span>${esc(it.product_name)} × ${it.quantity}</span><span class="mono">${money(it.unit_price * it.quantity)}</span></div>`
                              )
                              .join('')}
                          </div>
                          ${
                            isOpenOrder
                              ? `
                            <div class="card card-pad stack-sm" style="background:var(--bg-page); padding:0.9rem;">
                              <div class="row-between">
                                <span class="text-xs" style="font-weight:600; color:#d4d4d8;">1. Select Payment Method</span>
                                ${chosenCoin ? `<span class="mono text-xs" style="color:var(--amber);">${esc(formatPaymentMethodLabel(chosenCoin))}</span>` : ''}
                              </div>
                              <div class="crypto-grid" style="grid-template-columns:repeat(auto-fit, minmax(105px, 1fr));">
                                ${CRYPTO_OPTIONS.map(
                                  (c) => `
                                  <button type="button" class="crypto-card crypto-card-sm ${chosenCoin === c.code ? 'selected' : ''}" data-order-coin="${o.id}" data-coin="${c.code}">
                                    ${cryptoSvgHtml(c.code, 16)}
                                    <span class="mono text-xs" style="font-weight:700;">${c.code}</span>
                                  </button>
                                `
                                ).join('')}
                                <button type="button" class="crypto-card crypto-card-sm ${isStripeChosen ? 'stripe-selected' : ''}" data-order-coin="${o.id}" data-coin="STRIPE">
                                  ${cryptoSvgHtml('STRIPE', 16)}
                                  <span class="mono text-xs" style="font-weight:700;">CARD</span>
                                </button>
                              </div>
                              ${
                                isStripeChosen
                                  ? `<div class="stripe-box stack-xs">
                                      <p class="text-xs" style="color:#c7d2fe; font-weight:600;">Pay ${money(o.total)} via Stripe Card Checkout</p>
                                      ${!stripeEnabled ? `<p class="text-xs" style="color:#fca5a5;">Stripe secret key is not configured yet in .env or Main Admin → Bot &amp; Env Config.</p>` : ''}
                                      <div class="row-gap">
                                        <button type="button" class="btn btn-stripe btn-sm" ${!stripeEnabled || busyStripe ? 'disabled' : ''} data-stripe-link="${o.id}">
                                          ${busyStripe ? 'Contacting Stripe...' : activeStripeUrl || o.stripe_session_id ? 'Create Fresh Stripe Link' : 'Pay with Stripe (Card)'}
                                        </button>
                                        ${activeStripeUrl ? `<a href="${esc(activeStripeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="text-decoration:none;">Open Stripe Checkout</a>` : ''}
                                        ${(activeStripeUrl || o.stripe_session_id) ? `<button type="button" class="btn btn-emerald btn-sm" ${!stripeEnabled || busyStripe ? 'disabled' : ''} data-stripe-verify="${o.id}">Verify Stripe Payment</button>` : ''}
                                      </div>
                                    </div>`
                                  : `
                                    ${
                                      chosenCrypto
                                        ? `<div class="wallet-box" style="padding:0.65rem 0.75rem;">
                                            <div class="row-between">
                                              <span class="text-xs" style="color:var(--amber); font-weight:600;">Send ${money(o.total)} in ${esc(chosenCrypto)} to:</span>
                                              ${chosenAddr ? `<button type="button" class="btn btn-secondary btn-sm" data-copy-order-wallet="${o.id}" data-addr="${esc(chosenAddr)}">${state.copiedOrderId === o.id ? 'Copied' : 'Copy'}</button>` : ''}
                                            </div>
                                            <p class="wallet-addr" style="margin-top:0.3rem;">${chosenAddr ? esc(chosenAddr) : `No ${esc(chosenCrypto)} wallet configured in .env yet — ask staff in Discord.`}</p>
                                          </div>`
                                        : ''
                                    }
                                    <form class="row-gap payref-form" data-oid="${o.id}">
                                      <input type="text" class="input mono" style="flex:1;" data-order-ref-input="${o.id}" value="${esc(state.orderRefInputs[o.id] || '')}" ${chosenCrypto ? '' : 'disabled'} placeholder="${chosenCrypto ? `2. Enter ${chosenCrypto} transaction ID / hash...` : 'Select a cryptocurrency above before entering TXID'}" required />
                                      <button type="submit" class="btn btn-primary btn-sm" ${chosenCrypto ? '' : 'disabled'}>Submit Ref</button>
                                    </form>
                                  `
                              }
                            </div>
                          `
                              : ''
                          }
                        </div>
                      `;
                      })
                      .join('')}
                  </div>`
            }
          </div>

          <div class="col-5 card card-pad">
            ${
              bill
                ? `
              <div class="stack-md">
                <div class="row-between" style="border-bottom:1px solid var(--border-subtle); padding-bottom:1rem;">
                  <div>
                    <div class="row-gap">
                      <span class="mono text-xs" style="color:var(--amber);">${esc(bill.invoiceNumber)}</span>
                      <span class="stamp-box ${isPaid ? 'stamp-paid' : 'stamp-unpaid'}">${isPaid ? 'PAID' : 'UNPAID'}</span>
                    </div>
                    <h2 style="font-size:1.2rem; font-weight:700; color:#fff; margin-top:0.35rem;">${esc(bill.shopName)} Receipt</h2>
                    <p class="text-xs text-muted" style="margin-top:0.2rem;">Customer: ${esc(bill.customer_username)} · ${esc(String(bill.created_at).slice(0, 10))}</p>
                  </div>
                  <div class="row-gap no-print">
                    ${state.activeBillPng ? `<button type="button" class="btn btn-primary btn-sm" id="btn-dl-bill-png">Download PNG</button>` : ''}
                    <button type="button" class="btn btn-secondary btn-sm" id="btn-print-bill">Print</button>
                  </div>
                </div>

                <div class="stack-xs text-sm">
                  ${(bill.items || [])
                    .map(
                      (it) => `<div class="row-between"><span>${esc(it.product_name)} × ${it.quantity}</span><span class="mono">${money(it.unit_price * it.quantity)}</span></div>`
                    )
                    .join('')}
                </div>

                <div style="border-top:1px solid var(--border-subtle); padding-top:0.85rem;" class="stack-xs text-sm">
                  ${
                    bill.discount_amount > 0
                      ? `<div class="row-between text-muted"><span>Discount (${esc(bill.discount_code)})</span><span class="mono">-${money(bill.discount_amount)}</span></div>`
                      : ''
                  }
                  <div class="row-between" style="font-weight:700; color:#fff;">
                    <span>Total Paid / Due</span>
                    <span class="mono">${money(bill.total)}</span>
                  </div>
                  <div class="row-between text-xs text-muted" style="padding-top:0.2rem;">
                    <span>Payment Method</span>
                    <span class="pay-method-inline">${cryptoSvgHtml(bill.payment_method, 15)}<strong>${esc(formatPaymentMethodLabel(bill.payment_method))}</strong></span>
                  </div>
                  <div class="row-between text-xs text-muted"><span>Status</span><span>${esc(bill.status)}</span></div>
                  ${bill.payment_reference ? `<div class="row-between text-xs text-muted"><span>Payment Reference</span><span class="mono">${esc(bill.payment_reference)}</span></div>` : ''}
                </div>

                ${
                  bill.manualDeliveryNote
                    ? `<div class="alert alert-amber" style="margin-bottom:0;"><strong>Manual Delivery Instructions:</strong><br/>${esc(bill.manualDeliveryNote)}</div>`
                    : ''
                }

                ${
                  (bill.deliveredItems || []).length > 0
                    ? `
                  <div style="border-top:1px solid var(--border-subtle); padding-top:0.85rem;">
                    <p class="text-xs" style="font-weight:600; color:var(--emerald); margin-bottom:0.5rem;">Delivered Digital Credentials</p>
                    <div class="stack-xs">
                      ${bill.deliveredItems.map((c) => `<pre class="mono text-xs" style="background:var(--bg-page); border:1px solid var(--border-subtle); border-radius:4px; padding:0.6rem; overflow-x:auto; margin:0;">${esc(c)}</pre>`).join('')}
                    </div>
                  </div>
                `
                    : ''
                }

                ${
                  state.activeBillPng
                    ? `<div class="no-print" style="border-top:1px solid var(--border-subtle); padding-top:0.85rem;">
                        <img class="receipt-img" src="${esc(state.activeBillPng)}" alt="Invoice ${esc(bill.invoiceNumber)}" />
                      </div>`
                    : ''
                }
              </div>
            `
                : `<div style="padding:2.5rem 1rem; text-align:center;">
                    <p class="text-sm" style="font-weight:600; color:#fff;">No invoice selected</p>
                    <p class="text-xs text-muted" style="margin-top:0.35rem;">Select any order on the left to view or download its invoice.</p>
                  </div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderLoginView() {
    const isAdminTab = state.loginTab === 'admin';
    const needsSetup = state.bootstrapStatus.needsSetup;

    return `
      <div class="container-narrow">
        <div class="grid-12">
          <div class="col-5 stack-lg">
            <div>
              <p class="text-xs" style="font-weight:600; color:var(--amber);">Discord Members Only</p>
              <h1 style="font-size:1.85rem; font-weight:700; color:#fff; margin-top:0.4rem;">Member Sign In</h1>
              <p class="text-sm text-muted" style="margin-top:0.65rem; line-height:1.6;">
                Accounts are created inside our Discord server first—no open web signups.
              </p>
            </div>
            <div class="stack-md text-sm" style="border-top:1px solid var(--border-subtle); padding-top:1.25rem;">
              <div>
                <p style="font-weight:600; color:#fff;">1. Verify on Discord</p>
                <p class="text-muted" style="margin-top:0.25rem;">Open the <span class="mono" style="color:#e2e8f0;">#verify</span> channel in our server to unlock channels and set your password.</p>
              </div>
              <div>
                <p style="font-weight:600; color:#fff;">2. Sign in with your Discord username</p>
                <p class="text-muted" style="margin-top:0.25rem;">Your login name matches your exact Discord username.</p>
              </div>
              <div>
                <p style="font-weight:600; color:#fff;">3. Orders, requests &amp; receipts</p>
                <p class="text-muted" style="margin-top:0.25rem;">Manage your cart, send custom item requests, and download PNG invoices anytime.</p>
              </div>
            </div>
          </div>

          <div class="col-7 card card-pad" style="padding:2rem;">
            <div class="category-tabs" style="width:100%; margin-bottom:1.25rem;">
              <button type="button" class="cat-btn ${!isAdminTab ? 'active' : ''}" style="flex:1; padding:0.55rem;" data-login-tab="customer">Customer Login</button>
              <button type="button" class="cat-btn ${isAdminTab ? 'active' : ''}" style="flex:1; padding:0.55rem;" data-login-tab="admin">Staff Login</button>
            </div>

            <div id="login-alert"></div>

            ${
              !isAdminTab
                ? `
              <form id="customer-login-form" class="stack-md">
                <h2 style="font-size:1rem; font-weight:600; color:#fff;">Sign in with Discord username</h2>
                <div>
                  <label class="field-label">Discord Username</label>
                  <input id="cust-user" type="text" required autocomplete="username" class="input" placeholder="Your Discord username" />
                </div>
                <div>
                  <label class="field-label">Password</label>
                  <input id="cust-pass" type="password" required autocomplete="current-password" class="input" placeholder="Password set in #verify" />
                </div>
                <button type="submit" class="btn btn-primary btn-full">Sign In</button>
              </form>
            `
                : `
              <form id="admin-login-form" class="stack-md">
                <h2 style="font-size:1rem; font-weight:600; color:#fff;">
                  ${needsSetup ? 'Create Main Admin Account' : 'Staff &amp; Admin Login'}
                </h2>
                ${needsSetup ? `<p class="text-xs text-muted">Set your Main Admin username and password below. This setup runs once and locks afterward.</p>` : ''}
                ${state.bootstrapStatus.envManaged ? `<p class="text-xs text-muted">Main Admin login is managed via environment settings. Sub-admins can sign in below.</p>` : ''}
                <div>
                  <label class="field-label">Username</label>
                  <input id="adm-user" type="text" required autocomplete="username" class="input" placeholder="${needsSetup ? 'Choose admin username' : 'Admin username'}" />
                </div>
                <div>
                  <label class="field-label">${needsSetup ? 'Password (min 8 characters)' : 'Password'}</label>
                  <input id="adm-pass" type="password" required minlength="${needsSetup ? 8 : 1}" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" class="input" placeholder="••••••••••••" />
                </div>
                ${
                  needsSetup
                    ? `<div>
                        <label class="field-label">Confirm Password</label>
                        <input id="adm-pass2" type="password" required minlength="8" autocomplete="new-password" class="input" placeholder="••••••••••••" />
                      </div>`
                    : ''
                }
                <button type="submit" class="btn btn-primary btn-full">${needsSetup ? 'Create Admin Account' : 'Sign In'}</button>
              </form>
            `
            }
          </div>
        </div>
      </div>
    `;
  }

  // ---------------- Admin Views ----------------

  function renderAdminDashboard() {
    const adm = state.session;
    if (!adm || adm.role !== 'admin') return '';
    const tabs = [
      { id: 'overview', label: 'Overview & Revenue', ok: true },
      { id: 'products', label: 'Products & Mass Import', ok: hasAdminPerm('manage_products') },
      { id: 'stock', label: 'Stock Manager', ok: hasAdminPerm('manage_stock') },
      { id: 'orders', label: 'Orders & Tickets', ok: hasAdminPerm('manage_orders') },
      { id: 'enquiries', label: 'Enquiries Desk', ok: hasAdminPerm('manage_orders') },
      { id: 'discounts', label: 'Discount Vouchers', ok: hasAdminPerm('manage_products') },
      { id: 'branding', label: 'Shop Logo & Settings', ok: hasAdminPerm('manage_products') },
      { id: 'receipts', label: 'Manual Receipt Maker', ok: hasAdminPerm('manage_orders') },
      { id: 'users', label: 'Verified Members', ok: hasAdminPerm('manage_users') },
      { id: 'admins', label: 'Admins & Audit', ok: hasAdminPerm('manage_admins') },
      { id: 'backups', label: 'Database Backups', ok: adm.isSuperAdmin },
      { id: 'envconfig', label: 'Bot & Env Config', ok: adm.isSuperAdmin },
    ].filter((t) => t.ok);

    if (!tabs.some((t) => t.id === state.adminTab)) state.adminTab = 'overview';

    return `
      <div class="container stack-lg">
        <div class="row-between">
          <div>
            <h1 style="font-size:1.75rem; font-weight:700; color:#fff;">Admin Console</h1>
            <p class="text-xs text-muted" style="margin-top:0.25rem;">
              Signed in as <strong style="color:#fff;">${esc(adm.username)}</strong> (${adm.isSuperAdmin ? 'Main Admin' : 'Sub-Admin'})
            </p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-admin-refresh">Refresh Data</button>
        </div>

        ${state.adminErr ? `<div class="alert alert-error">${esc(state.adminErr)}</div>` : ''}
        ${state.adminMsg ? `<div class="alert alert-success">${esc(state.adminMsg)}</div>` : ''}

        <div class="grid-12">
          <aside class="col-3 card" style="padding:0.75rem;">
            <div class="admin-tabs">
              ${tabs
                .map(
                  (t) => `<button type="button" class="admin-tab-btn ${state.adminTab === t.id ? 'active' : ''}" data-admtab="${t.id}">${esc(t.label)}</button>`
                )
                .join('')}
            </div>
          </aside>

          <section class="col-9 stack-lg">
            ${renderAdminTabBody()}
          </section>
        </div>
      </div>
    `;
  }

  function renderAdminTabBody() {
    const t = state.adminTab;
    const ov = state.adminOverview;

    if (t === 'overview') {
      const counts = ov?.counts || {};
      const rev = ov?.revenue;
      return `
        <div class="stat-grid">
          <div class="stat-card"><p class="stat-label">Active Products</p><p class="stat-value">${counts.productCount ?? 0}</p></div>
          <div class="stat-card"><p class="stat-label">Available Stock</p><p class="stat-value">${counts.stockCount ?? 0}</p></div>
          <div class="stat-card"><p class="stat-label">Pending Orders</p><p class="stat-value">${counts.pendingOrders ?? 0}</p></div>
          <div class="stat-card"><p class="stat-label">Open Enquiries</p><p class="stat-value">${counts.pendingEnquiries ?? 0}</p></div>
          <div class="stat-card"><p class="stat-label">Verified Users</p><p class="stat-value">${counts.verifiedUsers ?? 0}</p></div>
        </div>
        ${
          rev
            ? `
          <div class="card card-pad stack-md">
            <h2 style="font-size:1.05rem; font-weight:600; color:#fff;">Revenue Analytics</h2>
            <div class="stat-grid">
              <div class="stat-card"><p class="stat-label">Total Revenue</p><p class="stat-value" style="color:var(--emerald);">${money(rev.totalRevenue)}</p></div>
              <div class="stat-card"><p class="stat-label">Completed Orders</p><p class="stat-value">${rev.completedOrders}</p></div>
              <div class="stat-card"><p class="stat-label">Average Order Value</p><p class="stat-value">${money(rev.avgOrderValue)}</p></div>
            </div>
            ${
              (rev.topProducts || []).length > 0
                ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Units Sold</th><th style="text-align:right;">Revenue</th></tr></thead><tbody>
                    ${rev.topProducts.map((tp) => `<tr><td>${esc(tp.product_name)}</td><td class="mono">${tp.units_sold}</td><td class="mono" style="text-align:right;">${money(tp.revenue)}</td></tr>`).join('')}
                  </tbody></table></div>`
                : ''
            }
          </div>
        `
            : ''
        }
      `;
    }

    if (t === 'products') {
      return `
        <div class="grid-2">
          <form id="adm-add-product-form" class="card card-pad stack-sm">
            <h2 style="font-size:1rem; font-weight:600; color:#fff;">Add Single Product</h2>
            <input id="p-name" type="text" required class="input" placeholder="Product Name" />
            <div class="grid-2">
              <input id="p-price" type="number" step="0.01" min="0.01" required class="input mono" placeholder="Price" />
              <input id="p-cat" type="text" class="input" value="Aged Accounts" placeholder="Category" />
            </div>
            <div class="grid-2">
              <select id="p-dtype" class="select">
                <option value="automatic">Automatic Delivery (Keys/Lines)</option>
                <option value="manual">Manual Delivery (Owner/Staff DM)</option>
              </select>
              <input id="p-mstock" type="number" min="0" class="input mono" value="1" placeholder="Manual stock qty" />
            </div>
            <textarea id="p-desc" rows="2" class="textarea" placeholder="Product description"></textarea>
            <div class="row-gap">
              <input id="p-img" type="text" class="input" style="flex:1;" placeholder="Image URL or upload PNG/JPG" />
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                Upload <input id="p-img-file" type="file" accept="image/png,image/jpeg,image/webp" hidden />
              </label>
            </div>
            <button type="submit" class="btn btn-primary btn-full">Create Product</button>
          </form>

          <form id="adm-mass-import-form" class="card card-pad stack-sm">
            <h2 style="font-size:1rem; font-weight:600; color:#fff;">Mass Product Importer</h2>
            <p class="text-xs text-muted">Supports pipe lines (<code>Name | Price | Desc | Category | stock1;stock2</code>) or <code>Product:/Price:/Description:/Stock:</code> blocks.</p>
            <textarea id="mass-txt" rows="7" class="textarea mono" placeholder="Paste product blocks or pipe-delimited lines..."></textarea>
            <button type="submit" class="btn btn-primary btn-full">Run Mass Import</button>
          </form>
        </div>

        <div class="card card-pad">
          <h2 style="font-size:1rem; font-weight:600; color:#fff; margin-bottom:0.85rem;">All Products (${state.adminProducts.length})</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>ID</th><th>Name</th><th>Delivery</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                ${state.adminProducts
                  .map(
                    (p) => `
                  <tr>
                    <td class="mono text-muted">#${p.id}</td>
                    <td><strong>${esc(p.name)}</strong><br/><span class="text-xs text-muted">${esc(p.category)}</span></td>
                    <td><button type="button" class="btn btn-secondary btn-sm" data-toggle-dtype="${p.id}" data-curr="${esc(p.delivery_type)}">${esc(p.delivery_type)}</button></td>
                    <td class="mono">${money(p.price)}</td>
                    <td class="mono">${p.stock_count}</td>
                    <td>${p.active === 1 ? '<span style="color:var(--emerald);">Active</span>' : '<span style="color:var(--text-muted);">Hidden</span>'}</td>
                    <td>
                      <div class="row-gap">
                        <button type="button" class="btn btn-secondary btn-sm" data-toggle-active="${p.id}" data-active="${p.active}">${p.active === 1 ? 'Hide' : 'Show'}</button>
                        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">Img <input type="file" accept="image/png,image/jpeg,image/webp" data-row-img="${p.id}" hidden /></label>
                      </div>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (t === 'stock') {
      const selected = state.adminProducts.find((p) => p.id === state.selectedStockPid);
      const isManual = selected?.delivery_type === 'manual';
      return `
        <div class="card card-pad stack-md">
          <div class="row-between">
            <h2 style="font-size:1rem; font-weight:600; color:#fff;">Select Product to Manage Stock</h2>
            <select id="stock-prod-select" class="select" style="max-width:340px;">
              ${state.adminProducts
                .map(
                  (p) => `<option value="${p.id}" ${p.id === state.selectedStockPid ? 'selected' : ''}>#${p.id} · ${esc(p.name)} (${p.delivery_type}, stock: ${p.stock_count})</option>`
                )
                .join('')}
            </select>
          </div>
          ${
            selected
              ? isManual
                ? `
              <div class="stack-sm">
                <p class="text-xs text-muted">Manual delivery product: manage numeric stock count directly.</p>
                <div class="row-gap">
                  <input id="manual-stock-qty" type="number" min="0" class="input mono" style="max-width:180px;" value="${selected.stock_count}" />
                  <button type="button" class="btn btn-primary btn-sm" id="btn-set-mstock">Set Stock</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-add-mstock">Add Qty</button>
                  <button type="button" class="btn btn-danger btn-sm" id="btn-clear-stock">Clear to 0</button>
                </div>
              </div>
            `
                : `
              <div class="grid-12">
                <form id="add-stock-form" class="col-5 stack-sm">
                  <label class="field-label">Paste Stock Lines (one credential/key per line)</label>
                  <textarea id="bulk-stock-lines" rows="6" class="textarea mono" placeholder="user1:pass1&#10;user2:pass2"></textarea>
                  <div class="row-gap">
                    <button type="submit" class="btn btn-primary btn-sm">Add Lines</button>
                    <button type="button" class="btn btn-danger btn-sm" id="btn-clear-stock">Clear Unsold Stock</button>
                  </div>
                </form>
                <div class="col-7">
                  <p class="field-label">Available Unsold Units (${state.stockUnits.length})</p>
                  <div style="max-height:260px; overflow-y:auto; border:1px solid var(--border-subtle); border-radius:8px;" class="list-divide">
                    ${
                      state.stockUnits.length === 0
                        ? `<p class="card-pad text-xs text-muted">No stock lines available for this product.</p>`
                        : state.stockUnits
                            .map(
                              (s) => `<div class="row-between" style="padding:0.5rem 0.75rem;"><span class="mono text-xs">${esc(s.item)}</span><button type="button" class="btn btn-danger btn-sm" data-del-stock="${s.id}">Del</button></div>`
                            )
                            .join('')
                    }
                  </div>
                </div>
              </div>
            `
              : `<p class="text-xs text-muted">No products found.</p>`
          }
        </div>
      `;
    }

    if (t === 'orders') {
      return `
        <div class="card card-pad stack-md">
          <h2 style="font-size:1rem; font-weight:600; color:#fff;">Orders &amp; Tickets (${state.adminOrders.length})</h2>
          <div class="list-divide">
            ${
              state.adminOrders.length === 0
                ? `<p class="text-xs text-muted">No orders yet.</p>`
                : state.adminOrders
                    .map(
                      (o) => `
                  <div style="padding:0.9rem 0;" class="stack-xs">
                    <div class="row-between">
                      <div>
                        <strong class="mono text-sm" style="color:#fff;">#${o.id} · ${esc(o.customer_username || 'Member')}</strong>
                        <span class="text-xs text-muted"> · ${esc(o.order_type)} · ${esc(o.status)} · </span>
                        <span class="pay-method-inline">${cryptoSvgHtml(o.payment_method, 14)}<span>${esc(formatPaymentMethodLabel(o.payment_method))}</span></span>
                        ${o.payment_reference ? `<br/><span class="mono text-xs" style="color:var(--amber);">Ref: ${esc(o.payment_reference)}</span>` : ''}
                      </div>
                      <div class="row-gap">
                        <span class="mono" style="font-weight:700; color:#fff;">${money(o.total)}</span>
                        ${
                          ['awaiting_payment', 'payment_submitted', 'ticket_open'].includes(o.status)
                            ? `<button type="button" class="btn btn-emerald btn-sm" data-approve-order="${o.id}">Approve</button>
                               <button type="button" class="btn btn-danger btn-sm" data-reject-order="${o.id}">Reject</button>`
                            : ''
                        }
                      </div>
                    </div>
                    <div class="text-xs text-muted">
                      ${(o.items || []).map((it) => `${esc(it.product_name)} × ${it.quantity}`).join(', ')}
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>
      `;
    }

    if (t === 'enquiries') {
      return `
        <div class="card card-pad stack-md">
          <h2 style="font-size:1rem; font-weight:600; color:#fff;">Customer Item Requests (${state.adminEnquiries.length})</h2>
          <div class="list-divide">
            ${
              state.adminEnquiries.length === 0
                ? `<p class="text-xs text-muted">No enquiries submitted yet.</p>`
                : state.adminEnquiries
                    .map(
                      (e) => `
                  <div style="padding:0.9rem 0;" class="stack-sm">
                    <div class="row-between">
                      <span class="text-sm" style="font-weight:600; color:#fff;">#${e.id} · ${esc(e.customer_username)} looking for "${esc(e.query_product)}"</span>
                      <span class="mono text-xs text-muted">Budget ${money(e.target_price)} · ${esc(e.status)}</span>
                    </div>
                    ${e.notes ? `<p class="text-xs text-muted">Notes: ${esc(e.notes)}</p>` : ''}
                    <form class="row-gap enq-offer-form" data-eid="${e.id}">
                      <input type="text" class="input" style="flex:1;" value="${esc(e.staff_offer || '')}" placeholder="Write offer message for customer..." required />
                      <button type="submit" class="btn btn-primary btn-sm">Send Offer</button>
                    </form>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>
      `;
    }

    if (t === 'discounts') {
      const editing = state.editingVoucherCode
        ? state.adminDiscounts.find((d) => d.code === state.editingVoucherCode)
        : null;
      return `
        <div class="grid-12">
          <form id="voucher-form" class="col-5 card card-pad stack-sm">
            <h2 style="font-size:1rem; font-weight:600; color:#fff;">${editing ? `Edit Voucher ${esc(editing.code)}` : 'Create Discount Voucher'}</h2>
            <div>
              <label class="field-label">Voucher Code</label>
              <input id="v-code" type="text" required class="input mono" style="text-transform:uppercase;" value="${editing ? esc(editing.code) : ''}" placeholder="Enter voucher code" />
            </div>
            <div class="grid-2">
              <div>
                <label class="field-label">Discount % (1–90)</label>
                <input id="v-percent" type="number" min="1" max="90" required class="input mono" value="${editing ? editing.percent : 10}" />
              </div>
              <div>
                <label class="field-label">Max Uses (0 = unlimited)</label>
                <input id="v-maxuses" type="number" min="0" required class="input mono" value="${editing ? editing.max_uses : 0}" />
              </div>
            </div>
            ${
              editing
                ? `<label class="row-gap text-xs"><input id="v-active" type="checkbox" ${editing.active === 1 ? 'checked' : ''} /> Voucher Active</label>
                   <label class="row-gap text-xs"><input id="v-reset-uses" type="checkbox" /> Reset used count to 0</label>`
                : ''
            }
            <div class="row-gap">
              <button type="submit" class="btn btn-primary btn-sm" style="flex:1;">${editing ? 'Save Changes' : 'Create Voucher'}</button>
              ${editing ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-voucher">Cancel</button>` : ''}
            </div>
          </form>

          <div class="col-7 card card-pad">
            <h2 style="font-size:1rem; font-weight:600; color:#fff; margin-bottom:0.85rem;">All Discount Vouchers (${state.adminDiscounts.length})</h2>
            <div class="list-divide">
              ${
                state.adminDiscounts.length === 0
                  ? `<p class="text-xs text-muted">No vouchers created yet.</p>`
                  : state.adminDiscounts
                      .map(
                        (d) => `
                    <div class="row-between" style="padding:0.75rem 0;">
                      <div>
                        <span class="mono" style="font-weight:700; color:#fff;">${esc(d.code)}</span>
                        <span class="mono text-xs" style="color:var(--emerald); margin-left:0.5rem;">${d.percent}% OFF</span>
                        <p class="text-xs text-muted" style="margin-top:0.2rem;">Uses: ${d.uses}${d.max_uses > 0 ? ` / ${d.max_uses}` : ' (unlimited)'} · ${d.active === 1 ? 'Active' : 'Paused'}</p>
                      </div>
                      <div class="row-gap">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-voucher="${esc(d.code)}">Edit</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-toggle-voucher="${esc(d.code)}" data-curr="${d.active}">${d.active === 1 ? 'Pause' : 'Enable'}</button>
                        <button type="button" class="btn btn-danger btn-sm" data-del-voucher="${esc(d.code)}">Delete</button>
                      </div>
                    </div>
                  `
                      )
                      .join('')
              }
            </div>
          </div>
        </div>
      `;
    }

    if (t === 'branding') {
      const ca = state.shopInfo.cryptoAddresses || {};
      return `
        <form id="branding-form" class="card card-pad stack-md">
          <h2 style="font-size:1rem; font-weight:600; color:#fff;">Shop Logo &amp; Public Settings</h2>
          <div class="grid-2">
            <div><label class="field-label">Shop Name</label><input id="b-name" type="text" required class="input" value="${esc(state.shopInfo.shopName)}" /></div>
            <div><label class="field-label">Currency Symbol</label><input id="b-currency" type="text" required maxlength="6" class="input mono" value="${esc(state.shopInfo.currency)}" /></div>
          </div>
          <div>
            <label class="field-label">Shop Logo URL or Upload Image</label>
            <div class="row-gap">
              <input id="b-logo" type="text" class="input" style="flex:1;" value="${esc(state.shopInfo.logoUrl || '')}" />
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">Upload Logo <input id="b-logo-file" type="file" accept="image/png,image/jpeg,image/webp" hidden /></label>
            </div>
          </div>
          <div><label class="field-label">Owner Discord ID (shown on Manual Delivery receipts)</label><input id="b-owner" type="text" class="input mono" value="${esc(state.shopInfo.ownerDiscordId || '')}" /></div>
          <div><label class="field-label">Payment Instructions</label><textarea id="b-payinst" rows="2" class="textarea">${esc(state.shopInfo.paymentInstructions)}</textarea></div>
          <div class="grid-2" style="border-top:1px solid var(--border-soft); padding-top:1rem;">
            <div><label class="field-label">Litecoin (LTC) Address</label><input id="b-ltc" type="text" class="input mono" value="${esc(ca.LTC || '')}" placeholder="LTC wallet address (synced with .env)" /></div>
            <div><label class="field-label">Bitcoin (BTC) Address</label><input id="b-btc" type="text" class="input mono" value="${esc(ca.BTC || '')}" placeholder="BTC wallet address (synced with .env)" /></div>
            <div><label class="field-label">Ethereum (ETH) Address</label><input id="b-eth" type="text" class="input mono" value="${esc(ca.ETH || '')}" placeholder="ETH wallet address (synced with .env)" /></div>
            <div><label class="field-label">Solana (SOL) Address</label><input id="b-sol" type="text" class="input mono" value="${esc(ca.SOL || '')}" placeholder="SOL wallet address (synced with .env)" /></div>
          </div>
          <button type="submit" class="btn btn-primary">Save Shop Settings</button>
        </form>
      `;
    }

    if (t === 'receipts') {
      return `
        <div class="grid-12">
          <form id="manual-receipt-form" class="col-6 card card-pad stack-sm">
            <h2 style="font-size:1rem; font-weight:600; color:#fff;">Manual Receipt PNG Generator</h2>
            <div class="grid-2">
              <div><label class="field-label">Customer Username</label><input id="r-cust" type="text" class="input" value="discord_buyer" /></div>
              <div><label class="field-label">Stamp</label><select id="r-mark" class="select"><option value="PAID">PAID</option><option value="UNPAID">UNPAID</option></select></div>
            </div>
            <div class="grid-2">
              <div><label class="field-label">Order Mode</label><input id="r-type" type="text" class="input" value="manual_ticket" /></div>
              <div><label class="field-label">Payment Method</label><select id="r-method" class="select mono" style="color:var(--amber);"><option value="LTC">Litecoin (LTC)</option><option value="BTC">Bitcoin (BTC)</option><option value="ETH">Ethereum (ETH)</option><option value="SOL">Solana (SOL)</option><option value="STRIPE">Stripe Card (STRIPE)</option><option value="MANUAL_TICKET">Manual Ticket</option></select></div>
            </div>
            <div><label class="field-label">Payment Ref</label><input id="r-ref" type="text" class="input mono" value="TXN-894120" /></div>
            <div>
              <label class="field-label">Items (Name | Qty | UnitPrice per line)</label>
              <textarea id="r-items" rows="3" class="textarea mono">Discord OWO Subscription - 1 Month | 2 | 0.24</textarea>
            </div>
            <div class="grid-2">
              <div><label class="field-label">Discount Code</label><input id="r-dcode" type="text" class="input mono" /></div>
              <div><label class="field-label">Discount Amount</label><input id="r-damt" type="number" step="0.01" min="0" class="input mono" value="0" /></div>
            </div>
            <div><label class="field-label">Notes</label><input id="r-notes" type="text" class="input" value="DM Owner with invoice PNG for manual delivery." /></div>
            <button type="submit" class="btn btn-primary btn-full">Generate Receipt PNG</button>
          </form>

          <div class="col-6 card card-pad stack-md">
            <div class="row-between">
              <h2 style="font-size:1rem; font-weight:600; color:#fff;">Generated Receipt</h2>
              ${state.rcpPreviewUrl ? `<button type="button" class="btn btn-emerald btn-sm" id="btn-dl-manual-rcp">Download PNG</button>` : ''}
            </div>
            <div id="rcp-preview-box">
              ${
                state.rcpPreviewUrl
                  ? `<img class="receipt-img" src="${esc(state.rcpPreviewUrl)}" alt="Generated Receipt" />`
                  : `<p class="text-xs text-muted">Fill out the details on the left and click Generate Receipt PNG.</p>`
              }
            </div>
          </div>
        </div>
      `;
    }

    if (t === 'users') {
      return `
        <div class="grid-12">
          <form id="provision-user-form" class="col-5 card card-pad stack-sm">
            <h2 style="font-size:1rem; font-weight:600; color:#fff;">Provision Verified Discord User</h2>
            <input id="u-name" type="text" required class="input" placeholder="Discord Username" />
            <input id="u-pass" type="password" required minlength="6" class="input" placeholder="Initial Password (min 6 chars)" />
            <input id="u-did" type="text" class="input mono" placeholder="Discord User ID (optional snowflake)" />
            <button type="submit" class="btn btn-primary btn-full">Create Verified Account</button>
          </form>
          <div class="col-7 card card-pad">
            <h2 style="font-size:1rem; font-weight:600; color:#fff; margin-bottom:0.75rem;">Verified Customer Accounts (${state.adminUsers.length})</h2>
            <div class="list-divide">
              ${
                state.adminUsers.length === 0
                  ? `<p class="text-xs text-muted">No verified members yet.</p>`
                  : state.adminUsers
                      .map(
                        (u) => `
                    <div class="row-between" style="padding:0.65rem 0;">
                      <div><strong class="text-sm">${esc(u.username)}</strong><br/><span class="mono text-xs text-muted">ID: ${esc(u.discord_user_id || 'Web Provisioned')} · ${u.verified === 1 ? 'Verified' : 'Suspended'}</span></div>
                      <button type="button" class="btn btn-secondary btn-sm" data-toggle-user="${u.id}" data-curr="${u.verified}">${u.verified === 1 ? 'Suspend' : 'Restore'}</button>
                    </div>
                  `
                      )
                      .join('')
              }
            </div>
          </div>
        </div>
      `;
    }

    if (t === 'admins') {
      const isSuper = state.session?.isSuperAdmin;
      return `
        <div class="stack-lg">
          <div class="grid-12">
            <form id="create-admin-form" class="col-5 card card-pad stack-sm">
              <h2 style="font-size:1rem; font-weight:600; color:#fff;">Add Sub-Admin</h2>
              <input id="sa-user" type="text" required class="input" placeholder="Admin Username" />
              <input id="sa-pass" type="password" required minlength="8" class="input" placeholder="Password (min 8 chars)" />
              <div class="stack-xs">
                <p class="text-xs" style="font-weight:600;">Permissions</p>
                ${Object.entries(PERMISSION_LABELS)
                  .filter(([perm]) => isSuper || perm !== 'manage_admins')
                  .map(
                    ([perm, label]) => `
                  <label class="row-gap text-xs"><input type="checkbox" class="sa-perm" value="${perm}" ${state.newAdminPerms.includes(perm) ? 'checked' : ''} /> ${esc(label)}</label>
                `
                  )
                  .join('')}
              </div>
              <button type="submit" class="btn btn-primary btn-full">Create Sub-Admin</button>
            </form>

            <div class="col-7 card card-pad">
              <h2 style="font-size:1rem; font-weight:600; color:#fff; margin-bottom:0.75rem;">Admin Accounts &amp; Roles</h2>
              <div class="list-divide">
                ${state.adminAccounts
                  .map(
                    (a) => `
                  <div class="row-between" style="padding:0.75rem 0;">
                    <div>
                      <strong class="text-sm">${esc(a.username)}</strong> <span class="text-xs text-muted">· ${a.isSuperAdmin ? 'Main Admin' : 'Sub-Admin'} · ${a.active === 1 ? 'Active' : 'Disabled'}</span>
                      <p class="text-xs text-muted">Permissions: ${a.isSuperAdmin ? 'All' : esc((a.permissions || []).join(', ') || 'None')}</p>
                    </div>
                    ${
                      !a.isSuperAdmin
                        ? `<div class="row-gap">
                            <button type="button" class="btn btn-secondary btn-sm" data-toggle-adm="${a.id}" data-curr="${a.active}">${a.active === 1 ? 'Disable' : 'Enable'}</button>
                            <button type="button" class="btn btn-danger btn-sm" data-del-adm="${a.id}">Remove</button>
                          </div>`
                        : ''
                    }
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div class="card card-pad">
            <h2 style="font-size:1rem; font-weight:600; color:#fff; margin-bottom:0.75rem;">Security Audit Trail</h2>
            <div class="table-wrap" style="max-height:280px;">
              <table class="data-table">
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead>
                <tbody>
                  ${state.adminAuditLogs
                    .map(
                      (l) => `<tr><td class="mono text-muted">${esc(String(l.created_at).slice(0, 19).replace('T', ' '))}</td><td>${esc(l.actor)}</td><td class="mono" style="color:var(--amber);">${esc(l.action)}</td><td class="text-muted">${esc(l.details)}</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    if (t === 'backups') {
      return `
        <div class="stack-lg">
          <div class="card card-pad row-between">
            <div style="max-width:560px;">
              <h2 style="font-size:1rem; font-weight:600; color:#fff;">Database &amp; Storefront Backups</h2>
              <p class="text-xs text-muted" style="margin-top:0.25rem;">
                Create an atomic SQLite + JSON snapshot, or restore a JSON backup file. When transferring to a host, copy <span class="mono" style="color:var(--amber);">blank_store.sqlite3</span>, <span class="mono" style="color:var(--amber);">uploads/</span>, and <span class="mono" style="color:var(--amber);">.env</span> to keep all products and stock.
              </p>
            </div>
            <div class="row-gap">
              <label class="btn btn-amber btn-sm" style="cursor:pointer;">
                ${state.restoringBackup ? 'Restoring JSON...' : 'Restore JSON Backup'}
                <input id="restore-backup-file" type="file" accept=".json,application/json" hidden />
              </label>
              <button type="button" class="btn btn-primary btn-sm" id="btn-create-backup">Create Backup Now</button>
            </div>
          </div>
          <div class="card card-pad">
            <h3 style="font-size:0.9rem; font-weight:600; color:#fff; margin-bottom:0.75rem;">Available Backup Archives</h3>
            ${
              state.adminBackups.length === 0
                ? `<p class="text-xs text-muted">No backup snapshots created yet.</p>`
                : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Filename</th><th>Format</th><th>Size</th><th>Created</th><th>Actions</th></tr></thead><tbody>
                    ${state.adminBackups
                      .map(
                        (b) => `<tr>
                          <td class="mono">${esc(b.filename)}</td>
                          <td class="mono" style="color:var(--amber); text-transform:uppercase;">${esc(b.format)}</td>
                          <td class="mono">${(b.sizeBytes / 1024).toFixed(1)} KB</td>
                          <td class="mono text-muted">${esc(String(b.createdAt).slice(0, 19).replace('T', ' '))}</td>
                          <td><div class="row-gap"><button type="button" class="btn btn-emerald btn-sm" data-dl-backup="${esc(b.filename)}">Download</button><button type="button" class="btn btn-danger btn-sm" data-del-backup="${esc(b.filename)}">Del</button></div></td>
                        </tr>`
                      )
                      .join('')}
                  </tbody></table></div>`
            }
          </div>
        </div>
      `;
    }

    if (t === 'envconfig') {
      const c = state.adminEnvConfig;
      if (!c) return `<div class="card card-pad text-xs text-muted">Loading configuration...</div>`;
      return `
        <div class="stack-lg">
          <form id="env-config-form" class="card card-pad stack-md">
            <div class="row-between">
              <div>
                <h2 style="font-size:1rem; font-weight:600; color:#fff;">Discord Bot &amp; .env Runtime Configuration</h2>
                <p class="text-xs text-muted" style="margin-top:0.2rem;">Synced with <code>.env</code> and SQLite.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-restart-bot">Restart Bot Worker</button>
            </div>
            <div>
              <div class="row-between"><label class="field-label">Discord Bot Token (Write-Only)</label><span class="mono text-xs" style="color:${c.botTokenConfigured ? 'var(--emerald)' : 'var(--amber)'};">${esc(c.botTokenHint)}</span></div>
              <input id="ec-token" type="password" class="input mono" placeholder="Paste new Discord bot token to set/rotate (leave blank to keep current)" />
            </div>
            <div class="grid-2">
              <div><label class="field-label">Guild ID</label><input id="ec-guild" type="text" class="input mono" value="${esc(c.guildId)}" /></div>
              <div><label class="field-label">Owner Discord ID</label><input id="ec-owner" type="text" class="input mono" value="${esc(c.ownerDiscordId)}" /></div>
              <div><label class="field-label">Staff Role ID</label><input id="ec-staff" type="text" class="input mono" value="${esc(c.staffRoleId)}" /></div>
              <div><label class="field-label">Verified Role ID</label><input id="ec-verified" type="text" class="input mono" value="${esc(c.verifiedRoleId)}" /></div>
              <div><label class="field-label">Unverified Role ID</label><input id="ec-unverified" type="text" class="input mono" value="${esc(c.unverifiedRoleId)}" /></div>
              <div><label class="field-label">Verify Channel ID</label><input id="ec-vchan" type="text" class="input mono" value="${esc(c.verifyChannelId)}" /></div>
              <div><label class="field-label">Order Category ID</label><input id="ec-ocat" type="text" class="input mono" value="${esc(c.orderCategoryId)}" /></div>
              <div><label class="field-label">Log Channel ID</label><input id="ec-lchan" type="text" class="input mono" value="${esc(c.logChannelId)}" /></div>
              <div><label class="field-label">Shop Name</label><input id="ec-sname" type="text" class="input" value="${esc(c.shopName)}" /></div>
              <div><label class="field-label">Currency</label><input id="ec-curr" type="text" maxlength="6" class="input mono" value="${esc(c.currency)}" /></div>
            </div>
            <div class="grid-2" style="border-top:1px solid var(--border-soft); padding-top:1rem;">
              <div><label class="field-label">LTC_ADDRESS (Litecoin)</label><input id="ec-ltc" type="text" class="input mono" value="${esc(c.ltcAddress || '')}" placeholder="Litecoin deposit address" /></div>
              <div><label class="field-label">BTC_ADDRESS (Bitcoin)</label><input id="ec-btc" type="text" class="input mono" value="${esc(c.btcAddress || '')}" placeholder="Bitcoin deposit address" /></div>
              <div><label class="field-label">ETH_ADDRESS (Ethereum)</label><input id="ec-eth" type="text" class="input mono" value="${esc(c.ethAddress || '')}" placeholder="Ethereum deposit address" /></div>
              <div><label class="field-label">SOL_ADDRESS (Solana)</label><input id="ec-sol" type="text" class="input mono" value="${esc(c.solAddress || '')}" placeholder="Solana deposit address" /></div>
            </div>
            <div class="stripe-box stack-sm">
              <div class="row-between">
                <div>
                  <h3 style="font-size:0.9rem; font-weight:600; color:#fff;">Stripe Card Payments Setup</h3>
                  <p class="text-xs text-muted" style="margin-top:0.2rem;">Add your Stripe keys whenever ready. Webhook URL: <span class="mono" style="color:#a5b4fc;">/api/webhooks/stripe</span></p>
                </div>
                <span class="mono text-xs" style="color:${c.stripeSecretConfigured ? 'var(--emerald)' : 'var(--amber)'}; font-weight:600;">
                  ${c.stripeSecretConfigured ? 'STRIPE ACTIVE' : 'WAITING FOR SECRET KEY'}
                </span>
              </div>
              <div class="grid-2">
                <div>
                  <div class="row-between"><label class="field-label">STRIPE_SECRET_KEY (Write-Only)</label><span class="mono text-xs text-muted">${esc(c.stripeSecretHint || 'Not set')}</span></div>
                  <input id="ec-stripe-secret" type="password" class="input mono" placeholder="sk_live_... or sk_test_... (leave blank to keep)" />
                  ${c.stripeSecretConfigured ? `<label class="row-gap text-xs text-muted" style="margin-top:0.35rem;"><input id="ec-clear-stripe-secret" type="checkbox" /> Clear saved Stripe Secret Key</label>` : ''}
                </div>
                <div>
                  <div class="row-between"><label class="field-label">STRIPE_WEBHOOK_SECRET (Write-Only)</label><span class="mono text-xs text-muted">${esc(c.stripeWebhookHint || 'Not set')}</span></div>
                  <input id="ec-stripe-webhook" type="password" class="input mono" placeholder="whsec_... (optional for webhooks)" />
                  ${c.stripeWebhookConfigured ? `<label class="row-gap text-xs text-muted" style="margin-top:0.35rem;"><input id="ec-clear-stripe-webhook" type="checkbox" /> Clear saved Webhook Secret</label>` : ''}
                </div>
                <div>
                  <label class="field-label">STRIPE_PUBLISHABLE_KEY (Optional pk_...)</label>
                  <input id="ec-stripe-pk" type="text" class="input mono" value="${esc(c.stripePublishableKey || '')}" placeholder="pk_live_... or pk_test_..." />
                </div>
                <div>
                  <label class="field-label">STRIPE_CURRENCY (3-letter ISO)</label>
                  <input id="ec-stripe-curr" type="text" maxlength="3" class="input mono" value="${esc(c.stripeCurrency || 'usd')}" placeholder="usd" />
                </div>
              </div>
            </div>
            <div><label class="field-label">Payment Instructions</label><textarea id="ec-pay" rows="2" class="textarea">${esc(c.paymentInstructions)}</textarea></div>
            <div class="row-gap">
              <button type="submit" class="btn btn-primary btn-sm">Save Env &amp; Bot Config</button>
              <button type="button" class="btn btn-amber btn-sm" id="btn-lock-unverified">Hide All Channels for Unverified Role</button>
            </div>
          </form>

          <div class="grid-2">
            <form id="change-pw-form" class="card card-pad stack-sm">
              <h3 style="font-size:0.95rem; font-weight:600; color:#fff;">Change Admin Password</h3>
              ${
                c.adminEnvManaged
                  ? `<p class="text-xs text-muted">Managed via ADMIN_USERNAME / ADMIN_PASSWORD in .env.</p>`
                  : `<input id="cp-curr" type="password" required class="input" placeholder="Current Password" />
                     <input id="cp-new" type="password" required minlength="8" class="input" placeholder="New Password (min 8 chars)" />
                     <input id="cp-new2" type="password" required minlength="8" class="input" placeholder="Confirm New Password" />
                     <button type="submit" class="btn btn-primary btn-full">Update Password</button>`
              }
            </form>
            <div class="card card-pad stack-sm">
              <h3 style="font-size:0.95rem; font-weight:600; color:#fff;">Session Signing Key</h3>
              <p class="text-xs text-muted">Rotating SESSION_SECRET invalidates all other customer and admin sessions.</p>
              <p class="mono text-xs text-muted">Start both web + bot: <span style="color:var(--amber);">python3 main.py</span></p>
              <button type="button" class="btn btn-amber btn-sm" id="btn-rotate-secret">Rotate SESSION_SECRET Now</button>
            </div>
          </div>
        </div>
      `;
    }

    return '';
  }

  function renderCartDrawer() {
    const mount = document.getElementById('cart-mount');
    if (!mount) return;
    if (!state.cartOpen) {
      mount.innerHTML = '';
      return;
    }

    const isCust = state.session?.role === 'customer';
    const discAmt = state.cartAppliedDiscount
      ? Number(((state.cartSubtotal * state.cartAppliedDiscount.percent) / 100).toFixed(2))
      : 0;
    const total = Math.max(0, Number((state.cartSubtotal - discAmt).toFixed(2)));
    const hasManual = state.cartItems.some((i) => i.delivery_type === 'manual');
    const cryptoAddresses = state.shopInfo.cryptoAddresses || {};
    const selectedMethod = state.cartSelectedCoin;
    const selectedCrypto = isCryptoCode(selectedMethod) ? selectedMethod : null;
    const selectedAddr = selectedCrypto ? String(cryptoAddresses[selectedCrypto] || '').trim() : '';
    const isStripeSelected = selectedMethod === 'STRIPE';
    const stripeEnabled = Boolean(state.shopInfo.stripeEnabled);
    const stripeCurrLabel = String(state.shopInfo.stripeCurrency || 'usd').toUpperCase();
    const checkoutBlocked =
      state.cartCheckingOut ||
      (state.cartMode === 'auto_buy' && (!selectedMethod || (isStripeSelected && !stripeEnabled)));

    mount.innerHTML = `
      <div class="drawer-backdrop" id="cart-backdrop">
        <div class="drawer-panel">
          <div class="drawer-header">
            <h2 style="font-size:1.1rem; font-weight:700; color:#fff;">Shopping Cart</h2>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-close-cart">Close</button>
          </div>
          <div class="drawer-body stack-md">
            ${
              !isCust
                ? `<div class="card card-pad" style="text-align:center;">
                    <p class="text-sm" style="font-weight:600; color:#fff;">Sign in required</p>
                    <p class="text-xs text-muted" style="margin-top:0.4rem;">Sign in with your Discord account to manage your cart and place orders.</p>
                    <button type="button" class="btn btn-primary btn-sm" style="margin-top:1rem;" id="btn-cart-signin">Sign In</button>
                  </div>`
                : state.cartItems.length === 0
                  ? `<div style="padding:3rem 1rem; text-align:center;">
                      <p class="text-sm" style="font-weight:600; color:#fff;">Your cart is empty</p>
                      <p class="text-xs text-muted" style="margin-top:0.35rem;">Add items from the catalog to pay with crypto or card.</p>
                    </div>`
                  : `
                  <div class="list-divide">
                    ${state.cartItems
                      .map(
                        (it) => `
                      <div class="row-between" style="padding:0.8rem 0;">
                        <div>
                          <p class="text-sm" style="font-weight:600; color:#fff;">${esc(it.name)}</p>
                          <p class="mono text-xs text-muted">${money(it.price)} each · Stock ${it.stock_count}${it.delivery_type === 'manual' ? ' · Manual' : ''}</p>
                        </div>
                        <div class="row-gap">
                          <button type="button" class="qty-btn" data-cart-dec="${it.product_id}" data-qty="${it.quantity}">-</button>
                          <span class="mono text-xs" style="min-width:20px; text-align:center;">${it.quantity}</span>
                          <button type="button" class="qty-btn" ${it.quantity >= it.stock_count ? 'disabled' : ''} data-cart-inc="${it.product_id}" data-qty="${it.quantity}">+</button>
                          <button type="button" class="btn btn-danger btn-sm" data-cart-rm="${it.product_id}">×</button>
                        </div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                  <div style="text-align:right;"><button type="button" class="footer-link" id="btn-clear-cart">Clear Cart</button></div>

                  <div class="stack-xs" style="border-top:1px solid var(--border-subtle); padding-top:1rem;">
                    <p class="field-label">Order Method</p>
                    <div class="action-2col">
                      <button type="button" class="btn ${state.cartMode === 'auto_buy' ? 'btn-amber' : 'btn-secondary'} btn-sm" data-cart-mode="auto_buy">Auto-Buy</button>
                      <button type="button" class="btn ${state.cartMode === 'manual_ticket' ? 'btn-amber' : 'btn-secondary'} btn-sm" data-cart-mode="manual_ticket">Manual Ticket</button>
                    </div>
                    <p class="text-xs text-muted">${state.cartMode === 'auto_buy' ? 'Select Crypto or Stripe Card below to pay for your order.' : 'Opens a private ticket channel in Discord with our staff.'}</p>
                    ${
                      hasManual || state.cartMode === 'manual_ticket'
                        ? `<div class="alert alert-amber" style="margin-bottom:0;">Manual delivery: download your invoice PNG from Orders after checkout and message <span class="mono">${esc(state.shopInfo.ownerDiscordId || 'the store owner')}</span> on Discord.</div>`
                        : ''
                    }
                  </div>

                  <div class="stack-xs" style="border-top:1px solid var(--border-subtle); padding-top:1rem;">
                    <div class="row-between">
                      <p class="field-label" style="margin:0;">${state.cartMode === 'auto_buy' ? 'Select Payment Method (Required)' : 'Preferred Crypto Currency (Optional)'}</p>
                      ${selectedMethod ? `<span class="mono text-xs" style="color:var(--amber); font-weight:600;">${esc(selectedMethod)} Selected</span>` : ''}
                    </div>
                    <div class="crypto-grid">
                      ${CRYPTO_OPTIONS.map((coin) => {
                        const isSel = selectedMethod === coin.code;
                        const hasAddr = Boolean(String(cryptoAddresses[coin.code] || '').trim());
                        return `
                          <button type="button" class="crypto-card ${isSel ? 'selected' : ''}" data-cart-coin="${coin.code}">
                            ${cryptoSvgHtml(coin.code, 22)}
                            <div style="min-width:0;">
                              <p class="font-display text-xs" style="font-weight:700; color:#fff;">${coin.code}</p>
                              <p class="text-xs text-muted" style="font-size:0.68rem;">${coin.name}${hasAddr ? '' : ' · Ask staff'}</p>
                            </div>
                          </button>
                        `;
                      }).join('')}
                    </div>
                    <button type="button" class="crypto-card ${isStripeSelected ? 'stripe-selected' : ''}" style="width:100%;" data-cart-coin="STRIPE">
                      ${cryptoSvgHtml('STRIPE', 22)}
                      <div style="min-width:0;">
                        <p class="font-display text-xs" style="font-weight:700; color:#fff;">Stripe Card (Credit / Debit)</p>
                        <p class="text-xs text-muted" style="font-size:0.68rem;">${stripeEnabled ? `Instant Stripe Checkout · ${esc(stripeCurrLabel)}` : 'Add STRIPE_SECRET_KEY in .env or Admin Config'}</p>
                      </div>
                    </button>
                    ${
                      isStripeSelected
                        ? `<div class="${stripeEnabled ? 'stripe-box' : 'alert alert-error'}" style="margin-bottom:0;">
                            <p class="text-xs" style="color:${stripeEnabled ? '#e0e7ff' : '#fecaca'};">
                              ${
                                stripeEnabled
                                  ? `Placing your order creates a Stripe Checkout session (${esc(stripeCurrLabel)}) and opens card payment in Orders & Bills.`
                                  : 'Stripe secret key is missing. Configure STRIPE_SECRET_KEY in .env or Main Admin → Bot & Env Config, or pick crypto above.'
                              }
                            </p>
                          </div>`
                        : selectedCrypto
                          ? `<div class="wallet-box">
                              <div class="row-between">
                                <span class="text-xs" style="color:var(--amber); font-weight:600;">${esc(selectedCrypto)} Deposit Address</span>
                                ${selectedAddr ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-copy-cart-wallet" data-addr="${esc(selectedAddr)}">${state.cartCopiedAddr ? 'Copied' : 'Copy'}</button>` : ''}
                              </div>
                              <p class="wallet-addr" style="margin-top:0.35rem;">${selectedAddr ? esc(selectedAddr) : `No ${esc(selectedCrypto)} wallet address configured in .env yet — ask staff or submit TXID later in Orders.`}</p>
                            </div>`
                          : state.cartMode === 'auto_buy'
                            ? `<p class="text-xs" style="color:#fcd34d;">Choose LTC, BTC, ETH, SOL, or Stripe Card above to unlock checkout.</p>`
                            : ''
                    }
                  </div>

                  <div class="stack-xs">
                    <label class="field-label">Discount Voucher</label>
                    <div class="row-gap">
                      <input id="cart-voucher-input" type="text" class="input mono" style="flex:1; text-transform:uppercase;" value="${esc(state.cartDiscountCode)}" placeholder="Enter voucher code" />
                      <button type="button" class="btn btn-secondary btn-sm" id="btn-apply-voucher">Apply</button>
                    </div>
                    ${state.cartAppliedDiscount ? `<p class="text-xs" style="color:var(--emerald);">Code ${esc(state.cartAppliedDiscount.code)} applied (${state.cartAppliedDiscount.percent}% off)</p>` : ''}
                  </div>

                  ${
                    state.cartMode === 'auto_buy'
                      ? !isStripeSelected
                        ? `<div><label class="field-label">Transaction ID / Hash (Optional now)</label><input id="cart-payref" type="text" class="input mono" ${selectedCrypto ? '' : 'disabled'} placeholder="${selectedCrypto ? `Enter ${selectedCrypto} TXID after sending payment` : 'Select a payment method above first'}" /><p class="text-xs text-dim" style="margin-top:0.35rem;">${esc(state.shopInfo.paymentInstructions)}</p></div>`
                        : ''
                      : `<div><label class="field-label">Ticket Notes for Staff</label><textarea id="cart-notes" rows="2" class="textarea" placeholder="Delivery details or questions for staff..."></textarea></div>`
                  }

                  ${state.cartError ? `<div class="alert alert-error">${esc(state.cartError)}</div>` : ''}
                `
            }
          </div>
          ${
            isCust && state.cartItems.length > 0
              ? `
            <form id="cart-checkout-form" class="drawer-footer stack-sm">
              <div class="stack-xs text-sm">
                <div class="row-between text-muted"><span>Subtotal</span><span class="mono">${money(state.cartSubtotal)}</span></div>
                ${discAmt > 0 ? `<div class="row-between" style="color:var(--emerald);"><span>Discount</span><span class="mono">-${money(discAmt)}</span></div>` : ''}
                <div class="row-between" style="font-weight:700; color:#fff;"><span>Total</span><span class="mono">${money(total)}</span></div>
              </div>
              <button type="submit" class="btn btn-primary btn-full" ${checkoutBlocked ? 'disabled' : ''}>
                ${
                  state.cartCheckingOut
                    ? isStripeSelected
                      ? 'Creating Stripe Session...'
                      : 'Processing...'
                    : state.cartMode === 'auto_buy'
                      ? isStripeSelected
                        ? stripeEnabled
                          ? 'Continue to Stripe Card Payment'
                          : 'Configure Stripe Keys First'
                        : selectedCrypto
                          ? `Place Order (${esc(selectedCrypto)})`
                          : 'Select Payment Method First'
                      : 'Create Manual Ticket'
                }
              </button>
            </form>
          `
              : ''
          }
        </div>
      </div>
    `;
  }

  function renderFooter() {
    const mount = document.getElementById('footer-mount');
    if (!mount) return;
    const year = new Date().getFullYear();
    const isCust = state.session?.role === 'customer';

    mount.innerHTML = `
      <div class="footer-inner">
        <div class="grid-12">
          <div class="col-5 stack-sm">
            <div class="row-gap">
              ${state.shopInfo.logoUrl ? `<img class="brand-logo" style="width:28px; height:28px;" src="${esc(state.shopInfo.logoUrl)}" alt="${esc(state.shopInfo.shopName)}" referrerpolicy="no-referrer" onerror="this.style.display='none'" />` : ''}
              <strong class="font-display" style="color:#fff;">${esc(state.shopInfo.shopName)}</strong>
            </div>
            <p class="text-xs text-muted" style="max-width:22rem; line-height:1.6;">
              Digital goods, aged accounts, boosts, and subscriptions. Orders are backed by Discord verification with downloadable PNG invoices.
            </p>
            <div class="row-gap text-xs text-dim mono">
              <span>Currency: ${esc(state.shopInfo.currency)}</span>
              ${state.shopInfo.ownerDiscordId ? `<span>· Owner ID: ${esc(state.shopInfo.ownerDiscordId)}</span>` : ''}
            </div>
          </div>

          <div class="col-2 stack-xs">
            <h3 class="text-xs" style="color:#fff; font-weight:600; margin-bottom:0.35rem;">Store</h3>
            <div><button type="button" class="footer-link" data-nav="store">All Products</button></div>
            <div><button type="button" class="footer-link" data-nav="enquiry">Request an Item</button></div>
            <div><button type="button" class="footer-link" id="btn-footer-cart">Shopping Cart</button></div>
            <div><button type="button" class="footer-link" data-nav="orders">Orders &amp; Invoices</button></div>
          </div>

          <div class="col-2 stack-xs">
            <h3 class="text-xs" style="color:#fff; font-weight:600; margin-bottom:0.35rem;">Ordering</h3>
            <div><button type="button" class="footer-link" data-nav="store">Instant Checkout</button></div>
            <div><button type="button" class="footer-link" data-nav="store">Manual Tickets</button></div>
            <div><button type="button" class="footer-link" data-nav="login">Discord Verification</button></div>
            <div><button type="button" class="footer-link" data-nav="orders">Receipt Download</button></div>
          </div>

          <div class="col-3 stack-xs">
            <h3 class="text-xs" style="color:#fff; font-weight:600; margin-bottom:0.35rem;">Payment &amp; Support</h3>
            <p class="text-xs text-muted" style="line-height:1.6;">${esc(state.shopInfo.paymentInstructions)}</p>
            <div class="row-gap" style="padding-top:0.35rem;">
              ${
                isCust
                  ? `<button type="button" class="footer-link" style="color:var(--amber);" data-nav="orders">Signed in as ${esc(state.session.username)}</button>`
                  : `<button type="button" class="footer-link" style="color:var(--amber);" data-nav="login">Member Sign In</button>`
              }
              <span class="text-dim">·</span>
              <button type="button" class="footer-link" id="btn-footer-staff">Staff Login</button>
            </div>
          </div>
        </div>

        <div class="footer-bottom">
          <span>&copy; ${year} ${esc(state.shopInfo.shopName)}. All rights reserved.</span>
          <div class="row-gap">
            <button type="button" class="footer-link" data-nav="store">Shop</button>
            <button type="button" class="footer-link" data-nav="enquiry">Requests</button>
            <button type="button" class="footer-link" data-nav="orders">Invoices</button>
            <button type="button" class="footer-link" id="btn-footer-admin">Admin</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderMain() {
    const mount = document.getElementById('main-mount');
    if (!mount) return;
    if (state.activePage === 'store') mount.innerHTML = renderStorefrontView();
    else if (state.activePage === 'enquiry') mount.innerHTML = renderEnquiryView();
    else if (state.activePage === 'orders') mount.innerHTML = renderOrdersView();
    else if (state.activePage === 'login') mount.innerHTML = renderLoginView();
    else if (state.activePage === 'admin') mount.innerHTML = renderAdminDashboard();
  }

  function renderAll() {
    renderNavbar();
    renderMain();
    renderCartDrawer();
    renderFooter();
  }

  // ---------------- Event Delegation ----------------

  async function fileToUploadedUrl(file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      throw new Error('Only PNG, JPEG, or WEBP images are supported.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('Image must be 2 MB or smaller.');
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('Failed to read image file.'));
      r.readAsDataURL(file);
    });
    const res = await api('/api/admin/upload-image', {
      method: 'POST',
      token: state.session.token,
      body: { dataUrl },
    });
    return res.url;
  }

  function parseMassText(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (/^Product\s*:/im.test(trimmed)) {
      return trimmed
        .split(/\r?\n\s*\r?\n/)
        .map((b) => b.trim())
        .filter(Boolean)
        .map((block) => {
          let name = '';
          let price = 0;
          let description = '';
          let category = 'Aged Accounts';
          let deliveryType = 'automatic';
          let manualStock = 0;
          const stockItems = [];
          for (const rawLine of block.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (/^Product\s*:/i.test(line)) name = line.replace(/^Product\s*:/i, '').trim();
            else if (/^Price\s*:/i.test(line)) price = Number(line.replace(/^Price\s*:/i, '').replace(/[$]/g, '').trim()) || 0;
            else if (/^Description\s*:/i.test(line)) description = line.replace(/^Description\s*:/i, '').trim();
            else if (/^Category\s*:/i.test(line)) category = line.replace(/^Category\s*:/i, '').trim() || 'Aged Accounts';
            else if (/^Delivery\s*:/i.test(line)) deliveryType = line.replace(/^Delivery\s*:/i, '').trim().toLowerCase() === 'manual' ? 'manual' : 'automatic';
            else if (/^Stock\s*:/i.test(line)) {
              const sv = line.replace(/^Stock\s*:/i, '').trim();
              if (/^\d+$/.test(sv)) manualStock = Math.max(0, Number(sv));
              else if (sv) stockItems.push(...sv.split(';').map((s) => s.trim()).filter(Boolean));
            }
          }
          if (!/^Delivery\s*:/im.test(block) && (name.toLowerCase().includes('owo') || name.toLowerCase().includes('boost'))) deliveryType = 'manual';
          return { name, price, description, category, deliveryType, manualStock, stockItems };
        })
        .filter((p) => p.name && p.price > 0);
    }
    return trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, price, description = '', category = 'Aged Accounts', stockRaw = '', deliveryRaw = 'automatic'] =
          line.split('|').map((s) => s.trim());
        const deliveryType = deliveryRaw.toLowerCase() === 'manual' ? 'manual' : 'automatic';
        const stockItems = deliveryType === 'automatic' && stockRaw ? stockRaw.split(';').map((s) => s.trim()).filter(Boolean) : [];
        const manualStock = deliveryType === 'manual' && /^\d+$/.test(stockRaw) ? Math.max(0, Number(stockRaw)) : 0;
        return { name, price: Number(price), description, category, deliveryType, manualStock, stockItems };
      })
      .filter((p) => p.name && p.price > 0);
  }

  document.addEventListener('click', async (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;

    const navBtn = t.closest('[data-nav]');
    if (navBtn) {
      navigate(navBtn.getAttribute('data-nav'));
      return;
    }

    if (t.closest('#btn-open-cart') || t.closest('#btn-footer-cart')) {
      state.cartOpen = true;
      renderCartDrawer();
      return;
    }

    if (t.closest('#btn-close-cart') || t.id === 'cart-backdrop') {
      state.cartOpen = false;
      renderCartDrawer();
      return;
    }

    if (t.closest('#btn-cart-signin')) {
      state.cartOpen = false;
      navigate('login', 'customer');
      return;
    }

    if (t.closest('#btn-footer-staff') || t.closest('#btn-footer-admin')) {
      navigate(state.session?.role === 'admin' ? 'admin' : 'login', 'admin');
      return;
    }

    if (t.closest('#btn-logout')) {
      logout();
      return;
    }

    const catBtn = t.closest('[data-cat]');
    if (catBtn) {
      state.storeCategory = catBtn.getAttribute('data-cat') || 'All';
      renderMain();
      return;
    }

    const qDec = t.closest('[data-qty-dec]');
    if (qDec) {
      const pid = Number(qDec.getAttribute('data-qty-dec'));
      const cur = Number(state.cardQty[pid] || 1);
      state.cardQty[pid] = Math.max(1, cur - 1);
      const box = document.getElementById('catalog-results');
      if (box) box.innerHTML = renderCatalogGridHtml();
      return;
    }

    const qInc = t.closest('[data-qty-inc]');
    if (qInc) {
      const pid = Number(qInc.getAttribute('data-qty-inc'));
      const prod = state.products.find((p) => p.id === pid);
      const maxQ = prod && prod.stock_count > 0 ? Math.min(25, prod.stock_count) : 1;
      const cur = Number(state.cardQty[pid] || 1);
      state.cardQty[pid] = Math.min(maxQ, cur + 1);
      const box = document.getElementById('catalog-results');
      if (box) box.innerHTML = renderCatalogGridHtml();
      return;
    }

    const buyAuto = t.closest('[data-buy-auto]');
    if (buyAuto) {
      const pid = Number(buyAuto.getAttribute('data-buy-auto'));
      await addToCart(pid, 'auto_buy', Number(state.cardQty[pid] || 1));
      return;
    }

    const buyTicket = t.closest('[data-buy-ticket]');
    if (buyTicket) {
      const pid = Number(buyTicket.getAttribute('data-buy-ticket'));
      await addToCart(pid, 'manual_ticket', Number(state.cardQty[pid] || 1));
      return;
    }

    const qBuy = t.closest('[data-quick-buy]');
    if (qBuy) {
      await addToCart(Number(qBuy.getAttribute('data-quick-buy')), 'auto_buy', 1);
      return;
    }

    // Cart controls
    const cDec = t.closest('[data-cart-dec]');
    if (cDec && state.session?.token) {
      const pid = Number(cDec.getAttribute('data-cart-dec'));
      const qty = Number(cDec.getAttribute('data-qty'));
      if (qty > 1) {
        await api('/api/customer/cart', { method: 'POST', token: state.session.token, body: { productId: pid, quantity: qty - 1 } });
      } else {
        await api(`/api/customer/cart/${pid}`, { method: 'DELETE', token: state.session.token });
      }
      await loadCart();
      renderAll();
      return;
    }

    const cInc = t.closest('[data-cart-inc]');
    if (cInc && state.session?.token) {
      const pid = Number(cInc.getAttribute('data-cart-inc'));
      const qty = Number(cInc.getAttribute('data-qty'));
      await api('/api/customer/cart', { method: 'POST', token: state.session.token, body: { productId: pid, quantity: qty + 1 } });
      await loadCart();
      renderAll();
      return;
    }

    const cRm = t.closest('[data-cart-rm]');
    if (cRm && state.session?.token) {
      const pid = Number(cRm.getAttribute('data-cart-rm'));
      await api(`/api/customer/cart/${pid}`, { method: 'DELETE', token: state.session.token });
      await loadCart();
      renderAll();
      return;
    }

    if (t.closest('#btn-clear-cart') && state.session?.token) {
      await api('/api/customer/cart', { method: 'DELETE', token: state.session.token });
      await loadCart();
      renderAll();
      return;
    }

    const cMode = t.closest('[data-cart-mode]');
    if (cMode) {
      state.cartMode = cMode.getAttribute('data-cart-mode') === 'manual_ticket' ? 'manual_ticket' : 'auto_buy';
      if (state.cartMode === 'manual_ticket' && state.cartSelectedCoin === 'STRIPE') {
        state.cartSelectedCoin = null;
      }
      renderCartDrawer();
      return;
    }

    const cCoin = t.closest('[data-cart-coin]');
    if (cCoin) {
      state.cartSelectedCoin = cCoin.getAttribute('data-cart-coin') || null;
      state.cartCopiedAddr = false;
      state.cartError = '';
      renderCartDrawer();
      return;
    }

    const copyCartBtn = t.closest('#btn-copy-cart-wallet');
    if (copyCartBtn) {
      const addr = copyCartBtn.getAttribute('data-addr') || '';
      if (addr && navigator.clipboard) {
        await navigator.clipboard.writeText(addr).catch(() => {});
        state.cartCopiedAddr = true;
        renderCartDrawer();
        setTimeout(() => {
          state.cartCopiedAddr = false;
          renderCartDrawer();
        }, 1600);
      }
      return;
    }

    const oCoin = t.closest('[data-order-coin]');
    if (oCoin) {
      const oid = Number(oCoin.getAttribute('data-order-coin'));
      const coin = oCoin.getAttribute('data-coin') || '';
      if (oid && coin) {
        state.orderCoinChoices[oid] = coin;
        state.ordersErr = '';
        renderMain();
      }
      return;
    }

    const sLinkBtn = t.closest('[data-stripe-link]');
    if (sLinkBtn && state.session?.token) {
      const oid = Number(sLinkBtn.getAttribute('data-stripe-link'));
      if (oid) {
        state.ordersErr = '';
        state.ordersMsg = '';
        state.stripeBusyOrderId = oid;
        renderMain();
        try {
          const res = await api(`/api/customer/orders/${oid}/stripe-session`, {
            method: 'POST',
            token: state.session.token,
          });
          state.orderStripeUrls[oid] = res.checkoutUrl;
          state.ordersMsg = `Stripe Checkout link ready for Order #${oid}. Click "Open Stripe Checkout" below.`;
          await loadOrdersAndBill(oid);
        } catch (err) {
          state.ordersErr = err.message || 'Failed to create Stripe Checkout link.';
        } finally {
          state.stripeBusyOrderId = null;
          renderMain();
        }
      }
      return;
    }

    const sVerifyBtn = t.closest('[data-stripe-verify]');
    if (sVerifyBtn && state.session?.token) {
      const oid = Number(sVerifyBtn.getAttribute('data-stripe-verify'));
      if (oid) {
        const ord = state.orders.find((x) => x.id === oid);
        state.ordersErr = '';
        state.ordersMsg = '';
        state.stripeBusyOrderId = oid;
        renderMain();
        try {
          const res = await api(`/api/customer/orders/${oid}/verify-stripe`, {
            method: 'POST',
            token: state.session.token,
            body: { sessionId: ord?.stripe_session_id || '' },
          });
          state.ordersMsg = res.alreadyCompleted
            ? `Order #${oid} is already paid & completed.`
            : `Stripe payment confirmed for Order #${oid}! Check your invoice & delivery.`;
          await loadOrdersAndBill(oid);
        } catch (err) {
          state.ordersErr = err.message || 'Stripe verification check failed.';
        } finally {
          state.stripeBusyOrderId = null;
          renderMain();
        }
      }
      return;
    }

    const copyOrdBtn = t.closest('[data-copy-order-wallet]');
    if (copyOrdBtn) {
      const oid = Number(copyOrdBtn.getAttribute('data-copy-order-wallet'));
      const addr = copyOrdBtn.getAttribute('data-addr') || '';
      if (oid && addr && navigator.clipboard) {
        await navigator.clipboard.writeText(addr).catch(() => {});
        state.copiedOrderId = oid;
        renderMain();
        setTimeout(() => {
          state.copiedOrderId = null;
          renderMain();
        }, 1600);
      }
      return;
    }

    if (t.closest('#btn-apply-voucher') && state.session?.token) {
      const codeEl = document.getElementById('cart-voucher-input');
      state.cartDiscountCode = codeEl ? codeEl.value.trim().toUpperCase() : '';
      state.cartError = '';
      try {
        state.cartAppliedDiscount = await api('/api/customer/discount/check', {
          method: 'POST',
          token: state.session.token,
          body: { code: state.cartDiscountCode },
        });
      } catch (err) {
        state.cartAppliedDiscount = null;
        state.cartError = err.message;
      }
      renderCartDrawer();
      return;
    }

    // Orders & Bills
    const openBill = t.closest('[data-open-bill]');
    if (openBill) {
      await loadOrdersAndBill(Number(openBill.getAttribute('data-open-bill')));
      return;
    }

    if (t.closest('#btn-dl-bill-png') && state.activeBillPng && state.activeBill) {
      downloadDataUrl(state.activeBillPng, `${state.activeBill.invoiceNumber}.png`);
      return;
    }

    if (t.closest('#btn-print-bill')) {
      window.print();
      return;
    }

    const ltab = t.closest('[data-login-tab]');
    if (ltab) {
      state.loginTab = ltab.getAttribute('data-login-tab') === 'admin' ? 'admin' : 'customer';
      renderMain();
      return;
    }

    // Admin tab & action delegation
    const admTab = t.closest('[data-admtab]');
    if (admTab) {
      state.adminTab = admTab.getAttribute('data-admtab') || 'overview';
      state.adminErr = '';
      state.adminMsg = '';
      renderMain();
      return;
    }

    if (t.closest('#btn-admin-refresh')) {
      await loadAdminAll();
      return;
    }

    const tActive = t.closest('[data-toggle-active]');
    if (tActive) {
      const pid = Number(tActive.getAttribute('data-toggle-active'));
      const curr = Number(tActive.getAttribute('data-active'));
      await api(`/api/admin/products/${pid}`, {
        method: 'PATCH',
        token: state.session.token,
        body: { active: curr === 1 ? 0 : 1 },
      });
      await loadAdminAll();
      await loadShopData();
      return;
    }

    const tDtype = t.closest('[data-toggle-dtype]');
    if (tDtype) {
      const pid = Number(tDtype.getAttribute('data-toggle-dtype'));
      const curr = tDtype.getAttribute('data-curr');
      const next = curr === 'manual' ? 'automatic' : 'manual';
      await api(`/api/admin/products/${pid}`, {
        method: 'PATCH',
        token: state.session.token,
        body: { deliveryType: next },
      });
      state.adminMsg = `Updated product #${pid} delivery type to ${next}.`;
      await loadAdminAll();
      await loadShopData();
      return;
    }

    if (t.closest('#btn-set-mstock') || t.closest('#btn-add-mstock')) {
      const mode = t.closest('#btn-add-mstock') ? 'add' : 'set';
      const qtyEl = document.getElementById('manual-stock-qty');
      const qty = Math.max(0, Math.floor(Number(qtyEl?.value || 0)));
      try {
        const res = await api(`/api/admin/products/${state.selectedStockPid}/stock`, {
          method: 'POST',
          token: state.session.token,
          body: { quantity: qty, mode },
        });
        state.adminMsg = `Manual stock updated to ${res.manualStock}.`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (t.closest('#btn-clear-stock')) {
      try {
        const res = await api(`/api/admin/products/${state.selectedStockPid}/stock`, {
          method: 'DELETE',
          token: state.session.token,
        });
        state.adminMsg = `Cleared ${res.removed} unallocated stock unit(s).`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    const delStock = t.closest('[data-del-stock]');
    if (delStock) {
      await api(`/api/admin/stock/${delStock.getAttribute('data-del-stock')}`, {
        method: 'DELETE',
        token: state.session.token,
      });
      await loadAdminAll();
      await loadShopData();
      return;
    }

    const appOrd = t.closest('[data-approve-order]');
    if (appOrd) {
      try {
        const oid = Number(appOrd.getAttribute('data-approve-order'));
        const res = await api(`/api/admin/orders/${oid}/approve`, {
          method: 'POST',
          token: state.session.token,
        });
        state.adminMsg = `Order #${oid} approved (${res.deliveredCount} unit(s) delivered).`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    const rejOrd = t.closest('[data-reject-order]');
    if (rejOrd) {
      const oid = Number(rejOrd.getAttribute('data-reject-order'));
      await api(`/api/admin/orders/${oid}/reject`, { method: 'POST', token: state.session.token });
      state.adminMsg = `Order #${oid} rejected.`;
      await loadAdminAll();
      return;
    }

    const editV = t.closest('[data-edit-voucher]');
    if (editV) {
      state.editingVoucherCode = editV.getAttribute('data-edit-voucher');
      renderMain();
      return;
    }

    if (t.closest('#btn-cancel-voucher')) {
      state.editingVoucherCode = null;
      renderMain();
      return;
    }

    const togV = t.closest('[data-toggle-voucher]');
    if (togV) {
      const code = togV.getAttribute('data-toggle-voucher');
      const curr = Number(togV.getAttribute('data-curr'));
      await api(`/api/admin/discounts/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        token: state.session.token,
        body: { active: curr === 1 ? 0 : 1 },
      });
      state.adminMsg = `Voucher ${code} ${curr === 1 ? 'paused' : 'enabled'}.`;
      await loadAdminAll();
      return;
    }

    const delV = t.closest('[data-del-voucher]');
    if (delV) {
      const code = delV.getAttribute('data-del-voucher');
      await api(`/api/admin/discounts/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        token: state.session.token,
      });
      if (state.editingVoucherCode === code) state.editingVoucherCode = null;
      state.adminMsg = `Voucher ${code} deleted.`;
      await loadAdminAll();
      return;
    }

    if (t.closest('#btn-dl-manual-rcp') && state.rcpPreviewUrl) {
      downloadDataUrl(state.rcpPreviewUrl, `manual-receipt-${Date.now()}.png`);
      return;
    }

    const togUsr = t.closest('[data-toggle-user]');
    if (togUsr) {
      const uid = Number(togUsr.getAttribute('data-toggle-user'));
      const curr = Number(togUsr.getAttribute('data-curr'));
      await api(`/api/admin/users/${uid}`, {
        method: 'PATCH',
        token: state.session.token,
        body: { verified: curr !== 1 },
      });
      await loadAdminAll();
      return;
    }

    const togAdm = t.closest('[data-toggle-adm]');
    if (togAdm) {
      const aid = Number(togAdm.getAttribute('data-toggle-adm'));
      const curr = Number(togAdm.getAttribute('data-curr'));
      await api(`/api/admin/admins/${aid}`, {
        method: 'PATCH',
        token: state.session.token,
        body: { active: curr !== 1 },
      });
      await loadAdminAll();
      return;
    }

    const delAdm = t.closest('[data-del-adm]');
    if (delAdm) {
      await api(`/api/admin/admins/${delAdm.getAttribute('data-del-adm')}`, {
        method: 'DELETE',
        token: state.session.token,
      });
      await loadAdminAll();
      return;
    }

    if (t.closest('#btn-create-backup')) {
      try {
        const res = await api('/api/admin/backups', { method: 'POST', token: state.session.token });
        state.adminBackups = res.backups || [];
        state.adminMsg = 'Atomic SQLite + sanitized JSON backup created.';
      } catch (err) {
        state.adminErr = err.message;
      }
      renderMain();
      return;
    }

    const dlBak = t.closest('[data-dl-backup]');
    if (dlBak) {
      const fname = dlBak.getAttribute('data-dl-backup');
      const r = await fetch(`/api/admin/backups/${encodeURIComponent(fname)}/download`, {
        headers: { Authorization: `Bearer ${state.session.token}` },
      });
      if (r.ok) {
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        downloadDataUrl(url, fname);
        URL.revokeObjectURL(url);
      }
      return;
    }

    const delBak = t.closest('[data-del-backup]');
    if (delBak) {
      const fname = delBak.getAttribute('data-del-backup');
      const res = await api(`/api/admin/backups/${encodeURIComponent(fname)}`, {
        method: 'DELETE',
        token: state.session.token,
      });
      state.adminBackups = res.backups || [];
      state.adminMsg = `Deleted backup ${fname}.`;
      renderMain();
      return;
    }

    if (t.closest('#btn-lock-unverified')) {
      try {
        const res = await api('/api/admin/discord/lock-unverified', {
          method: 'POST',
          token: state.session.token,
        });
        state.adminMsg = `Applied channel lockdown across ${res.updatedChannels} Discord channel(s).`;
      } catch (err) {
        state.adminErr = err.message;
      }
      renderMain();
      return;
    }

    if (t.closest('#btn-restart-bot')) {
      try {
        await api('/api/admin/bot/restart', { method: 'POST', token: state.session.token });
        state.adminMsg = 'Discord bot restart queued — main.py launcher will reload bot/main.py automatically.';
      } catch (err) {
        state.adminErr = err.message;
      }
      renderMain();
      return;
    }

    if (t.closest('#btn-rotate-secret')) {
      try {
        const res = await api('/api/admin/rotate-session-secret', {
          method: 'POST',
          token: state.session.token,
        });
        if (res.newToken) state.session.token = res.newToken;
        state.adminMsg = 'Session signing key rotated; all other sessions invalidated.';
      } catch (err) {
        state.adminErr = err.message;
      }
      renderMain();
      return;
    }
  });

  document.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) return;

    if (t.id === 'store-search') {
      state.storeSearch = t.value;
      const box = document.getElementById('catalog-results');
      if (box) box.innerHTML = renderCatalogGridHtml();
      return;
    }

    const qtyInp = t.getAttribute('data-qty-input');
    if (qtyInp) {
      const pid = Number(qtyInp);
      const prod = state.products.find((p) => p.id === pid);
      const maxQ = prod && prod.stock_count > 0 ? Math.min(25, prod.stock_count) : 1;
      state.cardQty[pid] = Math.max(1, Math.min(maxQ, Math.floor(Number(t.value) || 1)));
      return;
    }

    if (t.id === 'enq-product') {
      state.enqProduct = t.value;
      loadEnquiryMatches();
      return;
    }
    if (t.id === 'enq-price') {
      state.enqPrice = t.value;
      loadEnquiryMatches();
      return;
    }
    if (t.id === 'enq-notes') {
      state.enqNotes = t.value;
      return;
    }
    if (t.id === 'cart-voucher-input') {
      state.cartDiscountCode = t.value;
      return;
    }
    const orderRefOid = t.getAttribute('data-order-ref-input');
    if (orderRefOid) {
      state.orderRefInputs[Number(orderRefOid)] = t.value;
    }
  });

  document.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement || t instanceof HTMLSelectElement)) return;

    if (t.id === 'stock-prod-select') {
      state.selectedStockPid = Number(t.value);
      await loadAdminStockUnits();
      renderMain();
      return;
    }

    if (t.id === 'restore-backup-file' && t.files?.[0]) {
      const file = t.files[0];
      t.value = '';
      state.restoringBackup = true;
      state.adminErr = '';
      state.adminMsg = '';
      renderMain();
      try {
        const raw = await file.text();
        const backup = JSON.parse(raw);
        const res = await api('/api/admin/backups/restore', {
          method: 'POST',
          token: state.session.token,
          body: { backup },
        });
        state.adminMsg = `Backup restored: ${res.restored.products} product(s), ${res.restored.stockEntries} stock line(s), ${res.restored.orders} order(s).`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message || 'Invalid JSON backup file.';
      } finally {
        state.restoringBackup = false;
        renderMain();
      }
      return;
    }

    if (t.id === 'p-img-file' && t.files?.[0]) {
      try {
        const url = await fileToUploadedUrl(t.files[0]);
        const inp = document.getElementById('p-img');
        if (inp) inp.value = url;
        showToast('Product image uploaded.');
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (t.id === 'b-logo-file' && t.files?.[0]) {
      try {
        const url = await fileToUploadedUrl(t.files[0]);
        const inp = document.getElementById('b-logo');
        if (inp) inp.value = url;
        showToast('Shop logo uploaded — click Save Shop Settings to publish.');
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    const rowImgPid = t.getAttribute('data-row-img');
    if (rowImgPid && t.files?.[0]) {
      try {
        const url = await fileToUploadedUrl(t.files[0]);
        await api(`/api/admin/products/${rowImgPid}`, {
          method: 'PATCH',
          token: state.session.token,
          body: { imageUrl: url },
        });
        state.adminMsg = `Updated image for product #${rowImgPid}.`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
    }
  });

  document.addEventListener('submit', async (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    ev.preventDefault();

    if (form.id === 'customer-login-form') {
      const alertBox = document.getElementById('login-alert');
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: {
            username: document.getElementById('cust-user').value,
            password: document.getElementById('cust-pass').value,
          },
        });
        state.session = { role: 'customer', ...res.user, token: res.token };
        await loadCart();
        if (state.pendingStripeReturn) {
          await processPendingStripeReturn();
        } else {
          navigate('store');
          showToast(`Welcome back, ${res.user.username}.`);
        }
      } catch (err) {
        if (alertBox) alertBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
      }
      return;
    }

    if (form.id === 'admin-login-form') {
      const alertBox = document.getElementById('login-alert');
      try {
        const u = document.getElementById('adm-user').value;
        const p = document.getElementById('adm-pass').value;
        if (state.bootstrapStatus.needsSetup) {
          const p2 = document.getElementById('adm-pass2').value;
          if (p !== p2) throw new Error('Passwords do not match.');
          const res = await api('/api/auth/admin/bootstrap', { method: 'POST', body: { username: u, password: p } });
          state.bootstrapStatus.needsSetup = false;
          state.session = { role: 'admin', ...res.admin, token: res.token };
        } else {
          const res = await api('/api/auth/admin/login', { method: 'POST', body: { username: u, password: p } });
          state.session = { role: 'admin', ...res.admin, token: res.token };
        }
        navigate('admin');
        showToast(`Signed in to Admin Console as ${state.session.username}.`);
      } catch (err) {
        if (alertBox) alertBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
      }
      return;
    }

    if (form.id === 'cart-checkout-form') {
      if (!state.session || state.session.role !== 'customer') return navigate('login', 'customer');
      if (state.cartMode === 'auto_buy' && !state.cartSelectedCoin) {
        state.cartError = 'Select Stripe Card or a cryptocurrency (LTC, BTC, ETH, or SOL) before placing your order.';
        renderCartDrawer();
        return;
      }
      if (state.cartSelectedCoin === 'STRIPE' && !state.shopInfo.stripeEnabled) {
        state.cartError = 'Stripe secret key is not set yet in .env or Main Admin → Bot & Env Config.';
        renderCartDrawer();
        return;
      }
      state.cartError = '';
      state.cartCheckingOut = true;
      renderCartDrawer();
      try {
        const payRefEl = document.getElementById('cart-payref');
        const notesEl = document.getElementById('cart-notes');
        const isStripe = state.cartSelectedCoin === 'STRIPE';
        const res = await api('/api/customer/checkout', {
          method: 'POST',
          token: state.session.token,
          body: {
            mode: state.cartMode,
            paymentMethod: state.cartSelectedCoin || (state.cartMode === 'manual_ticket' ? 'MANUAL_TICKET' : ''),
            discountCode: state.cartAppliedDiscount?.code || '',
            paymentReference: state.cartMode === 'auto_buy' && !isStripe ? (payRefEl?.value || '') : '',
            notes: notesEl?.value || '',
          },
        });
        if (res.checkoutUrl) {
          state.orderStripeUrls[res.orderId] = res.checkoutUrl;
        }
        state.cartOpen = false;
        state.cartAppliedDiscount = null;
        state.cartDiscountCode = '';
        state.cartSelectedCoin = null;
        await loadCart();
        await loadShopData();
        navigate('orders');
        await loadOrdersAndBill(res.orderId);
        showToast(
          res.checkoutUrl
            ? `Order #${res.orderId} ready for Stripe payment — click "Open Stripe Checkout" in Orders & Invoices.`
            : res.manualDeliveryNote
              ? `Order #${res.orderId} created — download your invoice PNG and DM the Owner ID.`
              : `Order #${res.orderId} placed.`
        );
      } catch (err) {
        state.cartError = err.message;
      } finally {
        state.cartCheckingOut = false;
        renderCartDrawer();
      }
      return;
    }

    if (form.id === 'enquiry-form') {
      if (!state.session || state.session.role !== 'customer') return navigate('login', 'customer');
      state.enqErr = '';
      state.enqMsg = '';
      try {
        const res = await api('/api/customer/enquiries', {
          method: 'POST',
          token: state.session.token,
          body: {
            queryProduct: state.enqProduct,
            targetPrice: Number(state.enqPrice),
            notes: state.enqNotes,
          },
        });
        state.enqProduct = '';
        state.enqPrice = '';
        state.enqNotes = '';
        state.enqMsg = `Enquiry #${res.enquiryId} submitted${res.discordDispatched ? ' and sent to our Discord log channel.' : '.'}`;
        await loadMyEnquiries();
      } catch (err) {
        state.enqErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.classList.contains('payref-form')) {
      const oid = Number(form.getAttribute('data-oid'));
      const ord = state.orders.find((x) => x.id === oid);
      const chosenCoin =
        state.orderCoinChoices[oid] ||
        (ord && isCryptoCode(ord.payment_method) ? String(ord.payment_method).toUpperCase() : '');
      const inp = form.querySelector('input');
      state.ordersErr = '';
      state.ordersMsg = '';
      if (!chosenCoin || chosenCoin === 'STRIPE') {
        state.ordersErr = 'Select a cryptocurrency (LTC, BTC, ETH, or SOL) before submitting a TXID.';
        renderMain();
        return;
      }
      try {
        await api(`/api/customer/orders/${oid}/payment-ref`, {
          method: 'POST',
          token: state.session.token,
          body: { paymentMethod: chosenCoin, reference: inp?.value || '' },
        });
        state.orderRefInputs[oid] = '';
        state.ordersMsg = `Payment reference (${chosenCoin}) submitted for Order #${oid}.`;
        await loadOrdersAndBill(oid);
      } catch (err) {
        state.ordersErr = err.message;
        renderMain();
      }
      return;
    }

    // Admin forms
    if (form.id === 'adm-add-product-form') {
      try {
        const dtype = document.getElementById('p-dtype').value;
        await api('/api/admin/products', {
          method: 'POST',
          token: state.session.token,
          body: {
            name: document.getElementById('p-name').value,
            price: Number(document.getElementById('p-price').value),
            category: document.getElementById('p-cat').value,
            deliveryType: dtype,
            manualStock: dtype === 'manual' ? Number(document.getElementById('p-mstock').value || 0) : 0,
            description: document.getElementById('p-desc').value,
            imageUrl: document.getElementById('p-img').value,
          },
        });
        state.adminMsg = 'Product created.';
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'adm-mass-import-form') {
      try {
        const parsed = parseMassText(document.getElementById('mass-txt').value);
        if (parsed.length === 0) throw new Error('No valid products detected.');
        const res = await api('/api/admin/products/mass', {
          method: 'POST',
          token: state.session.token,
          body: { products: parsed },
        });
        state.adminMsg = `Mass import complete: ${res.createdCount} product(s), ${res.stockAdded} stock unit(s).`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'add-stock-form') {
      try {
        const res = await api(`/api/admin/products/${state.selectedStockPid}/stock`, {
          method: 'POST',
          token: state.session.token,
          body: { items: document.getElementById('bulk-stock-lines').value },
        });
        state.adminMsg = `Added ${res.added} stock unit(s).`;
        await loadAdminAll();
        await loadShopData();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.classList.contains('enq-offer-form')) {
      const eid = form.getAttribute('data-eid');
      const offer = form.querySelector('input')?.value || '';
      try {
        await api(`/api/admin/enquiries/${eid}/respond`, {
          method: 'POST',
          token: state.session.token,
          body: { staffOffer: offer, status: 'offer_sent' },
        });
        state.adminMsg = `Offer sent & logged to Discord for Enquiry #${eid}.`;
        await loadAdminAll();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'voucher-form') {
      try {
        const code = document.getElementById('v-code').value.trim().toUpperCase();
        const percent = Number(document.getElementById('v-percent').value);
        const maxUses = Number(document.getElementById('v-maxuses').value);
        if (state.editingVoucherCode) {
          const active = document.getElementById('v-active')?.checked ? 1 : 0;
          const resetUses = Boolean(document.getElementById('v-reset-uses')?.checked);
          await api(`/api/admin/discounts/${encodeURIComponent(state.editingVoucherCode)}`, {
            method: 'PATCH',
            token: state.session.token,
            body: { newCode: code, percent, maxUses, active, resetUses },
          });
          state.adminMsg = `Voucher ${code} updated.`;
          state.editingVoucherCode = null;
        } else {
          await api('/api/admin/discounts', {
            method: 'POST',
            token: state.session.token,
            body: { code, percent, maxUses },
          });
          state.adminMsg = `Voucher ${code} created.`;
        }
        await loadAdminAll();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'branding-form') {
      try {
        await api('/api/admin/shop-settings', {
          method: 'PATCH',
          token: state.session.token,
          body: {
            shopName: document.getElementById('b-name').value,
            currency: document.getElementById('b-currency').value,
            logoUrl: document.getElementById('b-logo').value,
            ownerDiscordId: document.getElementById('b-owner').value,
            paymentInstructions: document.getElementById('b-payinst').value,
            ltcAddress: document.getElementById('b-ltc').value.trim(),
            btcAddress: document.getElementById('b-btc').value.trim(),
            ethAddress: document.getElementById('b-eth').value.trim(),
            solAddress: document.getElementById('b-sol').value.trim(),
          },
        });
        state.adminMsg = 'Shop logo, settings, and crypto wallets saved.';
        await loadShopData();
        await loadAdminAll();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'manual-receipt-form') {
      const items = document
        .getElementById('r-items')
        .value.split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [pname, q = '1', p = '0'] = line.split('|').map((s) => s.trim());
          return { product_name: pname || 'Item', quantity: Math.max(1, Math.floor(Number(q) || 1)), unit_price: Math.max(0, Number(p) || 0) };
        });
      if (items.length === 0) {
        state.adminErr = 'Enter at least one item in Name | Qty | UnitPrice format.';
        renderMain();
        return;
      }
      const subtotal = items.reduce((s, it) => s + it.quantity * it.unit_price, 0);
      const discAmt = Math.max(0, Number(document.getElementById('r-damt').value) || 0);
      const mark = document.getElementById('r-mark').value;
      const payMethod = document.getElementById('r-method')?.value || 'LTC';
      state.rcpPreviewUrl = await renderReceiptPng({
        shopName: state.shopInfo.shopName,
        logoUrl: state.shopInfo.logoUrl,
        currency: state.shopInfo.currency,
        invoiceNumber: `INV-MAN-${Date.now().toString().slice(-6)}`,
        customer: document.getElementById('r-cust').value.trim() || 'Walk-In Customer',
        orderType: document.getElementById('r-type').value.trim() || 'manual_ticket',
        status: mark === 'PAID' ? 'completed' : 'awaiting_payment',
        paidMark: mark,
        paymentMethod: payMethod,
        paymentRef: document.getElementById('r-ref').value.trim() || 'Manual Staff Issue',
        createdAt: new Date().toISOString(),
        items,
        discountCode: document.getElementById('r-dcode').value.trim().toUpperCase(),
        discountAmount: discAmt,
        total: Math.max(0, subtotal - discAmt),
        notes: document.getElementById('r-notes').value.trim(),
      });
      state.adminMsg = 'Manual receipt PNG generated.';
      renderMain();
      return;
    }

    if (form.id === 'provision-user-form') {
      try {
        await api('/api/admin/users', {
          method: 'POST',
          token: state.session.token,
          body: {
            username: document.getElementById('u-name').value,
            password: document.getElementById('u-pass').value,
            discordUserId: document.getElementById('u-did').value,
          },
        });
        state.adminMsg = 'Verified member account created.';
        await loadAdminAll();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'create-admin-form') {
      try {
        const perms = Array.from(form.querySelectorAll('.sa-perm:checked')).map((el) => el.value);
        await api('/api/admin/admins', {
          method: 'POST',
          token: state.session.token,
          body: {
            username: document.getElementById('sa-user').value,
            password: document.getElementById('sa-pass').value,
            permissions: perms,
          },
        });
        state.adminMsg = 'Sub-admin created.';
        await loadAdminAll();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'env-config-form') {
      try {
        const tok = document.getElementById('ec-token').value.trim();
        const stripeSec = document.getElementById('ec-stripe-secret')?.value.trim() || '';
        const stripeWh = document.getElementById('ec-stripe-webhook')?.value.trim() || '';
        const clearStripeSec = Boolean(document.getElementById('ec-clear-stripe-secret')?.checked);
        const clearStripeWh = Boolean(document.getElementById('ec-clear-stripe-webhook')?.checked);
        const res = await api('/api/admin/env-config', {
          method: 'PATCH',
          token: state.session.token,
          body: {
            guildId: document.getElementById('ec-guild').value,
            ownerDiscordId: document.getElementById('ec-owner').value,
            staffRoleId: document.getElementById('ec-staff').value,
            verifiedRoleId: document.getElementById('ec-verified').value,
            unverifiedRoleId: document.getElementById('ec-unverified').value,
            verifyChannelId: document.getElementById('ec-vchan').value,
            orderCategoryId: document.getElementById('ec-ocat').value,
            logChannelId: document.getElementById('ec-lchan').value,
            shopName: document.getElementById('ec-sname').value,
            currency: document.getElementById('ec-curr').value,
            paymentInstructions: document.getElementById('ec-pay').value,
            ltcAddress: document.getElementById('ec-ltc').value.trim(),
            btcAddress: document.getElementById('ec-btc').value.trim(),
            ethAddress: document.getElementById('ec-eth').value.trim(),
            solAddress: document.getElementById('ec-sol').value.trim(),
            stripePublishableKey: (document.getElementById('ec-stripe-pk')?.value || '').trim(),
            stripeCurrency: (document.getElementById('ec-stripe-curr')?.value || 'usd').trim(),
            ...(stripeSec ? { stripeSecretKey: stripeSec } : {}),
            ...(stripeWh ? { stripeWebhookSecret: stripeWh } : {}),
            ...(clearStripeSec ? { clearStripeSecretKey: true } : {}),
            ...(clearStripeWh ? { clearStripeWebhookSecret: true } : {}),
            ...(tok ? { discordToken: tok } : {}),
          },
        });
        state.adminEnvConfig = { ...state.adminEnvConfig, ...res.config };
        state.adminMsg = res.lockdownUpdatedChannels
          ? `Saved config and hid non-verify channels (${res.lockdownUpdatedChannels} channel(s)).`
          : 'Environment, Discord, crypto wallet & Stripe config saved.';
        await loadShopData();
        await loadAdminAll();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
      return;
    }

    if (form.id === 'change-pw-form') {
      try {
        const p1 = document.getElementById('cp-new').value;
        const p2 = document.getElementById('cp-new2').value;
        if (p1 !== p2) throw new Error('New password and confirmation do not match.');
        await api('/api/admin/change-password', {
          method: 'POST',
          token: state.session.token,
          body: { currentPassword: document.getElementById('cp-curr').value, newPassword: p1 },
        });
        state.adminMsg = 'Admin password updated and other sessions revoked.';
        renderMain();
      } catch (err) {
        state.adminErr = err.message;
        renderMain();
      }
    }
  });

  loadShopData().then(() => {
    if (state.pendingStripeReturn) {
      processPendingStripeReturn();
    }
  });
})();
