import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  DatabaseBackup,
  Download,
  FileImage,
  ImagePlus,
  KeyRound,
  Lock,
  PackagePlus,
  Receipt,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  Store,
  Tag,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../api';
import type {
  AdminAccount,
  AdminOverview,
  AdminPermission,
  AdminSession,
  BackupFileRecord,
  DiscountCode,
  EnquiryRecord,
  EnvConfigState,
  OrderRecord,
  Product,
  SecurityAuditLog,
  ShopInfo,
  VerifiedMember,
} from '../types';
import { downloadDataUrl, renderReceiptPng } from '../utils/receiptCanvas';
import { formatPaymentMethodLabel } from './CryptoIcons';

type AdminTab =
  | 'overview'
  | 'products'
  | 'stock'
  | 'orders'
  | 'enquiries'
  | 'discounts'
  | 'branding'
  | 'receipts'
  | 'users'
  | 'admins'
  | 'backups'
  | 'envconfig';

const PERMISSION_LABELS: Record<AdminPermission, string> = {
  manage_products: 'Add / Edit / Remove / Mass Import Products',
  manage_stock: 'Add / Remove / Clear Stock',
  manage_orders: 'Approve / Reject Orders & Respond to Enquiries',
  view_revenue: 'View Revenue & Financial Analytics',
  manage_users: 'Manage Verified Discord Users',
  manage_admins: 'Add & Manage Sub-Admins',
};

interface AdminDashboardProps {
  shopInfo: ShopInfo;
  admin: AdminSession;
  onCatalogueChanged: () => void;
  onAdminTokenRotated?: (newToken: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  shopInfo,
  admin,
  onCatalogueChanged,
  onAdminTokenRotated,
}) => {
  const hasPerm = (perm: AdminPermission) =>
    admin.isSuperAdmin || admin.permissions.includes(perm);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>([]);
  const [discounts, setDiscounts] = useState<DiscountCode[]>([]);
  const [users, setUsers] = useState<VerifiedMember[]>([]);
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);

  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Product Form State
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodCategory, setProdCategory] = useState('Aged Accounts');
  const [prodDesc, setProdDesc] = useState('');
  const [prodImage, setProdImage] = useState('');
  const [prodDeliveryType, setProdDeliveryType] = useState<'automatic' | 'manual'>('automatic');
  const [prodManualStock, setProdManualStock] = useState('1');
  const [massText, setMassText] = useState('');

  // Stock Form State
  const [selectedProductId, setSelectedProductId] = useState<number>(0);
  const [stockItems, setStockItems] = useState<
    Array<{ id: number; item: string; created_at: string }>
  >([]);
  const [bulkStockInput, setBulkStockInput] = useState('');
  const [manualStockQty, setManualStockQty] = useState('1');

  // Enquiry Offer State
  const [offerInputs, setOfferInputs] = useState<Record<number, string>>({});

  // Discount Voucher Form State
  const [discCode, setDiscCode] = useState('');
  const [discPercent, setDiscPercent] = useState('10');
  const [discMaxUses, setDiscMaxUses] = useState('0');
  const [editingVoucherCode, setEditingVoucherCode] = useState<string | null>(null);
  const [discActive, setDiscActive] = useState(true);
  const [discResetUses, setDiscResetUses] = useState(false);

  // Verified Member Provision Form State
  const [newMemberUser, setNewMemberUser] = useState('');
  const [newMemberPass, setNewMemberPass] = useState('');
  const [newMemberDiscordId, setNewMemberDiscordId] = useState('');

  // Sub-Admin Form State
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [newAdminPerms, setNewAdminPerms] = useState<AdminPermission[]>([
    'manage_products',
    'manage_stock',
    'manage_orders',
  ]);

  // Shop Logo & Branding Form State
  const [brandName, setBrandName] = useState(shopInfo.shopName);
  const [brandLogoUrl, setBrandLogoUrl] = useState(shopInfo.logoUrl || '');
  const [brandCurrency, setBrandCurrency] = useState(shopInfo.currency);
  const [brandInstructions, setBrandInstructions] = useState(shopInfo.paymentInstructions);
  const [brandOwnerId, setBrandOwnerId] = useState(shopInfo.ownerDiscordId || '');
  const [brandLtc, setBrandLtc] = useState(shopInfo.cryptoAddresses?.LTC || '');
  const [brandBtc, setBrandBtc] = useState(shopInfo.cryptoAddresses?.BTC || '');
  const [brandEth, setBrandEth] = useState(shopInfo.cryptoAddresses?.ETH || '');
  const [brandSol, setBrandSol] = useState(shopInfo.cryptoAddresses?.SOL || '');
  const [uploadingImage, setUploadingImage] = useState(false);

  // Manual Receipt PNG Maker State
  const [rcpCustomer, setRcpCustomer] = useState('discord_buyer');
  const [rcpOrderType, setRcpOrderType] = useState('manual_ticket');
  const [rcpPaymentMethod, setRcpPaymentMethod] = useState('LTC');
  const [rcpStatus, setRcpStatus] = useState('completed');
  const [rcpPaidMark, setRcpPaidMark] = useState<'PAID' | 'UNPAID'>('PAID');
  const [rcpItemsText, setRcpItemsText] = useState('Discord OWO Subscription - 1 Month | 2 | 0.24');
  const [rcpDiscountCode, setRcpDiscountCode] = useState('');
  const [rcpDiscountAmount, setRcpDiscountAmount] = useState('0');
  const [rcpPaymentRef, setRcpPaymentRef] = useState('TXN-894120');
  const [rcpNotes, setRcpNotes] = useState('DM Owner with invoice PNG for manual delivery.');
  const [rcpPreviewUrl, setRcpPreviewUrl] = useState('');
  const [generatingReceipt, setGeneratingReceipt] = useState(false);

  // Backups State (Main Admin Only)
  const [backups, setBackups] = useState<BackupFileRecord[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);

  // Env & Bot Secrets Config State (Main Admin Only)
  const [envConfig, setEnvConfig] = useState<EnvConfigState | null>(null);
  const [envTokenInput, setEnvTokenInput] = useState('');
  const [envStripeSecret, setEnvStripeSecret] = useState('');
  const [envStripeWebhook, setEnvStripeWebhook] = useState('');
  const [clearStripeSecret, setClearStripeSecret] = useState(false);
  const [clearStripeWebhook, setClearStripeWebhook] = useState(false);
  const [savingEnvConfig, setSavingEnvConfig] = useState(false);

  // Admin Password Change State
  const [currPass, setCurrPass] = useState('');
  const [nextPass, setNextPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');

  const clearAlerts = () => {
    setFeedback('');
    setError('');
  };

  useEffect(() => {
    setBrandName(shopInfo.shopName);
    setBrandLogoUrl(shopInfo.logoUrl || '');
    setBrandCurrency(shopInfo.currency);
    setBrandInstructions(shopInfo.paymentInstructions);
    setBrandOwnerId(shopInfo.ownerDiscordId || '');
    setBrandLtc(shopInfo.cryptoAddresses?.LTC || '');
    setBrandBtc(shopInfo.cryptoAddresses?.BTC || '');
    setBrandEth(shopInfo.cryptoAddresses?.ETH || '');
    setBrandSol(shopInfo.cryptoAddresses?.SOL || '');
  }, [
    shopInfo.shopName,
    shopInfo.logoUrl,
    shopInfo.currency,
    shopInfo.paymentInstructions,
    shopInfo.ownerDiscordId,
    shopInfo.cryptoAddresses?.LTC,
    shopInfo.cryptoAddresses?.BTC,
    shopInfo.cryptoAddresses?.ETH,
    shopInfo.cryptoAddresses?.SOL,
  ]);

  const uploadImageFile = async (file: File): Promise<string> => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      throw new Error('Only PNG, JPEG, or WEBP images are supported.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('Image must be 2 MB or smaller.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
    const res = await apiRequest<{ url: string }>('/api/admin/upload-image', {
      method: 'POST',
      token: admin.token,
      body: { dataUrl },
    });
    return res.url;
  };

  const loadOverview = () => {
    apiRequest<AdminOverview>('/api/admin/overview', { token: admin.token })
      .then(setOverview)
      .catch(() => {});
  };

  const loadProducts = () => {
    apiRequest<{ products: Product[] }>('/api/admin/products', { token: admin.token })
      .then((res) => {
        setProducts(res.products);
        if (!selectedProductId && res.products.length > 0) {
          setSelectedProductId(res.products[0].id);
        }
      })
      .catch(() => {});
  };

  const loadStockForProduct = (pid: number) => {
    if (!pid || !hasPerm('manage_stock')) return;
    apiRequest<{ stock: Array<{ id: number; item: string; created_at: string }> }>(
      `/api/admin/products/${pid}/stock`,
      { token: admin.token }
    )
      .then((res) => setStockItems(res.stock))
      .catch(() => setStockItems([]));
  };

  const loadOrders = () => {
    if (!hasPerm('manage_orders')) return;
    apiRequest<{ orders: OrderRecord[] }>('/api/admin/orders', { token: admin.token })
      .then((res) => setOrders(res.orders))
      .catch(() => {});
  };

  const loadEnquiries = () => {
    if (!hasPerm('manage_orders')) return;
    apiRequest<{ enquiries: EnquiryRecord[] }>('/api/admin/enquiries', { token: admin.token })
      .then((res) => setEnquiries(res.enquiries))
      .catch(() => {});
  };

  const loadDiscounts = () => {
    if (!hasPerm('manage_products')) return;
    apiRequest<{ discounts: DiscountCode[] }>('/api/admin/discounts', { token: admin.token })
      .then((res) => setDiscounts(res.discounts))
      .catch(() => {});
  };

  const loadUsers = () => {
    if (!hasPerm('manage_users')) return;
    apiRequest<{ users: VerifiedMember[] }>('/api/admin/users', { token: admin.token })
      .then((res) => setUsers(res.users))
      .catch(() => {});
  };

  const loadAdminsAndLogs = () => {
    if (!hasPerm('manage_admins')) return;
    apiRequest<{ admins: AdminAccount[] }>('/api/admin/admins', { token: admin.token })
      .then((res) => setAdmins(res.admins))
      .catch(() => {});
    apiRequest<{ logs: SecurityAuditLog[] }>('/api/admin/audit-logs', { token: admin.token })
      .then((res) => setAuditLogs(res.logs))
      .catch(() => {});
  };

  const loadBackups = () => {
    if (!admin.isSuperAdmin) return;
    apiRequest<{ backups: BackupFileRecord[] }>('/api/admin/backups', { token: admin.token })
      .then((res) => setBackups(res.backups))
      .catch(() => {});
  };

  const loadEnvConfig = () => {
    if (!admin.isSuperAdmin) return;
    apiRequest<{ config: EnvConfigState }>('/api/admin/env-config', { token: admin.token })
      .then((res) => setEnvConfig(res.config))
      .catch(() => {});
  };

  useEffect(() => {
    loadOverview();
    loadProducts();
    loadOrders();
    loadEnquiries();
    loadDiscounts();
    loadUsers();
    loadAdminsAndLogs();
    loadBackups();
    loadEnvConfig();
  }, [admin.token]);

  useEffect(() => {
    if (selectedProductId) {
      const target = products.find((p) => p.id === selectedProductId);
      if (target && target.delivery_type === 'manual') {
        setStockItems([]);
        setManualStockQty(String(target.stock_count));
      } else {
        loadStockForProduct(selectedProductId);
      }
    }
  }, [selectedProductId, products]);

  // Live auto-rendering invoice preview in Receipt Maker tab
  useEffect(() => {
    if (tab !== 'receipts') return;
    const parsedItems = rcpItemsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [namePart, qtyPart = '1', pricePart = '0'] = line.split('|').map((s) => s.trim());
        const quantity = Math.max(1, Math.floor(Number(qtyPart) || 1));
        const unit_price = Math.max(0, Number(pricePart) || 0);
        return { product_name: namePart || 'Item', quantity, unit_price };
      });
    if (parsedItems.length === 0) return;

    const subtotal = parsedItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
    const discAmt = Math.max(0, Number(rcpDiscountAmount) || 0);
    const total = Math.max(0, subtotal - discAmt);

    renderReceiptPng({
      shopName: shopInfo.shopName,
      logoUrl: shopInfo.logoUrl,
      currency: shopInfo.currency,
      invoiceNumber: 'INV-PREVIEW',
      customer: rcpCustomer.trim() || 'Walk-In Customer',
      orderType: rcpOrderType,
      status: rcpStatus,
      paidMark: rcpPaidMark,
      paymentMethod: rcpPaymentMethod,
      paymentRef: rcpPaymentRef.trim() || 'Manual Staff Issue',
      createdAt: new Date().toISOString(),
      items: parsedItems,
      discountCode: rcpDiscountCode.trim().toUpperCase(),
      discountAmount: discAmt,
      total,
      notes: rcpNotes.trim(),
    })
      .then(setRcpPreviewUrl)
      .catch(() => {});
  }, [
    tab,
    shopInfo.shopName,
    shopInfo.logoUrl,
    shopInfo.currency,
    rcpCustomer,
    rcpOrderType,
    rcpPaymentMethod,
    rcpStatus,
    rcpPaidMark,
    rcpItemsText,
    rcpDiscountCode,
    rcpDiscountAmount,
    rcpPaymentRef,
    rcpNotes,
  ]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    try {
      await apiRequest('/api/admin/products', {
        method: 'POST',
        token: admin.token,
        body: {
          name: prodName,
          price: Number(prodPrice),
          category: prodCategory,
          description: prodDesc,
          imageUrl: prodImage,
          deliveryType: prodDeliveryType,
          manualStock:
            prodDeliveryType === 'manual' ? Math.max(0, Math.floor(Number(prodManualStock) || 0)) : 0,
        },
      });
      setProdName('');
      setProdPrice('');
      setProdDesc('');
      setProdImage('');
      setProdDeliveryType('automatic');
      setProdManualStock('1');
      setFeedback('Product created.');
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add product.');
    }
  };

  const parseMassProductsInput = (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return [];

    // Support Product:/Price:/Description:/Stock: multi-line blocks (e.g. products_stock.txt)
    if (/^Product\s*:/im.test(trimmed)) {
      const blocks = trimmed
        .split(/\r?\n\s*\r?\n/)
        .map((b) => b.trim())
        .filter(Boolean);

      return blocks
        .map((block) => {
          let name = '';
          let price = 0;
          let description = '';
          let category = 'Aged Accounts';
          let deliveryType: 'automatic' | 'manual' = 'automatic';
          let manualStock = 0;
          const stockItemsList: string[] = [];

          for (const rawLine of block.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            if (/^Product\s*:/i.test(line)) {
              name = line.replace(/^Product\s*:/i, '').trim();
            } else if (/^Price\s*:/i.test(line)) {
              price = Number(line.replace(/^Price\s*:/i, '').replace(/[$]/g, '').trim()) || 0;
            } else if (/^Description\s*:/i.test(line)) {
              description = line.replace(/^Description\s*:/i, '').trim();
            } else if (/^Category\s*:/i.test(line)) {
              category = line.replace(/^Category\s*:/i, '').trim() || 'Aged Accounts';
            } else if (/^Delivery\s*:/i.test(line)) {
              deliveryType =
                line.replace(/^Delivery\s*:/i, '').trim().toLowerCase() === 'manual'
                  ? 'manual'
                  : 'automatic';
            } else if (/^Stock\s*:/i.test(line)) {
              const sVal = line.replace(/^Stock\s*:/i, '').trim();
              if (/^\d+$/.test(sVal)) {
                manualStock = Math.max(0, Number(sVal));
              } else if (sVal) {
                stockItemsList.push(
                  ...sVal
                    .split(';')
                    .map((s) => s.trim())
                    .filter(Boolean)
                );
              }
            }
          }

          if (
            !/^Delivery\s*:/im.test(block) &&
            (name.toLowerCase().includes('owo') || name.toLowerCase().includes('boost'))
          ) {
            deliveryType = 'manual';
          }
          if (!/^Category\s*:/im.test(block)) {
            if (name.toLowerCase().includes('boost')) category = 'Server Boosts';
            else if (name.toLowerCase().includes('owo')) category = 'Subscriptions & Currency';
            else if (/capcut|netflix|spotify/i.test(name)) category = 'Streaming & Apps';
          }

          return {
            name,
            price,
            description,
            category,
            stockItems: deliveryType === 'automatic' ? stockItemsList : [],
            manualStock: deliveryType === 'manual' ? manualStock : 0,
            deliveryType,
          };
        })
        .filter((p) => p.name && p.price > 0);
    }

    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line) => {
      const [
        name,
        price,
        description = '',
        category = 'Aged Accounts',
        stockRaw = '',
        deliveryRaw = 'automatic',
      ] = line.split('|').map((s) => s.trim());
      const deliveryType = deliveryRaw.toLowerCase() === 'manual' ? 'manual' : 'automatic';
      const stockItemsList =
        deliveryType === 'automatic' && stockRaw
          ? stockRaw
              .split(';')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      const manualStock =
        deliveryType === 'manual' && /^\d+$/.test(stockRaw) ? Math.max(0, Number(stockRaw)) : 0;
      return {
        name,
        price: Number(price),
        description,
        category,
        stockItems: stockItemsList,
        manualStock,
        deliveryType,
      };
    });
  };

  const handleMassImport = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    const parsed = parseMassProductsInput(massText);
    if (parsed.length === 0) {
      setError('No valid products detected. Use pipe format or Product:/Price:/Description:/Stock: blocks.');
      return;
    }

    try {
      const res = await apiRequest<{ createdCount: number; stockAdded: number }>(
        '/api/admin/products/mass',
        {
          method: 'POST',
          token: admin.token,
          body: { products: parsed },
        }
      );
      setMassText('');
      setFeedback(`Mass import complete: ${res.createdCount} product(s), ${res.stockAdded} stock unit(s).`);
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mass import failed.');
    }
  };

  const handleToggleProductActive = async (product: Product) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        token: admin.token,
        body: { active: product.active === 1 ? 0 : 1 },
      });
      loadProducts();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update product.');
    }
  };

  const handleToggleProductDeliveryType = async (product: Product) => {
    clearAlerts();
    const nextType = product.delivery_type === 'manual' ? 'automatic' : 'manual';
    try {
      await apiRequest(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        token: admin.token,
        body: { deliveryType: nextType },
      });
      setFeedback(`Updated #${product.id} delivery type to ${nextType}.`);
      loadProducts();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update delivery type.');
    }
  };

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId) return;
    clearAlerts();
    try {
      const res = await apiRequest<{ added: number }>(
        `/api/admin/products/${selectedProductId}/stock`,
        {
          method: 'POST',
          token: admin.token,
          body: { items: bulkStockInput },
        }
      );
      setBulkStockInput('');
      setFeedback(`Added ${res.added} stock unit(s).`);
      loadStockForProduct(selectedProductId);
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add stock.');
    }
  };

  const handleUpdateManualStock = async (mode: 'set' | 'add', overrideQty?: number) => {
    if (!selectedProductId) return;
    clearAlerts();
    const quantity = overrideQty !== undefined ? overrideQty : Math.max(0, Math.floor(Number(manualStockQty) || 0));
    try {
      const res = await apiRequest<{ manualStock: number }>(
        `/api/admin/products/${selectedProductId}/stock`,
        {
          method: 'POST',
          token: admin.token,
          body: { quantity, mode },
        }
      );
      setManualStockQty(String(res.manualStock));
      setFeedback(`Manual stock updated to ${res.manualStock} unit(s).`);
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update manual stock.');
    }
  };

  const handleDeleteStockUnit = async (stockId: number) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/stock/${stockId}`, {
        method: 'DELETE',
        token: admin.token,
      });
      loadStockForProduct(selectedProductId);
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove stock item.');
    }
  };

  const handleClearProductStock = async () => {
    if (!selectedProductId) return;
    clearAlerts();
    try {
      const res = await apiRequest<{ removed: number }>(
        `/api/admin/products/${selectedProductId}/stock`,
        {
          method: 'DELETE',
          token: admin.token,
        }
      );
      setFeedback(`Cleared ${res.removed} unallocated stock unit(s).`);
      loadStockForProduct(selectedProductId);
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear stock.');
    }
  };

  const handleApproveOrder = async (orderId: number) => {
    clearAlerts();
    try {
      const res = await apiRequest<{ deliveredCount: number }>(
        `/api/admin/orders/${orderId}/approve`,
        { method: 'POST', token: admin.token }
      );
      setFeedback(`Order #${orderId} approved (${res.deliveredCount} stock unit(s) delivered).`);
      loadOrders();
      loadProducts();
      loadOverview();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve order.');
    }
  };

  const handleRejectOrder = async (orderId: number) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/orders/${orderId}/reject`, {
        method: 'POST',
        token: admin.token,
      });
      setFeedback(`Order #${orderId} rejected.`);
      loadOrders();
      loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject order.');
    }
  };

  const handleRespondEnquiry = async (enquiryId: number) => {
    const offer = (offerInputs[enquiryId] || '').trim();
    if (!offer) return;
    clearAlerts();
    try {
      await apiRequest(`/api/admin/enquiries/${enquiryId}/respond`, {
        method: 'POST',
        token: admin.token,
        body: { staffOffer: offer, status: 'offer_sent' },
      });
      setFeedback(`Offer sent & logged to Discord for Enquiry #${enquiryId}.`);
      loadEnquiries();
      loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save enquiry offer.');
    }
  };

  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    try {
      if (editingVoucherCode) {
        await apiRequest(`/api/admin/discounts/${encodeURIComponent(editingVoucherCode)}`, {
          method: 'PATCH',
          token: admin.token,
          body: {
            newCode: discCode,
            percent: Number(discPercent),
            maxUses: Number(discMaxUses),
            active: discActive ? 1 : 0,
            resetUses: discResetUses,
          },
        });
        setFeedback(`Voucher ${discCode.trim().toUpperCase()} updated.`);
      } else {
        await apiRequest('/api/admin/discounts', {
          method: 'POST',
          token: admin.token,
          body: {
            code: discCode,
            percent: Number(discPercent),
            maxUses: Number(discMaxUses),
          },
        });
        setFeedback(`Voucher ${discCode.trim().toUpperCase()} created.`);
      }
      setEditingVoucherCode(null);
      setDiscCode('');
      setDiscPercent('10');
      setDiscMaxUses('0');
      setDiscActive(true);
      setDiscResetUses(false);
      loadDiscounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save voucher.');
    }
  };

  const handleStartEditDiscount = (d: DiscountCode) => {
    clearAlerts();
    setEditingVoucherCode(d.code);
    setDiscCode(d.code);
    setDiscPercent(String(d.percent));
    setDiscMaxUses(String(d.max_uses));
    setDiscActive(d.active === 1);
    setDiscResetUses(false);
  };

  const handleCancelEditDiscount = () => {
    setEditingVoucherCode(null);
    setDiscCode('');
    setDiscPercent('10');
    setDiscMaxUses('0');
    setDiscActive(true);
    setDiscResetUses(false);
  };

  const handleToggleDiscountActive = async (d: DiscountCode) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/discounts/${encodeURIComponent(d.code)}`, {
        method: 'PATCH',
        token: admin.token,
        body: { active: d.active === 1 ? 0 : 1 },
      });
      setFeedback(`Voucher ${d.code} ${d.active === 1 ? 'paused' : 'activated'}.`);
      loadDiscounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update voucher.');
    }
  };

  const handleDeleteDiscount = async (code: string) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/discounts/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        token: admin.token,
      });
      if (editingVoucherCode === code) {
        handleCancelEditDiscount();
      }
      setFeedback(`Voucher ${code} deleted.`);
      loadDiscounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete voucher.');
    }
  };

  const handleProvisionMember = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        token: admin.token,
        body: {
          username: newMemberUser,
          password: newMemberPass,
          discordUserId: newMemberDiscordId,
        },
      });
      setNewMemberUser('');
      setNewMemberPass('');
      setNewMemberDiscordId('');
      setFeedback('Verified member created.');
      loadUsers();
      loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create member.');
    }
  };

  const handleToggleUser = async (user: VerifiedMember) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        token: admin.token,
        body: { verified: user.verified !== 1 },
      });
      loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    try {
      await apiRequest('/api/admin/admins', {
        method: 'POST',
        token: admin.token,
        body: {
          username: newAdminUser,
          password: newAdminPass,
          permissions: newAdminPerms,
        },
      });
      setNewAdminUser('');
      setNewAdminPass('');
      setFeedback(`Sub-admin ${newAdminUser} created.`);
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create admin.');
    }
  };

  const handleToggleAdminActive = async (target: AdminAccount) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/admins/${target.id}`, {
        method: 'PATCH',
        token: admin.token,
        body: { active: target.active !== 1 },
      });
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update admin.');
    }
  };

  const handleDeleteAdmin = async (targetId: number) => {
    clearAlerts();
    try {
      await apiRequest(`/api/admin/admins/${targetId}`, {
        method: 'DELETE',
        token: admin.token,
      });
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete admin.');
    }
  };

  const handleUploadNewProductImage = async (file: File | undefined) => {
    if (!file) return;
    clearAlerts();
    setUploadingImage(true);
    try {
      const url = await uploadImageFile(file);
      setProdImage(url);
      setFeedback('Product image uploaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload product image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleUpdateRowProductImage = async (productId: number, file: File | undefined) => {
    if (!file) return;
    clearAlerts();
    setUploadingImage(true);
    try {
      const url = await uploadImageFile(file);
      await apiRequest(`/api/admin/products/${productId}`, {
        method: 'PATCH',
        token: admin.token,
        body: { imageUrl: url },
      });
      setFeedback(`Updated image for product #${productId}.`);
      loadProducts();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update product image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleUploadLogoFile = async (file: File | undefined) => {
    if (!file) return;
    clearAlerts();
    setUploadingImage(true);
    try {
      const url = await uploadImageFile(file);
      setBrandLogoUrl(url);
      setFeedback('Shop logo uploaded — click Save Shop Settings to publish.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload shop logo.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveShopSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    try {
      await apiRequest('/api/admin/shop-settings', {
        method: 'PATCH',
        token: admin.token,
        body: {
          shopName: brandName,
          logoUrl: brandLogoUrl,
          currency: brandCurrency,
          paymentInstructions: brandInstructions,
          ownerDiscordId: brandOwnerId,
          ltcAddress: brandLtc.trim(),
          btcAddress: brandBtc.trim(),
          ethAddress: brandEth.trim(),
          solAddress: brandSol.trim(),
        },
      });
      setFeedback('Shop settings and crypto wallet addresses saved.');
      onCatalogueChanged();
      loadEnvConfig();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save shop settings.');
    }
  };

  const handleGenerateManualReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    const parsedItems = rcpItemsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [namePart, qtyPart = '1', pricePart = '0'] = line.split('|').map((s) => s.trim());
        const quantity = Math.max(1, Math.floor(Number(qtyPart) || 1));
        const unit_price = Math.max(0, Number(pricePart) || 0);
        return { product_name: namePart || 'Item', quantity, unit_price };
      });

    if (parsedItems.length === 0) {
      setError('Enter at least one line item in Name | Qty | UnitPrice format.');
      return;
    }

    const subtotal = parsedItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
    const discAmt = Math.max(0, Number(rcpDiscountAmount) || 0);
    const total = Math.max(0, subtotal - discAmt);

    setGeneratingReceipt(true);
    try {
      const dataUrl = await renderReceiptPng({
        shopName: shopInfo.shopName,
        logoUrl: shopInfo.logoUrl,
        currency: shopInfo.currency,
        invoiceNumber: `INV-MAN-${Date.now().toString().slice(-6)}`,
        customer: rcpCustomer.trim() || 'Walk-In Customer',
        orderType: rcpOrderType,
        status: rcpStatus,
        paidMark: rcpPaidMark,
        paymentMethod: rcpPaymentMethod,
        paymentRef: rcpPaymentRef.trim() || 'Manual Staff Issue',
        createdAt: new Date().toISOString(),
        items: parsedItems,
        discountCode: rcpDiscountCode.trim().toUpperCase(),
        discountAmount: discAmt,
        total,
        notes: rcpNotes.trim(),
      });
      setRcpPreviewUrl(dataUrl);
      setFeedback('Manual receipt PNG generated.');
    } catch {
      setError('Failed to render receipt PNG.');
    } finally {
      setGeneratingReceipt(false);
    }
  };

  const handleCreateBackup = async () => {
    clearAlerts();
    setCreatingBackup(true);
    try {
      const res = await apiRequest<{ backups: BackupFileRecord[] }>('/api/admin/backups', {
        method: 'POST',
        token: admin.token,
      });
      setBackups(res.backups);
      setFeedback('Atomic SQLite + sanitized JSON backup created.');
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create backup.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestoreBackupJson = async (file: File | undefined) => {
    if (!file) return;
    clearAlerts();
    setRestoringBackup(true);
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text);
      const res = await apiRequest<{
        ok: boolean;
        restored: { products: number; stockItems: number; orders: number; discounts: number };
      }>('/api/admin/backups/restore', {
        method: 'POST',
        token: admin.token,
        body: { snapshot },
      });
      setFeedback(
        `Backup restored: ${res.restored.products} products, ${res.restored.stockItems} stock units, ${res.restored.discounts} vouchers, ${res.restored.orders} orders.`
      );
      loadOverview();
      loadProducts();
      loadOrders();
      loadDiscounts();
      loadUsers();
      loadBackups();
      loadEnvConfig();
      onCatalogueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore JSON backup.');
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    clearAlerts();
    try {
      const response = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}/download`, {
        headers: { Authorization: `Bearer ${admin.token}` },
      });
      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to download backup.');
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    clearAlerts();
    try {
      const res = await apiRequest<{ backups: BackupFileRecord[] }>(
        `/api/admin/backups/${encodeURIComponent(filename)}`,
        { method: 'DELETE', token: admin.token }
      );
      setBackups(res.backups);
      setFeedback(`Deleted backup ${filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete backup.');
    }
  };

  const handleSaveEnvConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!envConfig) return;
    clearAlerts();
    setSavingEnvConfig(true);
    try {
      const res = await apiRequest<{ config: EnvConfigState; lockdownUpdatedChannels?: number }>(
        '/api/admin/env-config',
        {
          method: 'PATCH',
          token: admin.token,
          body: {
            shopName: envConfig.shopName,
            currency: envConfig.currency,
            paymentInstructions: envConfig.paymentInstructions,
            ownerDiscordId: envConfig.ownerDiscordId,
            ltcAddress: envConfig.ltcAddress,
            btcAddress: envConfig.btcAddress,
            ethAddress: envConfig.ethAddress,
            solAddress: envConfig.solAddress,
            stripePublishableKey: envConfig.stripePublishableKey,
            stripeCurrency: envConfig.stripeCurrency,
            ...(envStripeSecret.trim() ? { stripeSecretKey: envStripeSecret.trim() } : {}),
            ...(envStripeWebhook.trim() ? { stripeWebhookSecret: envStripeWebhook.trim() } : {}),
            ...(clearStripeSecret ? { clearStripeSecretKey: true } : {}),
            ...(clearStripeWebhook ? { clearStripeWebhookSecret: true } : {}),
            guildId: envConfig.guildId,
            staffRoleId: envConfig.staffRoleId,
            verifiedRoleId: envConfig.verifiedRoleId,
            unverifiedRoleId: envConfig.unverifiedRoleId,
            verifyChannelId: envConfig.verifyChannelId,
            orderCategoryId: envConfig.orderCategoryId,
            logChannelId: envConfig.logChannelId,
            ...(envTokenInput.trim() ? { discordToken: envTokenInput.trim() } : {}),
          },
        }
      );
      setEnvConfig((prev) => ({ ...(prev || res.config), ...res.config }));
      setEnvTokenInput('');
      setEnvStripeSecret('');
      setEnvStripeWebhook('');
      setClearStripeSecret(false);
      setClearStripeWebhook(false);
      setFeedback(
        res.lockdownUpdatedChannels
          ? `Saved config and hid non-verify channels on Unverified Role (${res.lockdownUpdatedChannels} channel(s) updated).`
          : 'Environment settings, crypto wallets, Stripe keys & Discord configuration saved.'
      );
      onCatalogueChanged();
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update environment config.');
    } finally {
      setSavingEnvConfig(false);
    }
  };

  const handleLockUnverifiedChannels = async () => {
    clearAlerts();
    try {
      const res = await apiRequest<{ ok: boolean; updatedChannels: number }>(
        '/api/admin/discord/lock-unverified',
        { method: 'POST', token: admin.token }
      );
      setFeedback(
        `Applied channel lockdown for Unverified Role across ${res.updatedChannels} Discord channel(s).`
      );
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply unverified channel lockdown.');
    }
  };

  const handleRestartBotWorker = async () => {
    clearAlerts();
    try {
      const res = await apiRequest<{ botRestartRequestedAt: string }>('/api/admin/bot/restart', {
        method: 'POST',
        token: admin.token,
      });
      setEnvConfig((prev) =>
        prev ? { ...prev, botRestartRequestedAt: res.botRestartRequestedAt } : prev
      );
      setFeedback('Discord bot restart queued — main.py supervisor will reload bot/main.py automatically.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue bot restart.');
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (nextPass !== confirmPass) {
      setError('New password and confirmation do not match.');
      return;
    }
    try {
      await apiRequest('/api/admin/change-password', {
        method: 'POST',
        token: admin.token,
        body: { currentPassword: currPass, newPassword: nextPass },
      });
      setCurrPass('');
      setNextPass('');
      setConfirmPass('');
      setFeedback('Admin password updated and other sessions revoked.');
      loadAdminsAndLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update admin password.');
    }
  };

  const handleRotateSessionSecret = async () => {
    clearAlerts();
    try {
      const res = await apiRequest<{ ok: boolean; newToken: string }>(
        '/api/admin/rotate-session-secret',
        { method: 'POST', token: admin.token }
      );
      if (res.newToken && onAdminTokenRotated) {
        onAdminTokenRotated(res.newToken);
      }
      setFeedback('Session signing key rotated cleanly; all other sessions invalidated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate session secret.');
    }
  };

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    { id: 'overview', label: 'Overview & Revenue', icon: <BarChart3 className="h-4 w-4" />, visible: true },
    {
      id: 'products',
      label: 'Products & Mass Import',
      icon: <PackagePlus className="h-4 w-4" />,
      visible: hasPerm('manage_products'),
    },
    { id: 'stock', label: 'Stock Manager', icon: <Boxes className="h-4 w-4" />, visible: hasPerm('manage_stock') },
    { id: 'orders', label: 'Orders & Tickets', icon: <Receipt className="h-4 w-4" />, visible: hasPerm('manage_orders') },
    { id: 'enquiries', label: 'Enquiries Desk', icon: <Search className="h-4 w-4" />, visible: hasPerm('manage_orders') },
    { id: 'discounts', label: 'Discount Vouchers', icon: <Tag className="h-4 w-4" />, visible: hasPerm('manage_products') },
    { id: 'branding', label: 'Shop Logo & Settings', icon: <Store className="h-4 w-4" />, visible: hasPerm('manage_products') },
    { id: 'receipts', label: 'Manual Receipt Maker', icon: <FileImage className="h-4 w-4" />, visible: hasPerm('manage_orders') },
    { id: 'users', label: 'Verified Members', icon: <UserPlus className="h-4 w-4" />, visible: hasPerm('manage_users') },
    { id: 'admins', label: 'Admins & Audit', icon: <Shield className="h-4 w-4" />, visible: hasPerm('manage_admins') },
    { id: 'backups', label: 'Database Backups', icon: <DatabaseBackup className="h-4 w-4" />, visible: admin.isSuperAdmin },
    { id: 'envconfig', label: 'Bot & Env Config', icon: <Settings2 className="h-4 w-4" />, visible: admin.isSuperAdmin },
  ];

  return (
    <div className="mx-auto max-w-7xl px-6 py-8">
      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Sidebar Navigation (240px equivalent) */}
        <aside className="lg:col-span-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4 space-y-4">
          <div className="border-b border-white/[0.06] pb-3 px-2">
            <p className="text-xs text-slate-400">
              {admin.isSuperAdmin ? 'Main Admin' : 'Sub-Admin'}
            </p>
            <p className="font-display text-base font-semibold text-white truncate">
              {admin.username}
            </p>
          </div>

          <nav className="space-y-1">
            {navItems
              .filter((item) => item.visible)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    clearAlerts();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded px-3 py-2 text-xs transition-colors cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#FAFAFA] text-[#09090B] font-bold'
                      : 'text-zinc-400 font-medium hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
          </nav>
        </aside>

        {/* Main Workspace */}
        <div className="lg:col-span-9 space-y-6">
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}
          {feedback && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
              {feedback}
            </div>
          )}

          {/* OVERVIEW & REVENUE */}
          {tab === 'overview' && overview && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-5">
                  <p className="text-xs text-slate-400">Active Products</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-semibold text-white">
                    {overview.counts.productCount}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-5">
                  <p className="text-xs text-slate-400">Available Stock</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-semibold text-white">
                    {overview.counts.stockCount}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-5">
                  <p className="text-xs text-slate-400">Pending Orders</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-semibold text-white">
                    {overview.counts.pendingOrders}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-5">
                  <p className="text-xs text-slate-400">Verified Members</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-semibold text-white">
                    {overview.counts.verifiedUsers}
                  </p>
                </div>
              </div>

              {overview.revenue ? (
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-white">
                        Revenue & Sales Performance
                      </h2>
                      <p className="text-xs text-slate-400">
                        Calculated strictly from completed orders
                      </p>
                    </div>
                    <div className="flex items-center gap-8">
                      <div>
                        <p className="text-xs text-slate-400">Total Revenue</p>
                        <p className="font-mono-tabular text-xl font-bold text-emerald-400">
                          {shopInfo.currency}
                          {overview.revenue.totalRevenue.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-400">Completed</p>
                        <p className="font-mono-tabular text-xl font-bold text-white">
                          {overview.revenue.completedOrders}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-400">Average Order</p>
                        <p className="font-mono-tabular text-xl font-bold text-white">
                          {shopInfo.currency}
                          {overview.revenue.avgOrderValue.toFixed(2)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-slate-300">Top Selling Products</h3>
                    {overview.revenue.topProducts.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-400">No completed sales recorded yet.</p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-white/[0.06] text-slate-400">
                            <tr>
                              <th className="py-2 font-medium">Product</th>
                              <th className="py-2 text-right font-medium">Units Sold</th>
                              <th className="py-2 text-right font-medium">Revenue</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {overview.revenue.topProducts.map((tp) => (
                              <tr key={tp.product_name}>
                                <td className="py-2.5 text-white">{tp.product_name}</td>
                                <td className="py-2.5 text-right font-mono-tabular text-slate-300">
                                  {tp.units_sold}
                                </td>
                                <td className="py-2.5 text-right font-mono-tabular text-white">
                                  {shopInfo.currency}
                                  {Number(tp.revenue).toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 text-sm text-slate-400">
                  Revenue analytics require the <span className="text-white">view_revenue</span> permission.
                </div>
              )}
            </div>
          )}

          {/* PRODUCTS & MASS IMPORT */}
          {tab === 'products' && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-2">
                <form
                  onSubmit={handleAddProduct}
                  className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
                >
                  <h2 className="font-display text-base font-semibold text-white">Add Single Product</h2>
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="Product Name"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      required
                      step="0.01"
                      min="0.01"
                      value={prodPrice}
                      onChange={(e) => setProdPrice(e.target.value)}
                      placeholder="Price"
                      className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={prodCategory}
                      onChange={(e) => setProdCategory(e.target.value)}
                      placeholder="Category"
                      className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div className={prodDeliveryType === 'manual' ? 'grid grid-cols-2 gap-3' : ''}>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Delivery Type
                      </label>
                      <select
                        value={prodDeliveryType}
                        onChange={(e) =>
                          setProdDeliveryType(e.target.value === 'manual' ? 'manual' : 'automatic')
                        }
                        className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="automatic">Automatic (Sends uploaded stock)</option>
                        <option value="manual">Manual (Buyer DMs Owner w/ Invoice)</option>
                      </select>
                    </div>
                    {prodDeliveryType === 'manual' && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">
                          Initial Stock Qty
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="1000000"
                          step="1"
                          value={prodManualStock}
                          onChange={(e) => setProdManualStock(e.target.value)}
                          placeholder="e.g. 2"
                          className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={prodImage}
                        onChange={(e) => setProdImage(e.target.value)}
                        placeholder="Image URL or upload file below"
                        className="flex-1 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer shrink-0">
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{uploadingImage ? 'Uploading...' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploadingImage}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            handleUploadNewProductImage(f);
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {prodImage && (
                      <div className="overflow-hidden rounded-lg border border-white/10 bg-[#09090B] aspect-[4/3] max-h-36">
                        <img
                          src={prodImage}
                          alt="Product preview"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder="Description"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                  >
                    Create Product
                  </button>
                </form>

                <form
                  onSubmit={handleMassImport}
                  className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">
                        Mass Product Importer
                      </h2>
                      <p className="mt-1 text-xs text-slate-400">
                        Supports pipe lines OR{' '}
                        <span className="font-mono-tabular text-slate-300">
                          Product: / Price: / Description: / Stock:
                        </span>{' '}
                        text blocks.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer shrink-0">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Load .txt File</span>
                      <input
                        type="file"
                        accept=".txt,text/plain"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          const reader = new FileReader();
                          reader.onload = () => setMassText(String(reader.result || ''));
                          reader.readAsText(f);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={8}
                    required
                    value={massText}
                    onChange={(e) => setMassText(e.target.value)}
                    placeholder={
                      'Product: CapCut Pro Lifetime\nPrice: 0.55\nDescription: CapCut Pro access...\nStock: 0\n\n— OR pipe format —\n2020 Aged Account | 0.65 | Full Email Access | Aged Accounts | mail1:pass1;mail2:pass2 | automatic'
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                  >
                    Import Mass Products
                  </button>
                </form>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6">
                <h2 className="font-display text-base font-semibold text-white">Catalogue Inventory</h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.06] text-slate-400">
                      <tr>
                        <th className="py-2 font-medium">ID</th>
                        <th className="py-2 font-medium">Image</th>
                        <th className="py-2 font-medium">Name</th>
                        <th className="py-2 text-right font-medium">Price</th>
                        <th className="py-2 text-right font-medium">Stock</th>
                        <th className="py-2 text-right font-medium">Delivery</th>
                        <th className="py-2 text-right font-medium">Visibility</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {products.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 font-mono-tabular text-slate-400">#{p.id}</td>
                          <td className="py-2.5">
                            <div className="flex items-center gap-2">
                              {p.image_url ? (
                                <img
                                  src={p.image_url}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="h-8 w-10 rounded object-cover border border-white/10"
                                />
                              ) : (
                                <div className="h-8 w-10 rounded border border-white/10 bg-[#09090B]" />
                              )}
                              <label className="rounded border border-white/15 bg-[#09090B] px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer">
                                Change
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  disabled={uploadingImage}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    handleUpdateRowProductImage(p.id, f);
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </td>
                          <td className="py-2.5 font-medium text-white">{p.name}</td>
                          <td className="py-2.5 text-right font-mono-tabular text-slate-200">
                            {shopInfo.currency}
                            {p.price.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right font-mono-tabular text-slate-200">
                            {p.stock_count}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleProductDeliveryType(p)}
                              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                                p.delivery_type === 'manual'
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                  : 'border-white/15 bg-[#09090B] text-slate-200 hover:text-white'
                              }`}
                            >
                              {p.delivery_type === 'manual' ? 'Manual' : 'Automatic'}
                            </button>
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleProductActive(p)}
                              className="rounded-md border border-white/15 bg-[#09090B] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white cursor-pointer"
                            >
                              {p.active === 1 ? 'Hide' : 'Restore'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STOCK MANAGER */}
          {tab === 'stock' && (() => {
            const selectedProduct = products.find((p) => p.id === selectedProductId);
            const isManualStockProduct = selectedProduct?.delivery_type === 'manual';
            return (
            <div className="space-y-6">
              <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2 className="font-display text-base font-semibold text-white">
                    {isManualStockProduct ? 'Manage Manual Stock Quantity' : 'Manage Digital Stock'}
                  </h2>
                  <select
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(Number(e.target.value))}
                    className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.id} · {p.name} ({p.stock_count} in stock ·{' '}
                        {p.delivery_type === 'manual' ? 'Manual' : 'Auto'})
                      </option>
                    ))}
                  </select>
                </div>

                {isManualStockProduct ? (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-4 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-xs font-medium text-amber-200">
                          Numeric Stock Mode (No ID/Password lines needed)
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Customers can order up to this quantity (e.g. stock 2 of OwO 1M = max 2M).
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-slate-400">Available Stock</p>
                        <p className="font-mono-tabular text-2xl font-bold text-white">
                          {selectedProduct.stock_count}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1.5">
                          Stock Number
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="1000000"
                          step="1"
                          value={manualStockQty}
                          onChange={(e) => setManualStockQty(e.target.value)}
                          placeholder="e.g. 2"
                          className="w-36 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-sm font-semibold text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpdateManualStock('set')}
                        className="rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                      >
                        Set Exact Stock
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateManualStock('add')}
                        className="rounded-lg border border-white/15 bg-[#09090B] px-4 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer"
                      >
                        + Add to Current
                      </button>
                      {selectedProduct.stock_count > 0 && (
                        <button
                          type="button"
                          onClick={handleClearProductStock}
                          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                        >
                          Reset to 0
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <form onSubmit={handleAddStock} className="space-y-3">
                      <label className="block text-xs font-medium text-slate-300">
                        Add Stock Units (one item per line)
                      </label>
                      <textarea
                        rows={5}
                        required
                        value={bulkStockInput}
                        onChange={(e) => setBulkStockInput(e.target.value)}
                        placeholder={'email1@firstmail.ltd:pass123:token...\nemail2@firstmail.ltd:pass456:token...'}
                        className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="submit"
                          className="rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                        >
                          Add Stock Lines
                        </button>
                        {stockItems.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearProductStock}
                            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            Clear All Unallocated Stock ({stockItems.length})
                          </button>
                        )}
                      </div>
                    </form>

                    <div className="border-t border-white/[0.06] pt-4">
                      <h3 className="text-xs font-semibold text-slate-300">
                        Available Stock Units ({stockItems.length})
                      </h3>
                      <div className="mt-3 max-h-72 divide-y divide-white/[0.06] overflow-y-auto">
                        {stockItems.length === 0 ? (
                          <p className="py-4 text-xs text-slate-400">No unallocated stock for this product.</p>
                        ) : (
                          stockItems.map((unit) => (
                            <div key={unit.id} className="flex items-center justify-between gap-4 py-2.5">
                              <div className="min-w-0">
                                <p className="truncate font-mono-tabular text-xs text-slate-200">
                                  #{unit.id} · {unit.item}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteStockUnit(unit.id)}
                                className="shrink-0 text-slate-500 hover:text-red-400 cursor-pointer"
                                title="Remove stock unit"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
            );
          })()}

          {/* ORDERS & TICKETS */}
          {tab === 'orders' && (
            <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-white">
                Orders & Manual Tickets
              </h2>
              <div className="divide-y divide-white/[0.06]">
                {orders.length === 0 ? (
                  <p className="py-6 text-sm text-slate-400">No orders recorded yet.</p>
                ) : (
                  orders.map((order) => (
                    <div key={order.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="font-mono-tabular text-sm font-semibold text-white">
                            #{order.id} · {order.customer_username || 'Discord User'} ·{' '}
                            {order.order_type}
                          </p>
                          <p className="text-xs text-zinc-400">
                            Status: <span className="text-zinc-200">{order.status}</span> · Method:{' '}
                            <span className="font-mono-tabular text-amber-400">
                              {formatPaymentMethodLabel(order.payment_method)}
                            </span>{' '}
                            · Ref:{' '}
                            <span className="font-mono-tabular">
                              {order.payment_reference || 'None'}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-sm font-semibold text-white mr-2">
                            {shopInfo.currency}
                            {order.total.toFixed(2)}
                          </span>
                          {['awaiting_payment', 'payment_submitted', 'ticket_open'].includes(
                            order.status
                          ) && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApproveOrder(order.id)}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                              >
                                Approve & Deliver
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectOrder(order.id)}
                                className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-slate-400">
                        {order.items.map((it, i) => (
                          <span key={i} className="mr-4">
                            {it.product_name} × {it.quantity}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ENQUIRIES DESK */}
          {tab === 'enquiries' && (
            <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-white">
                Customer Search Enquiries
              </h2>
              <div className="divide-y divide-white/[0.06]">
                {enquiries.length === 0 ? (
                  <p className="py-6 text-sm text-slate-400">No search enquiries submitted yet.</p>
                ) : (
                  enquiries.map((enq) => (
                    <div key={enq.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-white">
                            #{enq.id} · {enq.customer_username} requested "{enq.query_product}"
                          </p>
                          <p className="text-xs text-slate-400">
                            Target Budget:{' '}
                            <span className="font-mono-tabular text-white">
                              {shopInfo.currency}
                              {enq.target_price.toFixed(2)}
                            </span>{' '}
                            · Status: {enq.status}
                            {enq.matched_product_name
                              ? ` · Match: ${enq.matched_product_name}`
                              : ''}
                          </p>
                          {enq.notes && (
                            <p className="mt-1 text-xs text-slate-300">Notes: {enq.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={offerInputs[enq.id] ?? enq.staff_offer ?? ''}
                          onChange={(e) =>
                            setOfferInputs((prev) => ({ ...prev, [enq.id]: e.target.value }))
                          }
                          placeholder="Enter staff offer / DM deal summary..."
                          className="flex-1 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRespondEnquiry(enq.id)}
                          className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                        >
                          Save Offer
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* DISCOUNT VOUCHERS */}
          {tab === 'discounts' && (
            <div className="grid gap-6 lg:grid-cols-12 items-start">
              <form
                onSubmit={handleSaveDiscount}
                className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-white">
                    {editingVoucherCode ? `Edit Voucher (${editingVoucherCode})` : 'Create Discount Voucher'}
                  </h2>
                  {editingVoucherCode && (
                    <button
                      type="button"
                      onClick={handleCancelEditDiscount}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <div>
                  <label className="text-[11px] text-slate-400">Voucher Code</label>
                  <input
                    type="text"
                    required
                    value={discCode}
                    onChange={(e) => setDiscCode(e.target.value)}
                    placeholder="Enter voucher code"
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white uppercase placeholder:normal-case placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400">Percent (1–90)</label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      required
                      value={discPercent}
                      onChange={(e) => setDiscPercent(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">Max Uses (0 = unlimited)</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={discMaxUses}
                      onChange={(e) => setDiscMaxUses(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                {editingVoucherCode && (
                  <div className="space-y-2 pt-1 border-t border-white/[0.06]">
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={discActive}
                        onChange={(e) => setDiscActive(e.target.checked)}
                        className="accent-blue-600"
                      />
                      <span>Voucher is active</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={discResetUses}
                        onChange={(e) => setDiscResetUses(e.target.checked)}
                        className="accent-blue-600"
                      />
                      <span>Reset usage counter to 0</span>
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                >
                  {editingVoucherCode ? 'Save Voucher Changes' : 'Create Voucher'}
                </button>
              </form>

              <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4">
                <h2 className="font-display text-base font-semibold text-white">All Vouchers</h2>
                <div className="divide-y divide-white/[0.06]">
                  {discounts.length === 0 ? (
                    <p className="py-4 text-xs text-slate-400">No discount vouchers created yet.</p>
                  ) : (
                    discounts.map((d) => (
                      <div key={d.code} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                        <div>
                          <span className="font-mono-tabular font-semibold text-white">
                            {d.code}
                          </span>
                          <span className="ml-2 text-slate-400">
                            {d.percent}% off · uses {d.uses}/{d.max_uses || '∞'} ·{' '}
                            <span className={d.active === 1 ? 'text-emerald-400' : 'text-amber-400'}>
                              {d.active === 1 ? 'Active' : 'Paused'}
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleStartEditDiscount(d)}
                            className="rounded-md border border-white/15 bg-[#09090B] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleDiscountActive(d)}
                            className="rounded-md border border-white/15 bg-[#09090B] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer"
                          >
                            {d.active === 1 ? 'Pause' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDiscount(d.code)}
                            className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SHOP LOGO & SETTINGS */}
          {tab === 'branding' && (
            <form
              onSubmit={handleSaveShopSettings}
              className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-5"
            >
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Shop Logo & Storefront Branding
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Displayed in the website navigation bar and embedded onto every generated PNG receipt.
                </p>
              </div>

              <div className="grid gap-6 md:grid-cols-12 items-start">
                <div className="md:col-span-4 space-y-3">
                  <div className="flex h-36 w-36 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#09090B]">
                    {brandLogoUrl ? (
                      <img
                        src={brandLogoUrl}
                        alt="Shop Logo"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Store className="h-10 w-10 text-slate-600" />
                    )}
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{uploadingImage ? 'Uploading...' : 'Upload Shop Logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingImage}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleUploadLogoFile(f);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="md:col-span-8 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-medium text-slate-300">Shop Name</label>
                      <input
                        type="text"
                        required
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-300">Currency</label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={brandCurrency}
                        onChange={(e) => setBrandCurrency(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">Logo Image URL</label>
                    <input
                      type="text"
                      value={brandLogoUrl}
                      onChange={(e) => setBrandLogoUrl(e.target.value)}
                      placeholder="/uploads/... or https://..."
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">
                      Owner Discord ID (for Manual Delivery Invoices)
                    </label>
                    <input
                      type="text"
                      value={brandOwnerId}
                      onChange={(e) => setBrandOwnerId(e.target.value)}
                      placeholder="e.g. 123456789012345678 or @owner"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">
                      Customer Payment Instructions
                    </label>
                    <textarea
                      rows={3}
                      value={brandInstructions}
                      onChange={(e) => setBrandInstructions(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 border-t border-white/[0.06] pt-4">
                    <div>
                      <label className="text-xs font-medium text-slate-300">Litecoin (LTC) Address</label>
                      <input
                        type="text"
                        value={brandLtc}
                        onChange={(e) => setBrandLtc(e.target.value)}
                        placeholder="LTC wallet address (synced with .env)"
                        className="mt-1 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-300">Bitcoin (BTC) Address</label>
                      <input
                        type="text"
                        value={brandBtc}
                        onChange={(e) => setBrandBtc(e.target.value)}
                        placeholder="BTC wallet address (synced with .env)"
                        className="mt-1 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-300">Ethereum (ETH) Address</label>
                      <input
                        type="text"
                        value={brandEth}
                        onChange={(e) => setBrandEth(e.target.value)}
                        placeholder="ETH wallet address (synced with .env)"
                        className="mt-1 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-300">Solana (SOL) Address</label>
                      <input
                        type="text"
                        value={brandSol}
                        onChange={(e) => setBrandSol(e.target.value)}
                        placeholder="SOL wallet address (synced with .env)"
                        className="mt-1 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                  >
                    Save Shop Settings
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* MANUAL RECEIPT PNG MAKER */}
          {tab === 'receipts' && (
            <div className="grid gap-6 lg:grid-cols-12 items-start">
              <form
                onSubmit={handleGenerateManualReceipt}
                className="lg:col-span-6 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
              >
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Manual Receipt PNG Maker
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Generate an official store receipt image with a PAID or UNPAID stamp mark.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={rcpCustomer}
                    onChange={(e) => setRcpCustomer(e.target.value)}
                    placeholder="Customer Discord Username"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                  <select
                    value={rcpStatus}
                    onChange={(e) => setRcpStatus(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="completed">completed</option>
                    <option value="ticket_open">ticket_open</option>
                    <option value="awaiting_payment">awaiting_payment</option>
                  </select>
                  <select
                    value={rcpPaidMark}
                    onChange={(e) =>
                      setRcpPaidMark(e.target.value === 'UNPAID' ? 'UNPAID' : 'PAID')
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs font-semibold text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="PAID">STAMP: PAID</option>
                    <option value="UNPAID">STAMP: UNPAID</option>
                  </select>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <select
                    value={rcpOrderType}
                    onChange={(e) => setRcpOrderType(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="manual_ticket">manual_ticket</option>
                    <option value="auto_buy">auto_buy</option>
                    <option value="enquiry_deal">enquiry_deal</option>
                  </select>
                  <select
                    value={rcpPaymentMethod}
                    onChange={(e) => setRcpPaymentMethod(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-amber-400 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="LTC">Litecoin (LTC)</option>
                    <option value="BTC">Bitcoin (BTC)</option>
                    <option value="ETH">Ethereum (ETH)</option>
                    <option value="SOL">Solana (SOL)</option>
                    <option value="STRIPE">Stripe Card (STRIPE)</option>
                    <option value="MANUAL_TICKET">Manual Ticket</option>
                  </select>
                  <input
                    type="text"
                    value={rcpPaymentRef}
                    onChange={(e) => setRcpPaymentRef(e.target.value)}
                    placeholder="Payment Reference / TxID"
                    className="w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300">
                    Line Items (Name | Qty | UnitPrice per line)
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={rcpItemsText}
                    onChange={(e) => setRcpItemsText(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={rcpDiscountCode}
                    onChange={(e) => setRcpDiscountCode(e.target.value)}
                    placeholder="Voucher Code (optional)"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white uppercase focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={rcpDiscountAmount}
                    onChange={(e) => setRcpDiscountAmount(e.target.value)}
                    placeholder="Discount Amount"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <input
                  type="text"
                  value={rcpNotes}
                  onChange={(e) => setRcpNotes(e.target.value)}
                  placeholder="Receipt Notes (optional)"
                  className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={generatingReceipt}
                  className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-60 cursor-pointer"
                >
                  {generatingReceipt ? 'Generating PNG...' : 'Generate Receipt PNG'}
                </button>
              </form>

              <div className="lg:col-span-6 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-white">Receipt Preview</h2>
                  {rcpPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => downloadDataUrl(rcpPreviewUrl, `manual-receipt-${Date.now()}.png`)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PNG</span>
                    </button>
                  )}
                </div>

                {rcpPreviewUrl ? (
                  <img
                    src={rcpPreviewUrl}
                    alt="Generated Receipt Preview"
                    className="w-full rounded-lg border border-white/10"
                  />
                ) : (
                  <div className="flex h-64 items-center justify-center rounded-lg border border-white/10 bg-[#09090B] text-xs text-slate-400">
                    Fill out the receipt details and click Generate Receipt PNG.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VERIFIED MEMBERS */}
          {tab === 'users' && (
            <div className="grid gap-6 lg:grid-cols-12 items-start">
              <form
                onSubmit={handleProvisionMember}
                className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
              >
                <h2 className="font-display text-base font-semibold text-white">
                  Provision Verified Discord User
                </h2>
                <p className="text-xs text-slate-400">
                  Members normally register via Discord #verify. Admins can also manually verify an account here.
                </p>
                <input
                  type="text"
                  required
                  value={newMemberUser}
                  onChange={(e) => setNewMemberUser(e.target.value)}
                  placeholder="Discord Username"
                  className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newMemberPass}
                  onChange={(e) => setNewMemberPass(e.target.value)}
                  placeholder="Initial Password (min 6 chars)"
                  className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={newMemberDiscordId}
                  onChange={(e) => setNewMemberDiscordId(e.target.value)}
                  placeholder="Discord User ID (optional snowflake)"
                  className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                >
                  Create Verified Account
                </button>
              </form>

              <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#111114] p-6">
                <h2 className="font-display text-base font-semibold text-white">
                  Verified Customer Accounts
                </h2>
                <div className="mt-4 divide-y divide-white/[0.06]">
                  {users.length === 0 ? (
                    <p className="py-4 text-xs text-slate-400">
                      No verified members yet. Members appear here once verified in #verify or provisioned.
                    </p>
                  ) : (
                    users.map((u) => (
                      <div key={u.id} className="flex items-center justify-between py-3 text-xs">
                        <div>
                          <p className="font-medium text-white">{u.username}</p>
                          <p className="font-mono-tabular text-slate-400">
                            ID: {u.discord_user_id || 'Web Provisioned'} ·{' '}
                            {u.verified === 1 ? 'Verified' : 'Suspended'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleUser(u)}
                          className="rounded-md border border-white/15 bg-[#09090B] px-2.5 py-1 text-[11px] text-slate-200 hover:text-white cursor-pointer"
                        >
                          {u.verified === 1 ? 'Suspend' : 'Restore'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ADMINS & AUDIT */}
          {tab === 'admins' && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12 items-start">
                <form
                  onSubmit={handleCreateAdmin}
                  className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-blue-400" />
                    <h2 className="font-display text-base font-semibold text-white">
                      Add Sub-Admin
                    </h2>
                  </div>
                  <input
                    type="text"
                    required
                    value={newAdminUser}
                    onChange={(e) => setNewAdminUser(e.target.value)}
                    placeholder="Admin Username"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newAdminPass}
                    onChange={(e) => setNewAdminPass(e.target.value)}
                    placeholder="Password (min 8 chars)"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />

                  <div className="space-y-2 pt-1">
                    <p className="text-xs font-medium text-slate-300">Assign Permissions</p>
                    {(Object.keys(PERMISSION_LABELS) as AdminPermission[])
                      .filter((perm) => admin.isSuperAdmin || perm !== 'manage_admins')
                      .map((perm) => (
                        <label
                          key={perm}
                          className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={newAdminPerms.includes(perm)}
                            onChange={(e) => {
                              setNewAdminPerms((prev) =>
                                e.target.checked ? [...prev, perm] : prev.filter((p) => p !== perm)
                              );
                            }}
                            className="mt-0.5 accent-blue-600"
                          />
                          <span>{PERMISSION_LABELS[perm]}</span>
                        </label>
                      ))}
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                  >
                    Create Sub-Admin
                  </button>
                </form>

                <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4">
                  <h2 className="font-display text-base font-semibold text-white">
                    Admin Accounts & Roles
                  </h2>
                  <div className="divide-y divide-white/[0.06]">
                    {admins.map((a) => (
                      <div key={a.id} className="py-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-white">
                              {a.username}{' '}
                              <span className="text-xs font-normal text-slate-400">
                                · {a.isSuperAdmin ? 'Main Admin' : 'Sub-Admin'} ·{' '}
                                {a.active === 1 ? 'Active' : 'Disabled'}
                              </span>
                            </p>
                            <p className="text-xs text-slate-400">
                              Permissions: {a.isSuperAdmin ? 'All' : a.permissions.join(', ') || 'None'}
                            </p>
                          </div>
                          {!a.isSuperAdmin && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleAdminActive(a)}
                                className="rounded-md border border-white/15 bg-[#09090B] px-2.5 py-1 text-[11px] text-slate-200 hover:text-white cursor-pointer"
                              >
                                {a.active === 1 ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAdmin(a.id)}
                                className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] text-red-300 hover:bg-red-500/20 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Security Audit Log */}
              <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6">
                <h2 className="font-display text-base font-semibold text-white">
                  Security Audit Trail
                </h2>
                <div className="mt-4 max-h-72 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.06] text-slate-400">
                      <tr>
                        <th className="py-2 font-medium">Time</th>
                        <th className="py-2 font-medium">Actor</th>
                        <th className="py-2 font-medium">Action</th>
                        <th className="py-2 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 font-mono-tabular text-slate-400 whitespace-nowrap pr-4">
                            {log.created_at.slice(0, 19).replace('T', ' ')}
                          </td>
                          <td className="py-2 text-white whitespace-nowrap pr-4">{log.actor}</td>
                          <td className="py-2 font-mono-tabular text-blue-400 whitespace-nowrap pr-4">
                            {log.action}
                          </td>
                          <td className="py-2 text-slate-300">{log.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* DATABASE BACKUPS (MAIN ADMIN ONLY) */}
          {tab === 'backups' && admin.isSuperAdmin && (
            <div className="space-y-6">
              <div className="rounded-md border border-white/[0.08] bg-[#111114] p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="max-w-xl">
                  <h2 className="font-display text-base font-semibold text-white">
                    Database & Storefront Backups (Main Admin Only)
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Generates an atomic SQLite snapshot and sanitized JSON export, or restore a JSON backup directly. When moving to a host, copy <span className="font-mono-tabular text-amber-400">blank_store.sqlite3</span>, <span className="font-mono-tabular text-amber-400">uploads/</span>, and <span className="font-mono-tabular text-amber-400">.env</span> to keep all products and stock.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer">
                    <DatabaseBackup className="h-4 w-4" />
                    <span>{restoringBackup ? 'Restoring JSON...' : 'Restore JSON Backup'}</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      disabled={restoringBackup}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleRestoreBackupJson(f);
                      }}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={creatingBackup}
                    onClick={handleCreateBackup}
                    className="inline-flex items-center gap-2 rounded-md bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-60 cursor-pointer"
                  >
                    <DatabaseBackup className="h-4 w-4" />
                    <span>{creatingBackup ? 'Creating Snapshot...' : 'Create Backup Now'}</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6">
                <h3 className="font-display text-sm font-semibold text-white">Available Backup Archives</h3>
                {backups.length === 0 ? (
                  <p className="mt-4 text-xs text-slate-400">
                    No backup snapshots created yet. Click Create Backup Now to generate your first archive.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/[0.06] text-slate-400">
                        <tr>
                          <th className="py-2 font-medium">Filename</th>
                          <th className="py-2 font-medium">Format</th>
                          <th className="py-2 text-right font-medium">Size</th>
                          <th className="py-2 font-medium pl-4">Created</th>
                          <th className="py-2 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {backups.map((b) => (
                          <tr key={b.filename}>
                            <td className="py-2.5 font-mono-tabular text-white">{b.filename}</td>
                            <td className="py-2.5 font-mono-tabular uppercase text-blue-400">
                              {b.format}
                            </td>
                            <td className="py-2.5 text-right font-mono-tabular text-slate-300">
                              {(b.sizeBytes / 1024).toFixed(1)} KB
                            </td>
                            <td className="py-2.5 pl-4 font-mono-tabular text-slate-400">
                              {b.createdAt.slice(0, 19).replace('T', ' ')}
                            </td>
                            <td className="py-2.5 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDownloadBackup(b.filename)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>Download</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBackup(b.filename)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] text-red-300 hover:bg-red-500/20 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* BOT & ENV CONFIG + SECRETS (MAIN ADMIN ONLY) */}
          {tab === 'envconfig' && admin.isSuperAdmin && envConfig && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveEnvConfig}
                className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Discord Bot & .env Runtime Configuration
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      Manage all Discord server IDs, shop defaults, and the bot token here — synced with `.env` and SQLite so you never have to edit bot files manually.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRestartBotWorker}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Restart Bot Worker</span>
                  </button>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2 rounded-lg border border-white/10 bg-[#09090B] p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-200">
                        Discord Bot Token (Write-Only)
                      </label>
                      <span
                        className={`font-mono-tabular text-[11px] ${
                          envConfig.botTokenConfigured ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {envConfig.botTokenHint}
                      </span>
                    </div>
                    <input
                      type="password"
                      value={envTokenInput}
                      onChange={(e) => setEnvTokenInput(e.target.value)}
                      placeholder="Paste new Discord bot token to set/rotate (leave blank to keep current)"
                      className="w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">Discord Guild (Server) ID</label>
                    <input
                      type="text"
                      value={envConfig.guildId}
                      onChange={(e) => setEnvConfig({ ...envConfig, guildId: e.target.value })}
                      placeholder="15–22 digit Discord ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">Owner Discord ID</label>
                    <input
                      type="text"
                      value={envConfig.ownerDiscordId}
                      onChange={(e) =>
                        setEnvConfig({ ...envConfig, ownerDiscordId: e.target.value })
                      }
                      placeholder="15–22 digit Discord ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">Staff Role ID</label>
                    <input
                      type="text"
                      value={envConfig.staffRoleId}
                      onChange={(e) => setEnvConfig({ ...envConfig, staffRoleId: e.target.value })}
                      placeholder="15–22 digit Discord Role ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">Verified Role ID</label>
                    <input
                      type="text"
                      value={envConfig.verifiedRoleId}
                      onChange={(e) =>
                        setEnvConfig({ ...envConfig, verifiedRoleId: e.target.value })
                      }
                      placeholder="15–22 digit Discord Role ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">
                      Unverified Role ID (auto-hides all channels except #verify)
                    </label>
                    <input
                      type="text"
                      value={envConfig.unverifiedRoleId}
                      onChange={(e) =>
                        setEnvConfig({ ...envConfig, unverifiedRoleId: e.target.value })
                      }
                      placeholder="15–22 digit Unverified Role ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">Verify Channel ID</label>
                    <input
                      type="text"
                      value={envConfig.verifyChannelId}
                      onChange={(e) =>
                        setEnvConfig({ ...envConfig, verifyChannelId: e.target.value })
                      }
                      placeholder="15–22 digit Channel ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">Order Category ID</label>
                    <input
                      type="text"
                      value={envConfig.orderCategoryId}
                      onChange={(e) =>
                        setEnvConfig({ ...envConfig, orderCategoryId: e.target.value })
                      }
                      placeholder="15–22 digit Category ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300">Log Channel ID</label>
                    <input
                      type="text"
                      value={envConfig.logChannelId}
                      onChange={(e) => setEnvConfig({ ...envConfig, logChannelId: e.target.value })}
                      placeholder="15–22 digit Log Channel ID"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2 grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="text-xs font-medium text-slate-300">Shop Name</label>
                      <input
                        type="text"
                        required
                        value={envConfig.shopName}
                        onChange={(e) => setEnvConfig({ ...envConfig, shopName: e.target.value })}
                        className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-300">Currency</label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={envConfig.currency}
                        onChange={(e) => setEnvConfig({ ...envConfig, currency: e.target.value })}
                        className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 border-t border-white/[0.06] pt-4">
                  <div>
                    <label className="text-xs font-medium text-slate-300">LTC_ADDRESS (Litecoin)</label>
                    <input
                      type="text"
                      value={envConfig.ltcAddress || ''}
                      onChange={(e) => setEnvConfig({ ...envConfig, ltcAddress: e.target.value })}
                      placeholder="Litecoin deposit address"
                      className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">BTC_ADDRESS (Bitcoin)</label>
                    <input
                      type="text"
                      value={envConfig.btcAddress || ''}
                      onChange={(e) => setEnvConfig({ ...envConfig, btcAddress: e.target.value })}
                      placeholder="Bitcoin deposit address"
                      className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">ETH_ADDRESS (Ethereum)</label>
                    <input
                      type="text"
                      value={envConfig.ethAddress || ''}
                      onChange={(e) => setEnvConfig({ ...envConfig, ethAddress: e.target.value })}
                      placeholder="Ethereum deposit address"
                      className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300">SOL_ADDRESS (Solana)</label>
                    <input
                      type="text"
                      value={envConfig.solAddress || ''}
                      onChange={(e) => setEnvConfig({ ...envConfig, solAddress: e.target.value })}
                      placeholder="Solana deposit address"
                      className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 font-mono-tabular text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Stripe Card Payment Setup */}
                <div className="rounded-lg border border-indigo-500/25 bg-[#09090B] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-white">
                        Stripe Card Payments Setup
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Paste your Stripe API keys whenever you are ready to accept card payments. Webhook URL:{' '}
                        <span className="font-mono-tabular text-indigo-300">/api/webhooks/stripe</span>
                      </p>
                    </div>
                    <span
                      className={`rounded px-2.5 py-1 font-mono-tabular text-[11px] font-semibold ${
                        envConfig.stripeSecretConfigured
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-amber-500/10 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {envConfig.stripeSecretConfigured ? 'STRIPE ACTIVE' : 'WAITING FOR SECRET KEY'}
                    </span>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-200">
                          STRIPE_SECRET_KEY (Write-Only)
                        </label>
                        <span className="font-mono-tabular text-[11px] text-slate-400">
                          {envConfig.stripeSecretHint}
                        </span>
                      </div>
                      <input
                        type="password"
                        value={envStripeSecret}
                        onChange={(e) => setEnvStripeSecret(e.target.value)}
                        placeholder="sk_live_... or sk_test_... (leave blank to keep)"
                        className="mt-1.5 w-full rounded-md border border-white/10 bg-[#111114] px-3 py-2 font-mono-tabular text-xs text-white focus:border-indigo-400 focus:outline-none"
                      />
                      {envConfig.stripeSecretConfigured && (
                        <label className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearStripeSecret}
                            onChange={(e) => setClearStripeSecret(e.target.checked)}
                            className="accent-red-500"
                          />
                          <span>Clear saved Stripe Secret Key</span>
                        </label>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-200">
                          STRIPE_WEBHOOK_SECRET (Write-Only)
                        </label>
                        <span className="font-mono-tabular text-[11px] text-slate-400">
                          {envConfig.stripeWebhookHint}
                        </span>
                      </div>
                      <input
                        type="password"
                        value={envStripeWebhook}
                        onChange={(e) => setEnvStripeWebhook(e.target.value)}
                        placeholder="whsec_... (optional for instant webhook fulfillment)"
                        className="mt-1.5 w-full rounded-md border border-white/10 bg-[#111114] px-3 py-2 font-mono-tabular text-xs text-white focus:border-indigo-400 focus:outline-none"
                      />
                      {envConfig.stripeWebhookConfigured && (
                        <label className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearStripeWebhook}
                            onChange={(e) => setClearStripeWebhook(e.target.checked)}
                            className="accent-red-500"
                          />
                          <span>Clear saved Webhook Secret</span>
                        </label>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-medium text-slate-300">
                        STRIPE_PUBLISHABLE_KEY (Optional pk_...)
                      </label>
                      <input
                        type="text"
                        value={envConfig.stripePublishableKey || ''}
                        onChange={(e) =>
                          setEnvConfig({ ...envConfig, stripePublishableKey: e.target.value })
                        }
                        placeholder="pk_live_... or pk_test_..."
                        className="mt-1.5 w-full rounded-md border border-white/10 bg-[#111114] px-3 py-2 font-mono-tabular text-xs text-white focus:border-indigo-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-medium text-slate-300">
                        STRIPE_CURRENCY (3-letter ISO)
                      </label>
                      <input
                        type="text"
                        maxLength={3}
                        value={envConfig.stripeCurrency || 'usd'}
                        onChange={(e) =>
                          setEnvConfig({ ...envConfig, stripeCurrency: e.target.value })
                        }
                        placeholder="usd"
                        className="mt-1.5 w-full rounded-md border border-white/10 bg-[#111114] px-3 py-2 font-mono-tabular text-xs text-white lowercase focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300">Payment Instructions</label>
                  <textarea
                    rows={2}
                    value={envConfig.paymentInstructions}
                    onChange={(e) =>
                      setEnvConfig({ ...envConfig, paymentInstructions: e.target.value })
                    }
                    className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={savingEnvConfig}
                    className="rounded-md bg-[#FAFAFA] px-5 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-60 cursor-pointer"
                  >
                    {savingEnvConfig ? 'Saving Configuration...' : 'Save Env & Bot Config'}
                  </button>
                  <button
                    type="button"
                    onClick={handleLockUnverifiedChannels}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    Hide All Channels for Unverified Role
                  </button>
                </div>
              </form>

              {/* Main Admin Password & Session Key Rotation */}
              <div className="grid gap-6 lg:grid-cols-2 items-start">
                <form
                  onSubmit={handleChangeAdminPassword}
                  className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4"
                >
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-blue-400" />
                    <h3 className="font-display text-sm font-semibold text-white">
                      Change Admin Password
                    </h3>
                  </div>
                  {envConfig.adminEnvManaged ? (
                    <p className="text-xs text-amber-300">
                      Admin login is currently overridden by environment variables (ADMIN_USERNAME / ADMIN_PASSWORD). Unset those to manage password here.
                    </p>
                  ) : (
                    <>
                      <input
                        type="password"
                        required
                        value={currPass}
                        onChange={(e) => setCurrPass(e.target.value)}
                        placeholder="Current Password"
                        className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={nextPass}
                        onChange={(e) => setNextPass(e.target.value)}
                        placeholder="New Password (min 8 chars)"
                        className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPass}
                        onChange={(e) => setConfirmPass(e.target.value)}
                        placeholder="Confirm New Password"
                        className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="w-full rounded-lg bg-[#FAFAFA] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-zinc-200 cursor-pointer"
                      >
                        Update Admin Password
                      </button>
                    </>
                  )}
                </form>

                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-emerald-400" />
                    <h3 className="font-display text-sm font-semibold text-white">
                      Session Signing Key & Launcher
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400">
                    Rotating SESSION_SECRET immediately invalidates all other customer and admin sessions while keeping your current Main Admin session active.
                  </p>
                  <p className="font-mono-tabular text-xs text-slate-300">
                    Run both Website + Bot together via: <span className="text-blue-400">python3 main.py</span>
                  </p>
                  <button
                    type="button"
                    onClick={handleRotateSessionSecret}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    Rotate SESSION_SECRET Now
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
