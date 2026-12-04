import { useEffect, useState } from 'react';
import { apiRequest } from './api';
import { AdminDashboard } from './components/AdminDashboard';
import { CartDrawer } from './components/CartDrawer';
import { EnquiryView } from './components/EnquiryView';
import { Footer } from './components/Footer';
import { LoginView } from './components/LoginView';
import { type ActivePage, Navbar } from './components/Navbar';
import { OrdersBillsView } from './components/OrdersBillsView';
import { StorefrontView } from './components/StorefrontView';
import type {
  AdminSession,
  AuthSession,
  CartItem,
  CustomerSession,
  Product,
  ShopInfo,
} from './types';

export default function App() {
  const [shopInfo, setShopInfo] = useState<ShopInfo>({
    shopName: 'BLANK STORE',
    currency: '$',
    paymentInstructions: 'Contact staff for payment instructions, then submit your payment reference.',
    discordConnected: false,
    cryptoAddresses: { LTC: '', BTC: '', ETH: '', SOL: '' },
    stripeEnabled: false,
    stripePublishableKey: '',
    stripeCurrency: 'usd',
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [activePage, setActivePage] = useState<ActivePage>('store');
  const [loginDefaultTab, setLoginDefaultTab] = useState<'customer' | 'admin'>('customer');
  const [session, setSession] = useState<AuthSession>(null);

  const [cartOpen, setCartOpen] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartSubtotal, setCartSubtotal] = useState(0);
  const [stripeCheckoutUrls, setStripeCheckoutUrls] = useState<Record<number, string>>({});
  const [pendingStripeReturn, setPendingStripeReturn] = useState<
    | { type: 'success'; orderId: number; sessionId: string }
    | { type: 'cancel'; orderId: number }
    | null
  >(() => {
    const params = new URLSearchParams(window.location.search);
    const oid = Number(params.get('order_id') || '0');
    if (params.get('stripe_success') === '1' && oid > 0) {
      return {
        type: 'success',
        orderId: oid,
        sessionId: String(params.get('session_id') || '').trim(),
      };
    }
    if (params.get('stripe_cancel') === '1' && oid > 0) {
      return { type: 'cancel', orderId: oid };
    }
    return null;
  });
  const [toast, setToast] = useState('');

  const customerSession = session?.role === 'customer' ? session : null;
  const adminSession = session?.role === 'admin' ? session : null;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 4000);
  };

  const loadShopData = () => {
    apiRequest<ShopInfo>('/api/shop/info')
      .then(setShopInfo)
      .catch(() => {});
    setLoadingProducts(true);
    apiRequest<{ products: Product[] }>('/api/products')
      .then((res) => setProducts(res.products))
      .catch(() => {})
      .finally(() => setLoadingProducts(false));
  };

  const loadCart = async (cust: CustomerSession | null) => {
    if (!cust) {
      setCartItems([]);
      setCartSubtotal(0);
      return;
    }
    try {
      const res = await apiRequest<{ items: CartItem[]; subtotal: number }>(
        '/api/customer/cart',
        { token: cust.token }
      );
      setCartItems(res.items);
      setCartSubtotal(res.subtotal);
    } catch {
      setCartItems([]);
      setCartSubtotal(0);
    }
  };

  useEffect(() => {
    loadShopData();
    const params = new URLSearchParams(window.location.search);
    if (params.has('stripe_success') || params.has('stripe_cancel')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    loadCart(customerSession);
  }, [customerSession?.token]);

  useEffect(() => {
    if (!pendingStripeReturn) return;
    if (!customerSession) {
      setLoginDefaultTab('customer');
      setActivePage('login');
      showToast(
        pendingStripeReturn.type === 'success'
          ? `Sign in to finalize your Stripe payment for Order #${pendingStripeReturn.orderId}.`
          : `Sign in to view your unpaid Order #${pendingStripeReturn.orderId}.`
      );
      return;
    }

    const current = pendingStripeReturn;
    setPendingStripeReturn(null);
    if (current.type === 'cancel') {
      setActivePage('orders');
      showToast(`Stripe checkout cancelled for Order #${current.orderId}. You can resume payment in Orders.`);
      return;
    }

    apiRequest<{ ok: boolean; alreadyCompleted?: boolean; deliveredCount?: number }>(
      `/api/customer/orders/${current.orderId}/verify-stripe`,
      {
        method: 'POST',
        token: customerSession.token,
        body: { sessionId: current.sessionId },
      }
    )
      .then(() => {
        loadCart(customerSession);
        loadShopData();
        setActivePage('orders');
        showToast(`Stripe payment verified for Order #${current.orderId}! Check your invoice & delivery.`);
      })
      .catch((err) => {
        setActivePage('orders');
        showToast(err instanceof Error ? err.message : 'Unable to verify Stripe payment automatically.');
      });
  }, [customerSession?.token, pendingStripeReturn]);

  const handleNavigate = (page: ActivePage) => {
    if (page === 'admin' && !adminSession) {
      setLoginDefaultTab('admin');
      setActivePage('login');
      return;
    }
    if (page === 'login') {
      setLoginDefaultTab('customer');
    }
    setActivePage(page);
  };

  const handleAddToCart = async (
    product: Product,
    mode: 'auto_buy' | 'manual_ticket',
    quantity = 1
  ) => {
    if (!customerSession) {
      setLoginDefaultTab('customer');
      setActivePage('login');
      showToast('Sign in with your Discord-verified account to continue.');
      return;
    }
    try {
      const existing = cartItems.find((i) => i.product_id === product.id);
      const safeAdd = Math.max(1, Math.min(25, Math.floor(quantity || 1)));
      const nextQty = Math.min(25, (existing ? existing.quantity : 0) + safeAdd);
      await apiRequest('/api/customer/cart', {
        method: 'POST',
        token: customerSession.token,
        body: { productId: product.id, quantity: nextQty },
      });
      await loadCart(customerSession);
      setCartOpen(true);
      if (mode === 'manual_ticket') {
        showToast('Added to cart — select Manual Ticket in your cart to open a staff ticket.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add item to cart.');
    }
  };

  const handleUpdateQty = async (productId: number, quantity: number) => {
    if (!customerSession) return;
    await apiRequest('/api/customer/cart', {
      method: 'POST',
      token: customerSession.token,
      body: { productId, quantity },
    });
    await loadCart(customerSession);
  };

  const handleRemoveItem = async (productId: number) => {
    if (!customerSession) return;
    await apiRequest(`/api/customer/cart/${productId}`, {
      method: 'DELETE',
      token: customerSession.token,
    });
    await loadCart(customerSession);
  };

  const handleClearCart = async () => {
    if (!customerSession) return;
    await apiRequest('/api/customer/cart', {
      method: 'DELETE',
      token: customerSession.token,
    });
    await loadCart(customerSession);
  };

  const handleLogout = async () => {
    if (session?.token) {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        token: session.token,
      }).catch(() => {});
    }
    setSession(null);
    setCartItems([]);
    setCartSubtotal(0);
    setCartOpen(false);
    setActivePage('store');
    showToast('Signed out securely.');
  };

  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#09090B] text-[#FAFAFA]">
      <Navbar
        shopName={shopInfo.shopName}
        logoUrl={shopInfo.logoUrl}
        activePage={activePage}
        onNavigate={handleNavigate}
        session={session}
        cartCount={totalCartCount}
        onOpenCart={() => setCartOpen(true)}
        onLogout={handleLogout}
      />

      {toast && (
        <div className="no-print fixed bottom-6 right-6 z-50 max-w-sm rounded border border-amber-500/40 bg-[#111114] px-4 py-3 text-xs font-medium text-[#FAFAFA] shadow-xl">
          {toast}
        </div>
      )}

      <main className="flex-1">
        {activePage === 'store' && (
          <StorefrontView
            shopInfo={shopInfo}
            products={products}
            loading={loadingProducts}
            onAddToCart={handleAddToCart}
            onGoToEnquiry={() => setActivePage('enquiry')}
          />
        )}

        {activePage === 'enquiry' && (
          <EnquiryView
            shopInfo={shopInfo}
            customer={customerSession}
            onRequireLogin={() => {
              setLoginDefaultTab('customer');
              setActivePage('login');
            }}
            onQuickBuyMatch={(p) => handleAddToCart(p, 'auto_buy', 1)}
          />
        )}

        {activePage === 'orders' && (
          <OrdersBillsView
            shopInfo={shopInfo}
            customer={customerSession}
            stripeCheckoutUrls={stripeCheckoutUrls}
            onStripeUrlCreated={(oid, url) =>
              setStripeCheckoutUrls((prev) => ({ ...prev, [oid]: url }))
            }
            onRequireLogin={() => {
              setLoginDefaultTab('customer');
              setActivePage('login');
            }}
          />
        )}

        {activePage === 'login' && (
          <LoginView
            initialTab={loginDefaultTab}
            onCustomerLogin={(cust: CustomerSession) => {
              setSession(cust);
              setActivePage('store');
              showToast(`Welcome back, ${cust.username}.`);
            }}
            onAdminLogin={(adm: AdminSession) => {
              setSession(adm);
              setActivePage('admin');
              showToast(`Signed in to Admin Console as ${adm.username}.`);
            }}
          />
        )}

        {activePage === 'admin' && adminSession && (
          <AdminDashboard
            shopInfo={shopInfo}
            admin={adminSession}
            onCatalogueChanged={loadShopData}
            onAdminTokenRotated={(newToken) =>
              setSession((prev) =>
                prev && prev.role === 'admin' ? { ...prev, token: newToken } : prev
              )
            }
          />
        )}
      </main>

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        shopInfo={shopInfo}
        customer={customerSession}
        items={cartItems}
        subtotal={cartSubtotal}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        onOrderComplete={(orderId, mode, manualNote, checkoutUrl) => {
          setCartOpen(false);
          if (checkoutUrl) {
            setStripeCheckoutUrls((prev) => ({ ...prev, [orderId]: checkoutUrl }));
          }
          loadCart(customerSession);
          loadShopData();
          setActivePage('orders');
          if (checkoutUrl) {
            showToast(
              `Order #${orderId} ready for Stripe payment — click "Open Stripe Checkout" in Orders & Bills.`
            );
          } else if (manualNote) {
            showToast(
              `Order #${orderId} created — download your invoice PNG and DM the Owner ID for manual delivery.`
            );
          } else {
            showToast(
              mode === 'manual_ticket'
                ? `Manual ticket #${orderId} created.`
                : `Auto-Buy order #${orderId} placed.`
            );
          }
        }}
        onRequireLogin={() => {
          setLoginDefaultTab('customer');
          setActivePage('login');
        }}
      />

      <Footer
        shopInfo={shopInfo}
        session={session}
        onNavigate={handleNavigate}
        onOpenCart={() => setCartOpen(true)}
        onOpenStaffLogin={() => {
          setLoginDefaultTab('admin');
          setActivePage(adminSession ? 'admin' : 'login');
        }}
      />
    </div>
  );
}
