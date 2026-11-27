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
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, EMPTY, Subject, switchMap, tap } from 'rxjs';
import { ContactsApi, DeliveryNotesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage, serverErrorText } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import {
  ContactOption,
  DeliveryNote,
  deliveryNoteNumber,
  DeliveryNoteSummary,
  invoiceNumber,
  orderNumber,
  Permissions,
} from '../../core/models';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs';
import { DeliveryNoteDialog, DeliveryNoteDialogData } from './delivery-note-dialog';

@Component({
  selector: 'app-delivery-note-list',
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
      <h1>{{ 'Delivery notes' | t }}</h1>
      @if (canWrite()) {
        <button matButton="filled" (click)="create()">
          <mat-icon>add</mat-icon>
          {{ 'New delivery note' | t }}
        </button>
      }
    </header>
    <p class="muted intro">
      {{ 'One delivery note per order, to go with the goods. Stock already left with the order.' | t }}
    </p>

    <form class="filters" [formGroup]="filters">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-label>{{ 'Search number, order or customer' | t }}</mat-label>
        <mat-icon matPrefix>search</mat-icon>
        <input matInput formControlName="search" type="search" />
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
      <table mat-table class="responsive-table" [dataSource]="notes()">
        <ng-container matColumnDef="note">
          <th mat-header-cell *matHeaderCellDef>{{ 'Delivery note' | t }}</th>
          <td mat-cell *matCellDef="let note" data-label="">
            <div class="cell-stack">
              <a class="cell-link" [routerLink]="[note.id, 'print']">{{ number(note.id) }}</a>
              <span class="muted">{{ note.deliveryDate | date: 'mediumDate' }}</span>
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="order">
          <th mat-header-cell *matHeaderCellDef>{{ 'Order' | t }}</th>
          <td mat-cell *matCellDef="let note" [attr.data-label]="'Order' | t">
            <div class="cell-stack">
              @if (canReadOrders()) {
                <a class="cell-link" [routerLink]="['/orders', note.orderId]">{{ orderNumber(note.orderId) }}</a>
              } @else {
                <span>{{ orderNumber(note.orderId) }}</span>
              }
              @if (note.invoiceId) {
                <span class="muted">{{ 'Invoiced on {number}' | t: { number: invoiceNumber(note.invoiceId) } }}</span>
              }
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="customer">
          <th mat-header-cell *matHeaderCellDef>{{ 'Customer' | t }}</th>
          <td mat-cell *matCellDef="let note" [attr.data-label]="'Customer' | t">
            @if (note.customerName) {
              {{ note.customerName }}
            } @else {
              <span class="muted">{{ 'Walk-in customer' | t }}</span>
            }
          </td>
        </ng-container>

        <ng-container matColumnDef="quantity">
          <th mat-header-cell *matHeaderCellDef>{{ 'Articles' | t }}</th>
          <td mat-cell *matCellDef="let note" [attr.data-label]="'Articles' | t">
            {{ (note.quantity === 1 ? '1 unit' : '{count} units') | t: { count: (note.quantity | number) } }}
            <span class="muted">
              · {{ (note.lineCount === 1 ? '1 line' : '{count} lines') | t: { count: note.lineCount } }}
            </span>
          </td>
        </ng-container>

        <ng-container matColumnDef="actions">
          <th mat-header-cell *matHeaderCellDef>
            <span class="cdk-visually-hidden">{{ 'Actions' | t }}</span>
          </th>
          <td mat-cell *matCellDef="let note" class="actions-cell">
            <button
              matIconButton
              [matMenuTriggerFor]="menu"
              [attr.aria-label]="'Actions for {name}' | t: { name: number(note.id) }"
            >
              <mat-icon>more_vert</mat-icon>
            </button>
            <mat-menu #menu="matMenu" xPosition="before">
              <a mat-menu-item [routerLink]="[note.id, 'print']" [queryParams]="{ print: true }">
                <mat-icon>print</mat-icon>
                <span>{{ 'Print or save as PDF' | t }}</span>
              </a>
              @if (canWrite()) {
                <button mat-menu-item (click)="edit(note)">
                  <mat-icon>edit</mat-icon>
                  <span>{{ 'Edit' | t }}</span>
                </button>
                <button mat-menu-item (click)="delete(note)">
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

      @if (!loading() && notes().length === 0 && !error()) {
        <p class="empty-state">{{ 'No delivery notes match these filters.' | t }}</p>
      }

      <mat-paginator
        [length]="total()"
        [pageIndex]="page()"
        [pageSize]="pageSize()"
        [pageSizeOptions]="[10, 20, 50, 100]"
        (page)="onPage($event)"
        [attr.aria-label]="'Delivery note pages' | t"
      />
    </div>
  `,
  styleUrl: './billing-list.scss',
})
export class DeliveryNoteList implements OnInit {
  private readonly api = inject(DeliveryNotesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18n);

  protected readonly number = deliveryNoteNumber;
  protected readonly orderNumber = orderNumber;
  protected readonly invoiceNumber = invoiceNumber;
  protected readonly columns = ['note', 'order', 'customer', 'quantity', 'actions'];
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    search: [''],
    customerId: [null as number | null],
  });

  protected readonly notes = signal<DeliveryNoteSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(0);
  protected readonly pageSize = signal(20);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly customers = signal<ContactOption[]>([]);
  protected readonly canWrite = computed(() => this.auth.can(Permissions.deliveriesWrite));
  protected readonly canReadOrders = computed(() => this.auth.can(Permissions.ordersRead));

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
        this.notes.set(result.items);
        this.total.set(result.total);
        this.loading.set(false);
      });

    this.filters.valueChanges.pipe(debounceTime(300), takeUntilDestroyed()).subscribe(() => {
      this.page.set(0);
      this.reload$.next();
    });
  }

  ngOnInit(): void {
    this.reload$.next();
    this.contactsApi.customerOptions().subscribe({ next: (customers) => this.customers.set(customers), error: () => {} });
  }

  protected onPage(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload$.next();
  }

  protected create(): void {
    this.dialog
      .open<DeliveryNoteDialog, DeliveryNoteDialogData, DeliveryNote>(DeliveryNoteDialog, { data: {}, width: '520px' })
      .afterClosed()
      .subscribe((created) => {
        if (created) void this.router.navigate(['/delivery-notes', created.id, 'print']);
      });
  }

  protected edit(summary: DeliveryNoteSummary): void {
    // The list does not carry the address and notes, so the dialog opens with the full note.
    this.api.get(summary.id).subscribe({
      next: (note) => {
        const data: DeliveryNoteDialogData = {
          note: { ...note, orderId: note.order.id },
          order: { id: note.order.id, customerName: note.order.customer?.name ?? null },
        };
        this.dialog
          .open<DeliveryNoteDialog, DeliveryNoteDialogData, DeliveryNote>(DeliveryNoteDialog, { data, width: '520px' })
          .afterClosed()
          .subscribe((saved) => {
            if (!saved) return;
            this.notify(this.i18n.t('{name} was saved.', { name: deliveryNoteNumber(saved.id) }));
            this.reload$.next();
          });
      },
      error: (error) => this.notify(this.i18n.t(serverErrorText(error))),
    });
  }

  protected delete(note: DeliveryNoteSummary): void {
    const data: ConfirmDialogData = {
      title: this.i18n.t('Delete delivery note?'),
      message: this.i18n.t('{number} will be deleted and its articles put back in stock. Its order {order} can then be changed again.', {
        number: deliveryNoteNumber(note.id),
        order: orderNumber(note.orderId),
      }),
      confirmLabel: this.i18n.t('Delete'),
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.api.delete(note.id).subscribe({
          next: () => {
            this.notify(this.i18n.t('{name} was deleted.', { name: deliveryNoteNumber(note.id) }));
            if (this.notes().length === 1 && this.page() > 0) this.page.update((p) => p - 1);
            this.reload$.next();
          },
          error: (error) => this.notify(this.i18n.t(serverErrorText(error))),
        });
      });
  }

  private notify(message: string): void {
    this.snackBar.open(message, undefined, { duration: 5000 });
  }
}
