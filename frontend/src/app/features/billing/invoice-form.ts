import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { ContactsApi, InvoicesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { applyServerErrors, errorMessage, serverErrorText } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import {
  ContactOption,
  creditNoteNumber,
  CURRENCY,
  deliveryNoteNumber,
  Invoice,
  invoiceNumber,
  OrderOption,
  orderNumber,
  paymentLabel,
  Permissions,
  roundMoney,
  STAMP_DUTY,
} from '../../core/models';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs';
import { PaymentDialog, PaymentDialogData } from '../orders/payment';
import { paymentClass, today } from './billing';

/**
 * Without an id, makes an invoice from a customer's orders not yet invoiced. With one, shows the invoice: its orders,
 * returns and payment, and lets the date and notes change.
 */
@Component({
  selector: 'app-invoice-form',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
    TranslatePipe,
  ],
  templateUrl: './invoice-form.html',
  styleUrls: ['../orders/order-form.scss', './invoice-form.scss'],
})
export class InvoiceForm implements OnInit {
  private readonly api = inject(InvoicesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  /** Route parameter; absent when creating. */
  readonly id = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly orderNumber = orderNumber;
  protected readonly deliveryNoteNumber = deliveryNoteNumber;
  protected readonly creditNoteNumber = creditNoteNumber;
  protected readonly paymentLabel = paymentLabel;
  protected readonly paymentClass = paymentClass;
  protected readonly stampDuty = STAMP_DUTY;
  protected readonly canWrite = computed(() => this.auth.can(Permissions.invoicesWrite));
  protected readonly canReadOrders = computed(() => this.auth.can(Permissions.ordersRead));

  protected readonly form = inject(FormBuilder).nonNullable.group({
    customerId: [null as number | null, Validators.required],
    invoiceDate: [today(), Validators.required],
    notes: ['', Validators.maxLength(1000)],
  });

  protected readonly invoice = signal<Invoice | null>(null);
  protected readonly customers = signal<ContactOption[]>([]);
  protected readonly billable = signal<OrderOption[] | null>(null);
  protected readonly selected = signal(new Set<number>());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loadFailed = signal(false);

  protected readonly title = computed(() => {
    const id = this.id();
    return id ? invoiceNumber(Number(id)) : this.i18n.t('New invoice');
  });

  /** The new invoice's totals from the chosen orders, as the API will compute them. */
  protected readonly draft = computed(() => {
    const chosen = (this.billable() ?? []).filter((o) => this.selected().has(o.id));
    const subtotal = roundMoney(chosen.reduce((sum, o) => sum + o.subtotal, 0));
    const vatAmount = roundMoney(chosen.reduce((sum, o) => sum + o.vatAmount, 0));
    const paid = roundMoney(chosen.reduce((sum, o) => sum + o.amountPaid, 0));
    const total = roundMoney(subtotal + vatAmount + STAMP_DUTY);
    return { count: chosen.length, subtotal, vatAmount, total, paid, due: roundMoney(total - paid) };
  });

  protected readonly allSelected = computed(() => {
    const orders = this.billable() ?? [];
    return orders.length > 0 && orders.every((o) => this.selected().has(o.id));
  });

  constructor() {
    this.form.controls.customerId.valueChanges.pipe(takeUntilDestroyed()).subscribe((customerId) => {
      if (this.id()) return;
      this.billable.set(null);
      this.selected.set(new Set());
      if (customerId == null) return;
      this.api.billableOrders(customerId).subscribe({
        next: (orders) => {
          this.billable.set(orders);
          // Usually every order not invoiced yet goes on the invoice.
          this.selected.set(new Set(orders.map((o) => o.id)));
        },
        error: (error) => this.error.set(errorMessage(error)),
      });
    });
  }

  ngOnInit(): void {
    const id = this.id();
    if (!id) {
      this.contactsApi.customerOptions().subscribe({
        next: (customers) => this.customers.set(customers),
        error: (error) => this.error.set(errorMessage(error)),
      });
      return;
    }
    this.form.controls.customerId.disable();
    if (!this.canWrite()) this.form.disable();
    this.load(Number(id));
  }

  protected toggle(orderId: number, checked: boolean): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (checked) next.add(orderId);
      else next.delete(orderId);
      return next;
    });
    if (checked && this.error() === 'Choose at least one order.') this.error.set(null);
  }

  protected toggleAll(checked: boolean): void {
    this.selected.set(new Set(checked ? (this.billable() ?? []).map((o) => o.id) : []));
  }

  protected create(print = false): void {
    if (this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.selected().size === 0) {
      this.error.set('Choose at least one order.');
      return;
    }
    const value = this.form.getRawValue();
    this.busy.set(true);
    this.error.set(null);
    this.api
      .create({
        customerId: value.customerId!,
        invoiceDate: value.invoiceDate,
        notes: value.notes.trim() || null,
        // In the order they are listed, oldest first, as the invoice prints them.
        orderIds: (this.billable() ?? []).filter((o) => this.selected().has(o.id)).map((o) => o.id),
      })
      .subscribe({
        next: (created) => {
          this.snackBar.open(this.i18n.t('{name} was created.', { name: invoiceNumber(created.id) }), undefined, {
            duration: 3000,
          });
          void this.router.navigate(print ? ['/invoices', created.id, 'print'] : ['/invoices', created.id], {
            queryParams: print ? { print: true } : {},
          });
        },
        error: (error) => {
          this.busy.set(false);
          this.error.set(applyServerErrors(this.form, error));
        },
      });
  }

  protected saveDetails(): void {
    const invoice = this.invoice();
    if (!invoice || this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.busy.set(true);
    this.error.set(null);
    this.api.update(invoice.id, { invoiceDate: value.invoiceDate, notes: value.notes.trim() || null }).subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.show(saved);
        this.snackBar.open(this.i18n.t('{name} was saved.', { name: invoiceNumber(saved.id) }), undefined, { duration: 3000 });
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(applyServerErrors(this.form, error));
      },
    });
  }

  protected editPayment(): void {
    const invoice = this.invoice()!;
    const data: PaymentDialogData = {
      number: invoiceNumber(invoice.id),
      total: invoice.netTotal,
      paymentStatus: invoice.paymentStatus,
      amountPaid: invoice.amountPaid,
      save: (request) => this.api.updatePayment(invoice.id, request),
    };
    this.dialog
      .open<PaymentDialog, PaymentDialogData, boolean>(PaymentDialog, { data, width: '440px' })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.load(invoice.id);
      });
  }

  protected delete(): void {
    const invoice = this.invoice()!;
    const data: ConfirmDialogData = {
      title: this.i18n.t('Delete invoice?'),
      message: this.i18n.t(
        '{number} will be deleted and its orders can be changed and invoiced again. They keep what was paid on them before.',
        { number: invoiceNumber(invoice.id) },
      ),
      confirmLabel: this.i18n.t('Delete'),
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.api.delete(invoice.id).subscribe({
          next: () => void this.router.navigate(['/invoices']),
          error: (error) => this.error.set(serverErrorText(error)),
        });
      });
  }

  private load(id: number): void {
    this.api.get(id).subscribe({
      next: (invoice) => this.show(invoice),
      error: (error) => {
        this.loadFailed.set(true);
        this.error.set(error.status === 404 ? 'This invoice no longer exists.' : errorMessage(error));
      },
    });
  }

  private show(invoice: Invoice): void {
    this.invoice.set(invoice);
    this.form.reset({ customerId: invoice.customer.id, invoiceDate: invoice.invoiceDate, notes: invoice.notes ?? '' });
  }
}
