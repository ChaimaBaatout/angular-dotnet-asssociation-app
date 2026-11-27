import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import {
  Article,
  ArticleOption,
  ArticleQuery,
  ArticleStats,
  BillingQuery,
  Company,
  CreateCreditNoteRequest,
  CreateInvoiceRequest,
  CreditNote,
  CreditNoteSummary,
  DeliveryNote,
  DeliveryNoteSummary,
  Invoice,
  InvoiceQuery,
  InvoiceSummary,
  OrderOption,
  ReturnableLine,
  SaveDeliveryNoteRequest,
  UpdateInvoiceRequest,
  Contact,
  ContactOption,
  ContactQuery,
  Order,
  OrderQuery,
  OrderStats,
  OrderSummary,
  PagedResult,
  PermissionInfo,
  Profile,
  Purchase,
  PurchaseQuery,
  PurchaseStats,
  PurchaseSummary,
  ProfileOption,
  QrCodeResponse,
  QrCodeStatus,
  SaveArticleRequest,
  SaveContactRequest,
  SaveOrderRequest,
  SavePaymentRequest,
  SaveProfileRequest,
  SavePurchaseRequest,
  StockCount,
  StockCountLine,
  StockCountLineQuery,
  SupplyDashboard,
  SaveUserRequest,
  User,
  UserQuery,
} from './models';

@Injectable({ providedIn: 'root' })
export class QrCodeApi {
  private readonly http = inject(HttpClient);

  status() {
    return this.http.get<QrCodeStatus>('/api/me/qr-code');
  }

  create(currentPassword: string) {
    return this.http.post<QrCodeResponse>('/api/me/qr-code', { currentPassword });
  }

  delete() {
    return this.http.delete<void>('/api/me/qr-code');
  }
}

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private readonly http = inject(HttpClient);

  list(query: UserQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search) params = params.set('search', query.search);
    if (query.profileId != null) params = params.set('profileId', query.profileId);
    if (query.isActive != null) params = params.set('isActive', query.isActive);
    return this.http.get<PagedResult<User>>('/api/users', { params });
  }

  get(id: number) {
    return this.http.get<User>(`/api/users/${id}`);
  }

  create(request: SaveUserRequest) {
    return this.http.post<{ user: User; temporaryPassword: string }>('/api/users', request);
  }

  update(id: number, request: SaveUserRequest) {
    return this.http.put<User>(`/api/users/${id}`, request);
  }

  resetPassword(id: number) {
    return this.http.post<{ temporaryPassword: string }>(`/api/users/${id}/reset-password`, null);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/users/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class ProfilesApi {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<Profile[]>('/api/profiles');
  }

  options() {
    return this.http.get<ProfileOption[]>('/api/profiles/options');
  }

  permissions() {
    return this.http.get<PermissionInfo[]>('/api/profiles/permissions');
  }

  get(id: number) {
    return this.http.get<Profile>(`/api/profiles/${id}`);
  }

  create(request: SaveProfileRequest) {
    return this.http.post<Profile>('/api/profiles', request);
  }

  update(id: number, request: SaveProfileRequest) {
    return this.http.put<Profile>(`/api/profiles/${id}`, request);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/profiles/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class ArticlesApi {
  private readonly http = inject(HttpClient);

  list(query: ArticleQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search) params = params.set('search', query.search);
    if (query.category) params = params.set('category', query.category);
    if (query.supplierId != null) params = params.set('supplierId', query.supplierId);
    if (query.lowStock != null) params = params.set('lowStock', query.lowStock);
    if (query.isActive != null) params = params.set('isActive', query.isActive);
    return this.http.get<PagedResult<Article>>('/api/articles', { params });
  }

  categories() {
    return this.http.get<string[]>('/api/articles/categories');
  }

  /** Active articles to add to an order or a purchase. Needs either edit permission rather than the articles one. */
  options(search: string) {
    return this.http.get<ArticleOption[]>('/api/articles/options', { params: { search } });
  }

  stats() {
    return this.http.get<ArticleStats>('/api/articles/stats');
  }

  get(id: number) {
    return this.http.get<Article>(`/api/articles/${id}`);
  }

  create(request: SaveArticleRequest) {
    return this.http.post<Article>('/api/articles', request);
  }

  update(id: number, request: SaveArticleRequest) {
    return this.http.put<Article>(`/api/articles/${id}`, request);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/articles/${id}`);
  }

  /** A photo, or its small copy for lists. Fetched as data because the API needs the sign-in token. */
  image(imageId: number, thumbnail: boolean) {
    return this.http.get(`/api/articles/images/${imageId}`, { params: { thumbnail }, responseType: 'blob' });
  }

  /** Adds a photo, already resized, with its small copy. */
  addImage(id: number, image: Blob, thumbnail: Blob) {
    const form = new FormData();
    form.append('image', image, 'photo');
    form.append('thumbnail', thumbnail, 'thumbnail');
    return this.http.post<Article>(`/api/articles/${id}/images`, form);
  }

  makeMainImage(id: number, imageId: number) {
    return this.http.put<Article>(`/api/articles/${id}/images/${imageId}/main`, null);
  }

  deleteImage(id: number, imageId: number) {
    return this.http.delete<Article>(`/api/articles/${id}/images/${imageId}`);
  }
}

/** Suppliers and customers, which share the same details and endpoints. */
@Injectable({ providedIn: 'root' })
export class ContactsApi {
  private readonly http = inject(HttpClient);

  list(kind: string, query: ContactQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search) params = params.set('search', query.search);
    if (query.isActive != null) params = params.set('isActive', query.isActive);
    return this.http.get<PagedResult<Contact>>(`/api/${kind}`, { params });
  }

  supplierOptions() {
    return this.http.get<ContactOption[]>('/api/suppliers/options');
  }

  customerOptions() {
    return this.http.get<ContactOption[]>('/api/customers/options');
  }

  get(kind: string, id: number) {
    return this.http.get<Contact>(`/api/${kind}/${id}`);
  }

  create(kind: string, request: SaveContactRequest) {
    return this.http.post<Contact>(`/api/${kind}`, request);
  }

  update(kind: string, id: number, request: SaveContactRequest) {
    return this.http.put<Contact>(`/api/${kind}/${id}`, request);
  }

  delete(kind: string, id: number) {
    return this.http.delete<void>(`/api/${kind}/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly http = inject(HttpClient);

  list(query: OrderQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search) params = params.set('search', query.search);
    if (query.paymentStatus) params = params.set('paymentStatus', query.paymentStatus);
    if (query.customerId != null) params = params.set('customerId', query.customerId);
    if (query.kind) params = params.set('kind', query.kind);
    return this.http.get<PagedResult<OrderSummary>>('/api/orders', { params });
  }

  stats() {
    return this.http.get<OrderStats>('/api/orders/stats');
  }

  get(id: number) {
    return this.http.get<Order>(`/api/orders/${id}`);
  }

  create(request: SaveOrderRequest) {
    return this.http.post<Order>('/api/orders', request);
  }

  update(id: number, request: SaveOrderRequest) {
    return this.http.put<Order>(`/api/orders/${id}`, request);
  }

  updatePayment(id: number, request: SavePaymentRequest) {
    return this.http.put<Order>(`/api/orders/${id}/payment`, request);
  }

  /** Makes an order from the quote, dated today. */
  convert(quoteId: number) {
    return this.http.post<Order>(`/api/orders/${quoteId}/convert`, null);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/orders/${id}`);
  }

  /** The seller's details printed on orders. */
  company() {
    return this.http.get<Company>('/api/company');
  }
}

@Injectable({ providedIn: 'root' })
export class PurchasesApi {
  private readonly http = inject(HttpClient);

  list(query: PurchaseQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search) params = params.set('search', query.search);
    if (query.paymentStatus) params = params.set('paymentStatus', query.paymentStatus);
    if (query.supplierId != null) params = params.set('supplierId', query.supplierId);
    return this.http.get<PagedResult<PurchaseSummary>>('/api/purchases', { params });
  }

  stats() {
    return this.http.get<PurchaseStats>('/api/purchases/stats');
  }

  get(id: number) {
    return this.http.get<Purchase>(`/api/purchases/${id}`);
  }

  create(request: SavePurchaseRequest) {
    return this.http.post<Purchase>('/api/purchases', request);
  }

  update(id: number, request: SavePurchaseRequest) {
    return this.http.put<Purchase>(`/api/purchases/${id}`, request);
  }

  updatePayment(id: number, request: SavePaymentRequest) {
    return this.http.put<Purchase>(`/api/purchases/${id}/payment`, request);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/purchases/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class InventoriesApi {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<StockCount[]>('/api/inventories');
  }

  get(id: number) {
    return this.http.get<StockCount>(`/api/inventories/${id}`);
  }

  /** Starts the year's inventory with the articles as they are now. */
  create(year: number, notes: string | null) {
    return this.http.post<StockCount>('/api/inventories', { year, notes });
  }

  lines(id: number, query: StockCountLineQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize).set('filter', query.filter);
    if (query.search) params = params.set('search', query.search);
    return this.http.get<PagedResult<StockCountLine>>(`/api/inventories/${id}/lines`, { params });
  }

  /** Records a count; null clears it. */
  count(id: number, lineId: number, countedQuantity: number | null) {
    return this.http.put<StockCountLine>(`/api/inventories/${id}/lines/${lineId}`, { countedQuantity });
  }

  validate(id: number) {
    return this.http.post<StockCount>(`/api/inventories/${id}/validate`, null);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/inventories/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class SupplyApi {
  private readonly http = inject(HttpClient);

  dashboard(year: number | null, supplierId: number | null) {
    let params = new HttpParams();
    if (year != null) params = params.set('year', year);
    if (supplierId != null) params = params.set('supplierId', supplierId);
    return this.http.get<SupplyDashboard>('/api/supply/dashboard', { params });
  }
}

function billingParams(query: BillingQuery): HttpParams {
  let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
  if (query.search) params = params.set('search', query.search);
  if (query.customerId != null) params = params.set('customerId', query.customerId);
  return params;
}

@Injectable({ providedIn: 'root' })
export class DeliveryNotesApi {
  private readonly http = inject(HttpClient);

  list(query: BillingQuery) {
    return this.http.get<PagedResult<DeliveryNoteSummary>>('/api/delivery-notes', { params: billingParams(query) });
  }

  get(id: number) {
    return this.http.get<DeliveryNote>(`/api/delivery-notes/${id}`);
  }

  /** Orders without a delivery note, matching an order number or customer name. */
  deliverableOrders(search: string) {
    return this.http.get<OrderOption[]>('/api/delivery-notes/deliverable-orders', { params: { search } });
  }

  create(request: SaveDeliveryNoteRequest) {
    return this.http.post<DeliveryNote>('/api/delivery-notes', request);
  }

  update(id: number, request: SaveDeliveryNoteRequest) {
    return this.http.put<DeliveryNote>(`/api/delivery-notes/${id}`, request);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/delivery-notes/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class InvoicesApi {
  private readonly http = inject(HttpClient);

  list(query: InvoiceQuery) {
    let params = billingParams(query);
    if (query.paymentStatus) params = params.set('paymentStatus', query.paymentStatus);
    return this.http.get<PagedResult<InvoiceSummary>>('/api/invoices', { params });
  }

  stats() {
    return this.http.get<OrderStats>('/api/invoices/stats');
  }

  get(id: number) {
    return this.http.get<Invoice>(`/api/invoices/${id}`);
  }

  /** The customer's orders not invoiced yet, oldest first. */
  billableOrders(customerId: number) {
    return this.http.get<OrderOption[]>('/api/invoices/billable-orders', { params: { customerId } });
  }

  create(request: CreateInvoiceRequest) {
    return this.http.post<Invoice>('/api/invoices', request);
  }

  update(id: number, request: UpdateInvoiceRequest) {
    return this.http.put<Invoice>(`/api/invoices/${id}`, request);
  }

  updatePayment(id: number, request: SavePaymentRequest) {
    return this.http.put<Invoice>(`/api/invoices/${id}/payment`, request);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/invoices/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class CreditNotesApi {
  private readonly http = inject(HttpClient);

  list(query: BillingQuery & { invoiceId?: number | null }) {
    let params = billingParams(query);
    if (query.invoiceId != null) params = params.set('invoiceId', query.invoiceId);
    return this.http.get<PagedResult<CreditNoteSummary>>('/api/credit-notes', { params });
  }

  get(id: number) {
    return this.http.get<CreditNote>(`/api/credit-notes/${id}`);
  }

  returnable(invoiceId: number) {
    return this.http.get<ReturnableLine[]>('/api/credit-notes/returnable', { params: { invoiceId } });
  }

  create(request: CreateCreditNoteRequest) {
    return this.http.post<CreditNote>('/api/credit-notes', request);
  }

  delete(id: number) {
    return this.http.delete<void>(`/api/credit-notes/${id}`);
  }
}
