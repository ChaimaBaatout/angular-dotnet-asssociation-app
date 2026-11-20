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
import { ContactsApi, PurchasesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import {
  ContactOption,
  CURRENCY,
  paymentLabel,
  paymentStatuses,
  PaymentStatus,
  Permissions,
  purchaseNumber,
  PurchaseStats,
  PurchaseSummary,
} from '../../core/models';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs';
import { PaymentDialog, PaymentDialogData } from '../orders/payment';

@Component({
  selector: 'app-purchase-list',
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
  templateUrl: './purchase-list.html',
  styles: `
    .summary {
      margin: -8px 0 16px;
    }

    .filters {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }

    .search {
      grid-column: span 2;
    }

    .amount {
      white-space: nowrap;
    }

    .payment {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
    }

    button.status {
      border: 0;
      cursor: pointer;

      &:hover,
      &:focus-visible {
        outline: 2px solid var(--mat-sys-primary);
        outline-offset: 1px;
      }
    }

    @media (max-width: 599.98px) {
      .search {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class PurchaseList implements OnInit {
  private readonly api = inject(PurchasesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18n);

  protected readonly currency = CURRENCY;
  protected readonly number = purchaseNumber;
  protected readonly paymentLabel = (status: PaymentStatus) => paymentLabel(status, 'purchase');
  protected readonly statuses = paymentStatuses('purchase');
  protected readonly columns = ['purchase', 'supplier', 'total', 'payment', 'actions'];
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    search: [''],
    paymentStatus: [null as PaymentStatus | null],
    supplierId: [null as number | null],
  });

  protected readonly purchases = signal<PurchaseSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(0);
  protected readonly pageSize = signal(20);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly stats = signal<PurchaseStats | null>(null);
  protected readonly suppliers = signal<ContactOption[]>([]);
  protected readonly canWrite = computed(() => this.auth.can(Permissions.purchasesWrite));

  private readonly reload$ = new Subject<void>();

  constructor() {
    this.reload$
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(() =>
          this.api
            .list({ ...this.filters.getRawValue(), page: this.page() + 1, pageSize: this.pageSize() })
            .pipe(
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
        this.purchases.set(result.items);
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
    this.contactsApi.supplierOptions().subscribe((suppliers) => this.suppliers.set(suppliers));
  }

  protected statusClass(status: PaymentStatus): string {
    return status === 'Paid' ? 'active' : status === 'PartiallyPaid' ? 'low' : 'warn';
  }

  protected onPage(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload$.next();
  }

  protected editPayment(purchase: PurchaseSummary): void {
    const data: PaymentDialogData = {
      number: purchaseNumber(purchase.id),
      total: purchase.total,
      paymentStatus: purchase.paymentStatus,
      amountPaid: purchase.amountPaid,
      context: 'purchase',
      save: (request) => this.api.updatePayment(purchase.id, request),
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

  protected delete(purchase: PurchaseSummary): void {
    const data: ConfirmDialogData = {
      title: this.i18n.t('Delete purchase?'),
      message: this.i18n.t(
        '{number} will be permanently deleted and its articles taken back out of stock. This cannot be undone.',
        { number: purchaseNumber(purchase.id) },
      ),
      confirmLabel: this.i18n.t('Delete'),
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.api.delete(purchase.id).subscribe({
          next: () => {
            this.notify(this.i18n.t('{name} was deleted.', { name: purchaseNumber(purchase.id) }));
            if (this.purchases().length === 1 && this.page() > 0) this.page.update((p) => p - 1);
            this.reload();
          },
          error: (error) => this.notify(this.i18n.t(errorMessage(error))),
        });
      });
  }

  /** Reloads the page of purchases and the amount still owed, which every change can affect. */
  private reload(): void {
    this.reload$.next();
    this.api.stats().subscribe((stats) => this.stats.set(stats));
  }

  private notify(message: string): void {
    this.snackBar.open(message, undefined, { duration: 5000 });
  }
}
