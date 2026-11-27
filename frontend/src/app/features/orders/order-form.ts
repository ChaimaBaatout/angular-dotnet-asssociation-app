import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, filter, map, of, startWith, switchMap } from 'rxjs';
import { ArticlesApi, ContactsApi, OrdersApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { applyServerErrors, errorMessage } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import {
  ArticleOption,
  ContactOption,
  CURRENCY,
  DeliveryNote,
  deliveryNoteNumber,
  invoiceNumber,
  Order,
  orderNumber,
  Permissions,
  quoteNumber,
  roundMoney,
  SaleKind,
  saleNumber,
  SaveOrderRequest,
  VAT_RATE,
} from '../../core/models';
import { DeliveryNoteDialog, DeliveryNoteDialogData } from '../billing/delivery-note-dialog';
import { PaymentFields, paymentGroup, paymentRequest } from './payment';

const PRICE = [Validators.required, Validators.min(0), Validators.max(1_000_000_000), Validators.pattern(/^\d+(\.\d{1,3})?$/)];
const QUANTITY = [Validators.required, Validators.min(1), Validators.max(1_000_000), Validators.pattern(/^\d+$/)];

type LineGroup = FormGroup<{
  articleId: FormControl<number>;
  reference: FormControl<string>;
  name: FormControl<string>;
  quantity: FormControl<number>;
  unitPrice: FormControl<number>;
}>;

/** Today in the browser's time zone, as the API's yyyy-mm-dd date. */
function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-order-form',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatIconModule,
    MatSnackBarModule,
    PaymentFields,
    TranslatePipe,
  ],
  templateUrl: './order-form.html',
  styleUrl: './order-form.scss',
})
export class OrderForm implements OnInit {
  private readonly api = inject(OrdersApi);
  private readonly articlesApi = inject(ArticlesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);

  /** Route parameter; absent when creating. */
  readonly id = input<string>();
  /** Query parameter when creating: Quote starts a quote. */
  readonly kind = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly invoiceNumber = invoiceNumber;
  protected readonly deliveryNoteNumber = deliveryNoteNumber;
  protected readonly orderNumber = orderNumber;
  protected readonly quoteNumber = quoteNumber;
  protected readonly canWrite = computed(() => this.auth.can(Permissions.ordersWrite));
  protected readonly canReadDeliveries = computed(() => this.auth.can(Permissions.deliveriesRead));
  protected readonly canWriteDeliveries = computed(() => this.auth.can(Permissions.deliveriesWrite));
  protected readonly canReadInvoices = computed(() => this.auth.can(Permissions.invoicesRead));
  /** What a new sale will be; a saved one keeps its kind. */
  protected readonly newKind = signal<SaleKind>('Order');
  protected readonly saleKind = computed<SaleKind>(() => this.order()?.kind ?? this.newKind());
  protected readonly isQuote = computed(() => this.saleKind() === 'Quote');
  /** An invoiced or delivered order, or a quote turned into an order, is frozen. */
  protected readonly locked = computed(
    () => !!this.order()?.invoiceId || !!this.order()?.deliveryNoteId || !!this.order()?.convertedOrderId,
  );
  protected readonly editable = computed(() => this.canWrite() && !this.locked());
  protected readonly title = computed(() => {
    const order = this.order();
    if (!this.id()) return this.i18n.t(this.isQuote() ? 'New quote' : 'New order');
    if (!order) return '';
    const number = saleNumber(order);
    return this.editable() ? this.i18n.t('Edit {number}', { number }) : number;
  });

  protected readonly lines = new FormArray<LineGroup>([], Validators.required);
  protected readonly payment = paymentGroup(() => this.totals().total);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    orderDate: [today(), Validators.required],
    customerId: [null as number | null],
    notes: ['', Validators.maxLength(1000)],
    lines: this.lines,
    payment: this.payment,
  });

  protected readonly order = signal<Order | null>(null);
  protected readonly customers = signal<ContactOption[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loadFailed = signal(false);

  /** Stock on hand for articles picked in this visit, so a line can warn before the API refuses it. */
  private readonly inStock = signal(new Map<number, number>());

  protected readonly articleSearch = new FormControl('', { nonNullable: true });
  protected readonly articleOptions = toSignal(
    this.articleSearch.valueChanges.pipe(
      startWith(''),
      filter((value) => typeof value === 'string'),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((search) => this.articlesApi.options(search.trim()).pipe(catchError(() => of([])))),
    ),
    { initialValue: [] as ArticleOption[] },
  );

  private readonly lineValues = toSignal(this.lines.valueChanges.pipe(map(() => this.lines.getRawValue())), {
    initialValue: [],
  });

  protected readonly totals = computed(() => {
    const rate = this.order()?.vatRate ?? VAT_RATE;
    const subtotal = roundMoney(
      this.lineValues().reduce((sum, line) => sum + (Number(line.quantity) || 0) * roundMoney(Number(line.unitPrice) || 0), 0),
    );
    const vatAmount = roundMoney(subtotal * rate);
    return { rate, subtotal, vatAmount, total: roundMoney(subtotal + vatAmount) };
  });

  constructor() {
    // The partial payment limit depends on the total, so it is checked again whenever the lines change.
    this.lines.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.payment.controls.amountPaid.updateValueAndValidity({ emitEvent: false }));
  }

  ngOnInit(): void {
    this.contactsApi.customerOptions().subscribe({
      next: (customers) => this.customers.set(customers),
      error: (error) => this.error.set(errorMessage(error)),
    });
    this.newKind.set(this.kind() === 'Quote' ? 'Quote' : 'Order');

    if (!this.canWrite()) {
      this.form.disable();
      this.articleSearch.disable();
    }

    // A quote links to its order and back, which opens this same page with another id.
    this.route.paramMap.pipe(map((params) => params.get('id'))).subscribe((id) => {
      if (id) this.load(Number(id));
    });
  }

  private load(id: number): void {
    this.order.set(null);
    this.error.set(null);
    this.loadFailed.set(false);
    this.lines.clear({ emitEvent: false });
    if (this.canWrite()) {
      this.form.enable();
      this.articleSearch.enable();
    }
    this.api.get(id).subscribe({
      next: (order) => {
        this.order.set(order);
        for (const line of order.lines) this.lines.push(this.lineGroup(line), { emitEvent: false });
        this.form.reset({
          orderDate: order.orderDate,
          customerId: order.customer?.id ?? null,
          notes: order.notes ?? '',
          lines: this.lines.getRawValue(),
          payment: {
            paymentStatus: order.paymentStatus,
            amountPaid: order.paymentStatus === 'PartiallyPaid' ? order.amountPaid : 0,
          },
        });
        if (!this.editable()) {
          this.form.disable();
          this.articleSearch.disable();
        }
      },
      error: (error) => {
        this.loadFailed.set(true);
        this.error.set(error.status === 404 ? 'This sale no longer exists.' : errorMessage(error));
      },
    });
  }

  /** Makes an order from this quote, then opens it. */
  protected convert(): void {
    const quote = this.order()!;
    this.busy.set(true);
    this.api.convert(quote.id).subscribe({
      next: (order) => {
        this.busy.set(false);
        this.snackBar.open(
          this.i18n.t('{quote} was turned into order {order}.', { quote: saleNumber(quote), order: orderNumber(order.id) }),
          undefined,
          { duration: 4000 },
        );
        void this.router.navigate(['/orders', order.id]);
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(errorMessage(error));
      },
    });
  }

  /** Makes the delivery note for this order, then opens it to print. */
  protected createDeliveryNote(): void {
    const order = this.order()!;
    const data: DeliveryNoteDialogData = { order: { id: order.id, customerName: order.customer?.name ?? null } };
    this.dialog
      .open<DeliveryNoteDialog, DeliveryNoteDialogData, DeliveryNote>(DeliveryNoteDialog, { data, width: '520px' })
      .afterClosed()
      .subscribe((created) => {
        if (created) void this.router.navigate(['/delivery-notes', created.id, 'print']);
      });
  }

  protected displayArticle(article: ArticleOption | string | null): string {
    return typeof article === 'string' ? article : '';
  }

  /** Adds the chosen article, or one more of it when it is already on the order. */
  protected addArticle(event: MatAutocompleteSelectedEvent): void {
    const article = event.option.value as ArticleOption;
    this.inStock.update((stock) => new Map(stock).set(article.id, article.quantity));

    const existing = this.lines.controls.find((line) => line.controls.articleId.value === article.id);
    if (existing) {
      existing.controls.quantity.setValue(Number(existing.controls.quantity.value) + 1);
    } else {
      this.lines.push(
        this.lineGroup({
          articleId: article.id,
          reference: article.reference,
          name: article.name,
          quantity: 1,
          unitPrice: article.salePrice,
        }),
      );
    }
    this.articleSearch.setValue('');
    if (this.error() === 'Add at least one article.') this.error.set(null);
  }

  protected removeLine(index: number): void {
    this.lines.removeAt(index);
    this.lines.markAsTouched();
  }

  protected lineTotal(line: LineGroup): number {
    return (Number(line.controls.quantity.value) || 0) * roundMoney(Number(line.controls.unitPrice.value) || 0);
  }

  /**
   * How many units this line can have when it is delivered: stock on hand, plus what this order already took when
   * its stock is out. Unknown until the article is picked in this visit.
   */
  protected available(line: LineGroup): number | null {
    const articleId = line.controls.articleId.value;
    const onHand = this.inStock().get(articleId);
    if (onHand === undefined) return null;
    const order = this.order();
    const held = order?.stockOut
      ? order.lines.filter((l) => l.articleId === articleId).reduce((sum, l) => sum + l.quantity, 0)
      : 0;
    return onHand + held;
  }

  protected save(print = false): void {
    if (this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      if (this.lines.length === 0) this.error.set('Add at least one article.');
      return;
    }
    const value = this.form.getRawValue();
    const request: SaveOrderRequest = {
      orderDate: value.orderDate,
      customerId: value.customerId,
      notes: value.notes || null,
      lines: value.lines.map((line) => ({
        articleId: line.articleId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
      })),
      ...paymentRequest(this.payment),
      kind: this.saleKind(),
    };
    const existing = this.order();

    this.busy.set(true);
    this.error.set(null);
    const save = existing ? this.api.update(existing.id, request) : this.api.create(request);
    save.subscribe({
      next: (saved) => {
        this.snackBar.open(this.i18n.t('{name} was saved.', { name: saleNumber(saved) }), undefined, { duration: 3000 });
        void this.router.navigate(print ? ['/orders', saved.id, 'print'] : ['/orders'], {
          queryParams: print ? { print: true } : {},
        });
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(applyServerErrors(this.form, error));
      },
    });
  }

  private lineGroup(line: { articleId: number; reference: string; name: string; quantity: number; unitPrice: number }): LineGroup {
    return new FormGroup({
      articleId: new FormControl(line.articleId, { nonNullable: true }),
      reference: new FormControl(line.reference, { nonNullable: true }),
      name: new FormControl(line.name, { nonNullable: true }),
      quantity: new FormControl(line.quantity, { nonNullable: true, validators: QUANTITY }),
      unitPrice: new FormControl(line.unitPrice, { nonNullable: true, validators: PRICE }),
    });
  }
}
