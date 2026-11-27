import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, filter, map, of, startWith, switchMap } from 'rxjs';
import { CreditNotesApi, InvoicesApi } from '../../core/api';
import { applyServerErrors, errorMessage } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import {
  creditNoteNumber,
  CURRENCY,
  Invoice,
  invoiceNumber,
  InvoiceSummary,
  orderNumber,
  ReturnableLine,
  roundMoney,
} from '../../core/models';
import { today } from './billing';

/** Makes a return invoice: choose an invoice, then how many of each of its articles come back. */
@Component({
  selector: 'app-credit-note-form',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSnackBarModule,
    TranslatePipe,
  ],
  templateUrl: './credit-note-form.html',
  styleUrls: ['../orders/order-form.scss', './invoice-form.scss', './credit-note-form.scss'],
})
export class CreditNoteForm implements OnInit {
  private readonly api = inject(CreditNotesApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  /** Query parameter: the invoice to return articles from. */
  readonly invoiceId = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly invoiceNumber = invoiceNumber;
  protected readonly orderNumber = orderNumber;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    creditNoteDate: [today(), Validators.required],
    reason: ['', Validators.maxLength(1000)],
  });

  protected readonly invoice = signal<Invoice | null>(null);
  protected readonly lines = signal<ReturnableLine[]>([]);
  /** Quantity typed for each order line; missing means none. */
  protected readonly quantities = signal(new Map<number, number>());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly invoiceSearch = new FormControl('', { nonNullable: true });
  protected readonly invoiceOptions = toSignal(
    this.invoiceSearch.valueChanges.pipe(
      startWith(''),
      filter((value) => typeof value === 'string'),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((search) =>
        this.invoicesApi.list({ search: search.trim(), page: 1, pageSize: 10 }).pipe(
          map((result) => result.items),
          catchError(() => of([] as InvoiceSummary[])),
        ),
      ),
    ),
    { initialValue: [] as InvoiceSummary[] },
  );

  /** Every quantity is a whole number within what can still be returned. */
  protected readonly invalidLines = computed(() =>
    this.lines().filter((line) => {
      const quantity = this.quantities().get(line.orderLineId) ?? 0;
      return !Number.isInteger(quantity) || quantity < 0 || quantity > line.returnable;
    }),
  );

  /** The totals as the API computes them: VAT rounded once per rate. */
  protected readonly totals = computed(() => {
    const byRate = new Map<number, number>();
    let count = 0;
    for (const line of this.lines()) {
      const quantity = this.quantities().get(line.orderLineId) ?? 0;
      if (!quantity) continue;
      count += quantity;
      byRate.set(line.vatRate, (byRate.get(line.vatRate) ?? 0) + quantity * line.unitPrice);
    }
    const subtotal = roundMoney([...byRate.values()].reduce((a, b) => a + b, 0));
    const vatAmount = roundMoney([...byRate].reduce((sum, [rate, amount]) => sum + roundMoney(amount * rate), 0));
    return { count, subtotal, vatAmount, total: roundMoney(subtotal + vatAmount) };
  });

  protected readonly nothingLeft = computed(() => this.lines().length > 0 && this.lines().every((l) => l.returnable === 0));

  ngOnInit(): void {
    const id = Number(this.invoiceId());
    if (id) this.loadInvoice(id);
  }

  protected displayNothing(): string {
    return '';
  }

  protected chooseInvoice(event: MatAutocompleteSelectedEvent): void {
    this.invoiceSearch.setValue('');
    this.loadInvoice((event.option.value as InvoiceSummary).id);
  }

  protected changeInvoice(): void {
    this.invoice.set(null);
    this.lines.set([]);
    this.quantities.set(new Map());
    this.error.set(null);
  }

  protected quantityOf(line: ReturnableLine): number {
    return this.quantities().get(line.orderLineId) ?? 0;
  }

  protected setQuantity(line: ReturnableLine, text: string): void {
    const quantity = text.trim() === '' ? 0 : Number(text);
    this.quantities.update((map) => new Map(map).set(line.orderLineId, quantity));
    if (quantity && this.error() === 'Choose at least one article to return.') this.error.set(null);
  }

  protected returnAll(line: ReturnableLine): void {
    this.quantities.update((map) => new Map(map).set(line.orderLineId, line.returnable));
  }

  protected create(): void {
    const invoice = this.invoice();
    if (!invoice || this.form.invalid || this.invalidLines().length || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    const lines = this.lines()
      .map((line) => ({ orderLineId: line.orderLineId, quantity: this.quantityOf(line) }))
      .filter((line) => line.quantity > 0);
    if (!lines.length) {
      this.error.set('Choose at least one article to return.');
      return;
    }
    const value = this.form.getRawValue();
    this.busy.set(true);
    this.error.set(null);
    this.api
      .create({ invoiceId: invoice.id, creditNoteDate: value.creditNoteDate, reason: value.reason.trim() || null, lines })
      .subscribe({
        next: (created) => {
          this.snackBar.open(this.i18n.t('{name} was created.', { name: creditNoteNumber(created.id) }), undefined, {
            duration: 3000,
          });
          void this.router.navigate(['/credit-notes', created.id, 'print']);
        },
        error: (error) => {
          this.busy.set(false);
          this.error.set(applyServerErrors(this.form, error));
        },
      });
  }

  private loadInvoice(id: number): void {
    this.error.set(null);
    this.invoicesApi.get(id).subscribe({
      next: (invoice) => {
        this.invoice.set(invoice);
        this.quantities.set(new Map());
        this.api.returnable(id).subscribe({
          next: (lines) => this.lines.set(lines),
          error: (error) => this.error.set(errorMessage(error)),
        });
      },
      error: (error) => this.error.set(error.status === 404 ? 'This invoice no longer exists.' : errorMessage(error)),
    });
  }
}
