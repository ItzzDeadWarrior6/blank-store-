export type AdminPermission =
  | 'manage_products'
  | 'manage_stock'
  | 'manage_orders'
  | 'view_revenue'
  | 'manage_admins'
  | 'manage_users';

export type CryptoCurrency = 'LTC' | 'BTC' | 'ETH' | 'SOL';
export type CheckoutPaymentMethod = CryptoCurrency | 'STRIPE';

export interface CryptoAddresses {
  LTC: string;
  BTC: string;
  ETH: string;
  SOL: string;
}

export interface ShopInfo {
  shopName: string;
  logoUrl?: string;
  currency: string;
  paymentInstructions: string;
  ownerDiscordId?: string;
  discordConnected: boolean;
  cryptoAddresses?: CryptoAddresses;
  stripeEnabled?: boolean;
  stripePublishableKey?: string;
  stripeCurrency?: string;
}

export interface Product {
  id: number;
  name: string;
  description: string;
  price: number;
  image_url: string;
  category: string;
  delivery_type?: 'automatic' | 'manual';
  stock_count: number;
  active?: number;
  created_at?: string;
}

export interface CartItem {
  product_id: number;
  quantity: number;
  name: string;
  price: number;
  image_url: string;
  delivery_type?: 'automatic' | 'manual';
  stock_count: number;
}

export interface CustomerSession {
  role: 'customer';
  id: number;
  username: string;
  discordUserId: string | null;
  token: string;
}

export interface AdminSession {
  role: 'admin';
  id: number;
  username: string;
  isSuperAdmin: boolean;
  permissions: AdminPermission[];
  token: string;
}

export type AuthSession = CustomerSession | AdminSession | null;

export interface OrderItem {
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: number;
  delivery_type?: 'automatic' | 'manual';
}

export interface OrderRecord {
  id: number;
  customer_username?: string;
  order_type: 'auto_buy' | 'manual_ticket' | 'enquiry_deal';
  total: number;
  discount_code: string;
  discount_amount: number;
  status: string;
  payment_method?: string;
  payment_reference: string;
  stripe_session_id?: string;
  channel_id: string;
  notes: string;
  has_manual_delivery?: boolean;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
}

export interface BillData {
  invoiceNumber: string;
  shopName: string;
  currency: string;
  ownerDiscordId?: string;
  hasManualDelivery?: boolean;
  manualDeliveryNote?: string;
  id: number;
  customer_username: string;
  order_type: string;
  total: number;
  discount_code: string;
  discount_amount: number;
  status: string;
  payment_method?: string;
  payment_reference: string;
  notes: string;
  created_at: string;
  items: OrderItem[];
  deliveredItems: string[];
}

export interface EnquiryRecord {
  id: number;
  customer_username: string;
  query_product: string;
  target_price: number;
  notes: string;
  matched_product_id: number | null;
  matched_product_name?: string | null;
  matched_product_price?: number | null;
  status: string;
  staff_offer: string;
  created_at: string;
}

export interface AdminOverview {
  admin: {
    id: number;
    username: string;
    isSuperAdmin: boolean;
    permissions: AdminPermission[];
  };
  counts: {
    productCount: number;
    stockCount: number;
    pendingOrders: number;
    pendingEnquiries: number;
    verifiedUsers: number;
  };
  revenue: {
    totalRevenue: number;
    completedOrders: number;
    avgOrderValue: number;
    topProducts: Array<{ product_name: string; units_sold: number; revenue: number }>;
  } | null;
}

export interface AdminAccount {
  id: number;
  username: string;
  isSuperAdmin: boolean;
  permissions: AdminPermission[];
  active: number;
  created_by: string;
  created_at: string;
  last_login_at: string;
}

export interface VerifiedMember {
  id: number;
  discord_user_id: string | null;
  username: string;
  verified: number;
  created_at: string;
  last_login_at: string;
}

export interface DiscountCode {
  code: string;
  percent: number;
  max_uses: number;
  uses: number;
  active: number;
}

export interface SecurityAuditLog {
  id: number;
  actor: string;
  actor_type: string;
  action: string;
  details: string;
  ip_address: string;
  created_at: string;
}

export interface EnvConfigState {
  shopName: string;
  currency: string;
  paymentInstructions: string;
  ownerDiscordId: string;
  ltcAddress: string;
  btcAddress: string;
  ethAddress: string;
  solAddress: string;
  stripePublishableKey: string;
  stripeCurrency: string;
  stripeSecretConfigured: boolean;
  stripeSecretHint: string;
  stripeWebhookConfigured: boolean;
  stripeWebhookHint: string;
  guildId: string;
  staffRoleId: string;
  verifiedRoleId: string;
  unverifiedRoleId: string;
  verifyChannelId: string;
  orderCategoryId: string;
  logChannelId: string;
  botTokenConfigured: boolean;
  botTokenHint: string;
  botRestartRequestedAt: string;
  sessionSecretConfigured: boolean;
  adminEnvManaged: boolean;
}

export interface BackupFileRecord {
  filename: string;
  format: 'sqlite3' | 'json';
  sizeBytes: number;
  createdAt: string;
}
