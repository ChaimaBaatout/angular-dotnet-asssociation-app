import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { catchError, debounceTime, EMPTY, Subject, switchMap, tap } from 'rxjs';
import { ContactsApi, InvoicesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage, serverErrorText } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import {
  ContactOption,
  CURRENCY,
  invoiceNumber,
  InvoiceSummary,
  OrderStats,
  PAYMENT_STATUSES,
  paymentLabel,
  PaymentStatus,
  Permissions,
} from '../../core/models';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs';
import { PaymentDialog, PaymentDialogData } from '../orders/payment';
import { paymentClass } from './billing';

@Component({
  selector: 'app-invoice-list',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    MatTableModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatDialogModule,
    MatSnackBarModule,
    MatProgressBarModule,
    TranslatePipe,
  ],
  template: `
    <header class="page-header">
      <h1>{{ 'Invoices' | t }}</h1>
      @if (canWrite()) {
        <a matButton="filled" routerLink="new">
          <mat-icon>add</mat-icon>
          {{ 'New invoice' | t }}
        </a>
      }
    </header>

    @if (stats(); as s) {
      <p class="summary muted">
        @if (s.outstanding) {
          {{
            (s.outstanding === 1 ? '1 invoice is not fully paid' : '{count} invoices are not fully paid')
              | t: { count: (s.outstanding | number) }
          }}
          ·
          <strong>{{ '{amount} still due' | t: { amount: (s.amountDue | number: '1.3-3') + ' ' + currency } }}</strong>
        } @else {
          {{ 'Every invoice is paid.' | t }}
        }
      </p>
    }

    <form class="filters" [formGroup]="filters">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-label>{{ 'Search invoice, order or customer' | t }}</mat-label>
        <mat-icon matPrefix>search</mat-icon>
        <input matInput formControlName="search" type="search" />
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ 'Payment' | t }}</mat-label>
        <mat-select formControlName="paymentStatus">
          <mat-option [value]="null">{{ 'All' | t }}</mat-option>
          @for (status of statuses; track status.value) {
            <mat-option [value]="status.value">{{ status.label | t }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ 'Customer' | t }}</mat-label>
        <mat-select formControlName="customerId">
          <mat-option [value]="null">{{ 'All customers' | t }}</mat-option>
          @for (customer of customers(); track customer.id) {
            <mat-option [value]="customer.id">{{ customer.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </form>

    @if (error(); as message) {
      <p class="form-error" role="alert">{{ message | t }}</p>
    }

    <div class="table-panel">
      @if (loading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <table mat-table class="responsive-table" [dataSource]="invoices()">
        <ng-container matColumnDef="invoice">
          <th mat-header-cell *matHeaderCellDef>{{ 'Invoice' | t }}</th>
          <td mat-cell *matCellDef="let invoice" data-label="">
            <div class="cell-stack">
              <a class="cell-link" [routerLink]="[invoice.id]">{{ number(invoice.id) }}</a>
              <span class="muted">
                {{ invoice.invoiceDate | date: 'mediumDate' }} ·
                {{ (invoice.orderCount === 1 ? '1 order' : '{count} orders') | t: { count: invoice.orderCount } }}
              </span>
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="customer">
          <th mat-header-cell *matHeaderCellDef>{{ 'Customer' | t }}</th>
          <td mat-cell *matCellDef="let invoice" [attr.data-label]="'Customer' | t">{{ invoice.customerName }}</td>
        </ng-container>

        <ng-container matColumnDef="total">
          <th mat-header-cell *matHeaderCellDef>{{ 'Total incl. VAT' | t }}</th>
          <td mat-cell *matCellDef="let invoice" [attr.data-label]="'Total' | t">
            <div class="cell-stack">
              <span class="amount">{{ invoice.netTotal | number: '1.3-3' }} {{ currency }}</span>
              @if (invoice.returnedTotal) {
                <span class="muted amount">
                  {{ 'After {amount} of returns' | t: { amount: (invoice.returnedTotal | number: '1.3-3') } }}
                </span>
              }
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="payment">
          <th mat-header-cell *matHeaderCellDef>{{ 'Payment' | t }}</th>
          <td mat-cell *matCellDef="let invoice" [attr.data-label]="'Payment' | t">
            <span class="payment">
              @if (canWrite()) {
                <button
                  type="button"
                  class="status"
                  [class]="paymentClass(invoice.paymentStatus)"
                  [attr.aria-label]="
                    '{status}. Change payment for {number}'
                      | t: { status: (paymentLabel(invoice.paymentStatus) | t), number: number(invoice.id) }
                  "
                  (click)="editPayment(invoice)"
                >
                  {{ paymentLabel(invoice.paymentStatus) | t }}
                </button>
              } @else {
                <span class="status" [class]="paymentClass(invoice.paymentStatus)">
                  {{ paymentLabel(invoice.paymentStatus) | t }}
                </span>
              }
              @if (invoice.paymentStatus === 'PartiallyPaid') {
                <span class="muted amount">{{ '{amount} due' | t: { amount: (invoice.amountDue | number: '1.3-3') } }}</span>
              }
              @if (invoice.refundDue) {
                <span class="muted amount">
                  {{ '{amount} to refund' | t: { amount: (invoice.refundDue | number: '1.3-3') } }}
                </span>
              }
            </span>
          </td>
        </ng-container>

        <ng-container matColumnDef="actions">
          <th mat-header-cell *matHeaderCellDef>
            <span class="cdk-visually-hidden">{{ 'Actions' | t }}</span>
          </th>
          <td mat-cell *matCellDef="let invoice" class="actions-cell">
            <button
              matIconButton
              [matMenuTriggerFor]="menu"
              [attr.aria-label]="'Actions for {name}' | t: { name: number(invoice.id) }"
            >
              <mat-icon>more_vert</mat-icon>
            </button>
            <mat-menu #menu="matMenu" xPosition="before">
              <a mat-menu-item [routerLink]="[invoice.id]">
                <mat-icon>visibility</mat-icon>
                <span>{{ 'View' | t }}</span>
              </a>
              <a mat-menu-item [routerLink]="[invoice.id, 'print']" [queryParams]="{ print: true }">
                <mat-icon>print</mat-icon>
                <span>{{ 'Print or save as PDF' | t }}</span>
              </a>
              @if (canWrite()) {
                <button mat-menu-item (click)="editPayment(invoice)">
                  <mat-icon>payments</mat-icon>
                  <span>{{ 'Record payment' | t }}</span>
                </button>
                <a mat-menu-item routerLink="/credit-notes/new" [queryParams]="{ invoiceId: invoice.id }">
                  <mat-icon>assignment_return</mat-icon>
                  <span>{{ 'Return articles' | t }}</span>
                </a>
                <button mat-menu-item (click)="delete(invoice)">
                  <mat-icon>delete</mat-icon>
                  <span>{{ 'Delete' | t }}</span>
                </button>
              }
            </mat-menu>
          </td>
        </ng-container>

        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr mat-row *matRowDef="let row; columns: columns"></tr>
      </table>

      @if (!loading() && invoices().length === 0 && !error()) {
        <p class="empty-state">{{ 'No invoices match these filters.' | t }}</p>
      }

      <mat-paginator
        [length]="total()"
        [pageIndex]="page()"
        [pageSize]="pageSize()"
        [pageSizeOptions]="[10, 20, 50, 100]"
        (page)="onPage($event)"
        [attr.aria-label]="'Invoice pages' | t"
      />
    </div>
  `,
  styleUrl: './billing-list.scss',
})
export class InvoiceList implements OnInit {
  private readonly api = inject(InvoicesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18n);

  protected readonly currency = CURRENCY;
  protected readonly number = invoiceNumber;
  protected readonly paymentLabel = paymentLabel;
  protected readonly paymentClass = paymentClass;
  protected readonly statuses = PAYMENT_STATUSES;
  protected readonly columns = ['invoice', 'customer', 'total', 'payment', 'actions'];
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    search: [''],
    paymentStatus: [null as PaymentStatus | null],
    customerId: [null as number | null],
  });

  protected readonly invoices = signal<InvoiceSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(0);
  protected readonly pageSize = signal(20);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly stats = signal<OrderStats | null>(null);
  protected readonly customers = signal<ContactOption[]>([]);
  protected readonly canWrite = computed(() => this.auth.can(Permissions.invoicesWrite));

  private readonly reload$ = new Subject<void>();

  constructor() {
    this.reload$
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(() =>
          this.api.list({ ...this.filters.getRawValue(), page: this.page() + 1, pageSize: this.pageSize() }).pipe(
            catchError((error) => {
              this.error.set(errorMessage(error));
              this.loading.set(false);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        this.error.set(null);
        this.invoices.set(result.items);
        this.total.set(result.total);
        this.loading.set(false);
      });

    this.filters.valueChanges.pipe(debounceTime(300), takeUntilDestroyed()).subscribe(() => {
      this.page.set(0);
      this.reload$.next();
    });
  }

  ngOnInit(): void {
    this.reload();
    this.contactsApi.customerOptions().subscribe({ next: (customers) => this.customers.set(customers), error: () => {} });
  }

  protected onPage(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload$.next();
  }

  protected editPayment(invoice: InvoiceSummary): void {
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
        if (!saved) return;
        this.notify(this.i18n.t('Payment for {number} was saved.', { number: data.number }));
        this.reload();
      });
  }

  protected delete(invoice: InvoiceSummary): void {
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
          next: () => {
            this.notify(this.i18n.t('{name} was deleted.', { name: invoiceNumber(invoice.id) }));
            if (this.invoices().length === 1 && this.page() > 0) this.page.update((p) => p - 1);
            this.reload();
          },
          error: (error) => this.notify(this.i18n.t(serverErrorText(error))),
        });
      });
  }

  private reload(): void {
    this.reload$.next();
    this.api.stats().subscribe((stats) => this.stats.set(stats));
  }

  private notify(message: string): void {
    this.snackBar.open(message, undefined, { duration: 5000 });
  }
}
