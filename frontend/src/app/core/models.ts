import { Language } from './i18n';

export interface CurrentUser {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  profileName: string;
  permissions: string[];
  mustChangePassword: boolean;
  language: Language;
}

export interface SessionResponse {
  accessToken: string;
  user: CurrentUser;
}

export interface User {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  profileId: number;
  profileName: string;
  isActive: boolean;
  isLocked: boolean;
  isPending: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveUserRequest {
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  profileId: number;
  isActive: boolean;
}

export interface UserQuery {
  search?: string;
  profileId?: number | null;
  isActive?: boolean | null;
  page: number;
  pageSize: number;
}

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Profile {
  id: number;
  name: string;
  description: string | null;
  isSystem: boolean;
  isDefault: boolean;
  permissions: string[];
  userCount: number;
}

export interface ProfileOption {
  id: number;
  name: string;
}

export interface SaveProfileRequest {
  name: string;
  description: string | null;
  permissions: string[];
}

export interface PermissionInfo {
  code: string;
  group: string;
  label: string;
}

export interface RegisterRequest {
  email: string;
  firstName: string;
  lastName: string;
}

export interface QrCodeStatus {
  enabled: boolean;
  expiresAt: string | null;
}

export interface QrCodeResponse {
  token: string;
  expiresAt: string;
}

export interface Contact {
  id: number;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  taxNumber: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveContactRequest {
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  taxNumber: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface ContactQuery {
  search?: string;
  isActive?: boolean | null;
  page: number;
  pageSize: number;
}

export interface ContactOption {
  id: number;
  name: string;
}

export interface Article {
  id: number;
  reference: string;
  name: string;
  brand: string | null;
  category: string | null;
  compatibility: string | null;
  description: string | null;
  location: string | null;
  supplierId: number | null;
  supplierName: string | null;
  purchasePrice: number;
  salePrice: number;
  quantity: number;
  minimumStock: number;
  isLowStock: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveArticleRequest {
  reference: string;
  name: string;
  brand: string | null;
  category: string | null;
  compatibility: string | null;
  description: string | null;
  location: string | null;
  supplierId: number | null;
  purchasePrice: number;
  salePrice: number;
  quantity: number;
  minimumStock: number;
  isActive: boolean;
}

export interface ArticleQuery {
  search?: string;
  category?: string | null;
  supplierId?: number | null;
  lowStock?: boolean | null;
  isActive?: boolean | null;
  page: number;
  pageSize: number;
}

export interface ArticleStats {
  total: number;
  lowStock: number;
  outOfStock: number;
  stockValue: number;
}

export interface ArticleOption {
  id: number;
  reference: string;
  name: string;
  brand: string | null;
  salePrice: number;
  /** Only sent to people who may record purchases. */
  purchasePrice: number | null;
  quantity: number;
}

export type PaymentStatus = 'NotPaid' | 'PartiallyPaid' | 'Paid';

/** Labels are in English and translated where they are shown. */
export const PAYMENT_STATUSES: { value: PaymentStatus; label: string }[] = [
  { value: 'NotPaid', label: 'Not paid' },
  { value: 'PartiallyPaid', label: 'Partially paid' },
  { value: 'Paid', label: 'Paid' },
];

/** What is being paid: French agrees the status with it (une commande payée, un achat payé). */
export type PaymentContext = 'order' | 'purchase';

/** The statuses with their translation keys for this context. */
export function paymentStatuses(context: PaymentContext = 'order'): { value: PaymentStatus; label: string }[] {
  return context === 'order' ? PAYMENT_STATUSES : PAYMENT_STATUSES.map((s) => ({ ...s, label: `${s.label}|${context}` }));
}

export function paymentLabel(status: PaymentStatus, context: PaymentContext = 'order'): string {
  return paymentStatuses(context).find((s) => s.value === status)!.label;
}

/** Orders have no stored number; it is formed from the id, and the API search accepts it. */
export function orderNumber(id: number): string {
  return `ORD-${String(id).padStart(5, '0')}`;
}

/** Purchases have no stored number either. Must match PurchasesController.NumberPrefix. */
export function purchaseNumber(id: number): string {
  return `ACH-${String(id).padStart(5, '0')}`;
}

/** The rate the API applies to new orders and purchases. Must match Payments.VatRate. */
export const VAT_RATE = 0.19;

export interface OrderSummary {
  id: number;
  orderDate: string;
  customerId: number | null;
  customerName: string | null;
  lineCount: number;
  total: number;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  amountDue: number;
  createdAt: string;
}

export interface OrderCustomer {
  id: number;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  taxNumber: string | null;
}

export interface OrderLine {
  id: number;
  articleId: number;
  reference: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Order {
  id: number;
  orderDate: string;
  customer: OrderCustomer | null;
  notes: string | null;
  lines: OrderLine[];
  vatRate: number;
  subtotal: number;
  vatAmount: number;
  total: number;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  amountDue: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavePaymentRequest {
  paymentStatus: PaymentStatus;
  /** Only read for a partial payment. */
  amountPaid: number;
}

export interface SaveOrderRequest extends SavePaymentRequest {
  orderDate: string;
  customerId: number | null;
  notes: string | null;
  lines: { articleId: number; quantity: number; unitPrice: number }[];
}

export interface OrderQuery {
  search?: string;
  paymentStatus?: PaymentStatus | null;
  customerId?: number | null;
  page: number;
  pageSize: number;
}

export interface OrderStats {
  outstanding: number;
  amountDue: number;
}

export interface PurchaseSummary {
  id: number;
  purchaseDate: string;
  supplierId: number;
  supplierName: string;
  supplierReference: string | null;
  lineCount: number;
  total: number;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  amountDue: number;
  createdAt: string;
}

export interface Purchase {
  id: number;
  purchaseDate: string;
  supplier: { id: number; name: string; city: string | null; phone: string | null; taxNumber: string | null };
  supplierReference: string | null;
  notes: string | null;
  /** Unit prices are costs before tax. */
  lines: OrderLine[];
  vatRate: number;
  subtotal: number;
  vatAmount: number;
  total: number;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  amountDue: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavePurchaseRequest extends SavePaymentRequest {
  purchaseDate: string;
  supplierId: number;
  supplierReference: string | null;
  notes: string | null;
  lines: { articleId: number; quantity: number; unitPrice: number }[];
}

export interface PurchaseQuery {
  search?: string;
  paymentStatus?: PaymentStatus | null;
  supplierId?: number | null;
  page: number;
  pageSize: number;
}

/** Purchases not fully paid, and what is still owed to suppliers. */
export type PurchaseStats = OrderStats;

export type StockCountStatus = 'InProgress' | 'Validated';

export interface StockCount {
  id: number;
  year: number;
  status: StockCountStatus;
  notes: string | null;
  lineCount: number;
  countedCount: number;
  differenceCount: number;
  /** Counted minus expected, at cost: negative when stock is missing. */
  differenceValue: number;
  countedValue: number;
  createdAt: string;
  validatedAt: string | null;
  validatedBy: string | null;
}

export interface StockCountLine {
  id: number;
  /** Null once the article has been deleted. */
  articleId: number | null;
  reference: string;
  name: string;
  category: string | null;
  location: string | null;
  expectedQuantity: number;
  countedQuantity: number | null;
  difference: number | null;
  unitCost: number;
  differenceValue: number | null;
  countedAt: string | null;
  countedBy: string | null;
}

export type StockCountFilter = 'all' | 'uncounted' | 'counted' | 'differences';

export interface StockCountLineQuery {
  search?: string;
  filter: StockCountFilter;
  page: number;
  pageSize: number;
}

export interface MonthAmounts {
  month: number;
  purchases: number;
  sales: number;
}

/** An empty name means none was given, such as no category; null stands for everything else. */
export interface NamedAmount {
  name: string | null;
  amount: number;
}

export interface ReorderItem {
  articleId: number;
  reference: string;
  name: string;
  supplierName: string | null;
  quantity: number;
  minimumStock: number;
  monthlySales: number;
  suggestedQuantity: number;
  estimatedCost: number;
}

export interface DormantItem {
  articleId: number;
  reference: string;
  name: string;
  quantity: number;
  value: number;
  lastSoldOn: string | null;
}

/** Amounts for the year are before tax; stock figures are as of now, at purchase price. */
export interface SupplyDashboard {
  year: number;
  years: number[];
  stockValue: number;
  activeArticles: number;
  toReorder: number;
  outOfStock: number;
  purchasesTotal: number;
  salesTotal: number;
  owedToSuppliers: number;
  months: MonthAmounts[];
  topSuppliers: NamedAmount[];
  stockByCategory: NamedAmount[];
  reorder: ReorderItem[];
  dormant: DormantItem[];
  dormantValue: number;
}

export interface Company {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  taxNumber: string | null;
}

/** Prices are stored with 3 decimals, as for millimes. */
export const CURRENCY = 'TND';

/** Rounds to millimes the way the API does, half away from zero. */
export function roundMoney(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) * 1000 + Number.EPSILON) / 1000;
}

export const Permissions = {
  usersRead: 'users.read',
  usersWrite: 'users.write',
  profilesRead: 'profiles.read',
  profilesWrite: 'profiles.write',
  articlesRead: 'articles.read',
  articlesWrite: 'articles.write',
  suppliersRead: 'suppliers.read',
  suppliersWrite: 'suppliers.write',
  customersRead: 'customers.read',
  customersWrite: 'customers.write',
  ordersRead: 'orders.read',
  ordersWrite: 'orders.write',
  purchasesRead: 'purchases.read',
  purchasesWrite: 'purchases.write',
  inventoryRead: 'inventory.read',
  inventoryWrite: 'inventory.write',
  supplyDashboard: 'dashboard.supply',
} as const;
