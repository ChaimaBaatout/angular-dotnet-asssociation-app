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
  /** Photos in display order; the first is the main one. */
  imageIds: number[];
}

/** Must match ArticlesController.MaxImages. */
export const MAX_ARTICLE_IMAGES = 6;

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

/** Quotes share the orders' ids, with their own prefix. Must match the API's Numbers.QuotePrefix. */
export function quoteNumber(id: number): string {
  return `DEV-${String(id).padStart(5, '0')}`;
}

/** A sale is a quote (devis), which only prints, or an order, which is delivered, invoiced and paid. */
export type SaleKind = 'Order' | 'Quote';

export function saleNumber(sale: { id: number; kind: SaleKind }): string {
  return sale.kind === 'Quote' ? quoteNumber(sale.id) : orderNumber(sale.id);
}

/** Purchases have no stored number either. Must match PurchasesController.NumberPrefix. */
export function purchaseNumber(id: number): string {
  return `ACH-${String(id).padStart(5, '0')}`;
}

/** Billing document numbers are formed from the id too. They must match the API's Numbers class. */
export function deliveryNoteNumber(id: number): string {
  return `BL-${String(id).padStart(5, '0')}`;
}

export function invoiceNumber(id: number): string {
  return `FAC-${String(id).padStart(5, '0')}`;
}

export function creditNoteNumber(id: number): string {
  return `AV-${String(id).padStart(5, '0')}`;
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
  invoiceId: number | null;
  deliveryNoteId: number | null;
  kind: SaleKind;
  quoteId: number | null;
  convertedOrderId: number | null;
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
  /** Once invoiced, the order can no longer change and its payment is on the invoice. */
  invoiceId: number | null;
  /** While it has a delivery note, the order can no longer change. */
  deliveryNoteId: number | null;
  kind: SaleKind;
  /** Whether the articles are out of stock: set by the delivery note. */
  stockOut: boolean;
  /** For an order made from a quote, that quote. */
  quoteId: number | null;
  /** For a quote turned into an order, that order. The quote can then no longer change. */
  convertedOrderId: number | null;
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
  /** Only read when creating. */
  kind: SaleKind;
}

export interface OrderQuery {
  search?: string;
  paymentStatus?: PaymentStatus | null;
  customerId?: number | null;
  kind?: SaleKind | null;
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
  deliveriesRead: 'deliveries.read',
  deliveriesWrite: 'deliveries.write',
  invoicesRead: 'invoices.read',
  invoicesWrite: 'invoices.write',
} as const;

/** An order to choose for a delivery note or an invoice. */
export interface OrderOption {
  id: number;
  orderDate: string;
  customerId: number | null;
  customerName: string | null;
  lineCount: number;
  subtotal: number;
  vatAmount: number;
  total: number;
  amountPaid: number;
}

export interface DeliveryNoteSummary {
  id: number;
  deliveryDate: string;
  orderId: number;
  orderDate: string;
  customerId: number | null;
  customerName: string | null;
  lineCount: number;
  quantity: number;
  invoiceId: number | null;
}

export interface DeliveryNote {
  id: number;
  deliveryDate: string;
  deliveryAddress: string | null;
  notes: string | null;
  order: Order;
  createdAt: string;
}

/** orderId is only read when creating. */
export interface SaveDeliveryNoteRequest {
  orderId: number;
  deliveryDate: string;
  deliveryAddress: string | null;
  notes: string | null;
}

export interface BillingQuery {
  search?: string;
  customerId?: number | null;
  page: number;
  pageSize: number;
}

export interface InvoiceQuery extends BillingQuery {
  paymentStatus?: PaymentStatus | null;
}

export interface InvoiceSummary {
  id: number;
  invoiceDate: string;
  customerId: number;
  customerName: string;
  orderCount: number;
  total: number;
  returnedTotal: number;
  netTotal: number;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  amountDue: number;
  refundDue: number;
  creditNoteCount: number;
}

export interface InvoiceOrder {
  id: number;
  orderDate: string;
  lines: OrderLine[];
  vatRate: number;
  subtotal: number;
  vatAmount: number;
  total: number;
  deliveryNoteId: number | null;
}

export interface Invoice {
  id: number;
  invoiceDate: string;
  customer: OrderCustomer;
  notes: string | null;
  orders: InvoiceOrder[];
  creditNotes: { id: number; creditNoteDate: string; total: number }[];
  /** Null when the orders were made at different rates. */
  vatRate: number | null;
  subtotal: number;
  vatAmount: number;
  stampDuty: number;
  total: number;
  returnedTotal: number;
  /** What the customer owes in all, once returns are taken off. */
  netTotal: number;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  amountDue: number;
  /** Paid beyond the net total, owed back to the customer. */
  refundDue: number;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvoiceRequest {
  customerId: number;
  invoiceDate: string;
  notes: string | null;
  orderIds: number[];
}

export interface UpdateInvoiceRequest {
  invoiceDate: string;
  notes: string | null;
}

/** The stamp duty (timbre fiscal) the API adds to new invoices. Must match InvoicesController.DefaultStampDuty. */
export const STAMP_DUTY = 1;

export interface ReturnableLine {
  orderLineId: number;
  orderId: number;
  reference: string;
  name: string;
  sold: number;
  returned: number;
  returnable: number;
  unitPrice: number;
  vatRate: number;
}

export interface CreditNoteSummary {
  id: number;
  creditNoteDate: string;
  invoiceId: number;
  customerId: number;
  customerName: string;
  lineCount: number;
  total: number;
}

export interface CreditNoteLine {
  id: number;
  orderLineId: number;
  reference: string;
  name: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  lineTotal: number;
}

export interface CreditNote {
  id: number;
  creditNoteDate: string;
  invoiceId: number;
  invoiceDate: string;
  customer: OrderCustomer;
  reason: string | null;
  lines: CreditNoteLine[];
  vatRate: number | null;
  subtotal: number;
  vatAmount: number;
  total: number;
  createdAt: string;
}

export interface CreateCreditNoteRequest {
  invoiceId: number;
  creditNoteDate: string;
  reason: string | null;
  lines: { orderLineId: number; quantity: number }[];
}
