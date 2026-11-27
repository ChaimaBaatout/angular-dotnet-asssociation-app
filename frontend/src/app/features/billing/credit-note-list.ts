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
import { ContactsApi, CreditNotesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage, serverErrorText } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import { ContactOption, creditNoteNumber, CreditNoteSummary, CURRENCY, invoiceNumber, Permissions } from '../../core/models';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs';

@Component({
  selector: 'app-credit-note-list',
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
      <h1>{{ 'Return invoices' | t }}</h1>
      @if (canWrite()) {
        <a matButton="filled" routerLink="new">
          <mat-icon>add</mat-icon>
          {{ 'New return invoice' | t }}
        </a>
      }
    </header>
    <p class="muted intro">
      {{ 'Articles a customer brings back from an invoice. They go back in stock and are taken off what the customer owes.' | t }}
    </p>

    <form class="filters" [formGroup]="filters">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-label>{{ 'Search number, invoice or customer' | t }}</mat-label>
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
          <th mat-header-cell *matHeaderCellDef>{{ 'Return invoice' | t }}</th>
          <td mat-cell *matCellDef="let note" data-label="">
            <div class="cell-stack">
              <a class="cell-link" [routerLink]="[note.id, 'print']">{{ number(note.id) }}</a>
              <span class="muted">
                {{ note.creditNoteDate | date: 'mediumDate' }} ·
                {{ (note.lineCount === 1 ? '1 line' : '{count} lines') | t: { count: note.lineCount } }}
              </span>
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="invoice">
          <th mat-header-cell *matHeaderCellDef>{{ 'Invoice' | t }}</th>
          <td mat-cell *matCellDef="let note" [attr.data-label]="'Invoice' | t">
            <a class="cell-link" [routerLink]="['/invoices', note.invoiceId]">{{ invoiceNumber(note.invoiceId) }}</a>
          </td>
        </ng-container>

        <ng-container matColumnDef="customer">
          <th mat-header-cell *matHeaderCellDef>{{ 'Customer' | t }}</th>
          <td mat-cell *matCellDef="let note" [attr.data-label]="'Customer' | t">{{ note.customerName }}</td>
        </ng-container>

        <ng-container matColumnDef="total">
          <th mat-header-cell *matHeaderCellDef>{{ 'Total incl. VAT' | t }}</th>
          <td mat-cell *matCellDef="let note" [attr.data-label]="'Total' | t" class="amount">
            {{ note.total | number: '1.3-3' }} {{ currency }}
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
        <p class="empty-state">{{ 'No return invoices match these filters.' | t }}</p>
      }

      <mat-paginator
        [length]="total()"
        [pageIndex]="page()"
        [pageSize]="pageSize()"
        [pageSizeOptions]="[10, 20, 50, 100]"
        (page)="onPage($event)"
        [attr.aria-label]="'Return invoice pages' | t"
      />
    </div>
  `,
  styleUrl: './billing-list.scss',
})
export class CreditNoteList implements OnInit {
  private readonly api = inject(CreditNotesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18n);

  protected readonly currency = CURRENCY;
  protected readonly number = creditNoteNumber;
  protected readonly invoiceNumber = invoiceNumber;
  protected readonly columns = ['note', 'invoice', 'customer', 'total', 'actions'];
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    search: [''],
    customerId: [null as number | null],
  });

  protected readonly notes = signal<CreditNoteSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(0);
  protected readonly pageSize = signal(20);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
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

  protected delete(note: CreditNoteSummary): void {
    const data: ConfirmDialogData = {
      title: this.i18n.t('Delete return invoice?'),
      message: this.i18n.t(
        '{number} will be deleted: its articles come back out of stock and the customer owes its total again on {invoice}.',
        { number: creditNoteNumber(note.id), invoice: invoiceNumber(note.invoiceId) },
      ),
      confirmLabel: this.i18n.t('Delete'),
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.api.delete(note.id).subscribe({
          next: () => {
            this.snackBar.open(this.i18n.t('{name} was deleted.', { name: creditNoteNumber(note.id) }), undefined, {
              duration: 5000,
            });
            if (this.notes().length === 1 && this.page() > 0) this.page.update((p) => p - 1);
            this.reload$.next();
          },
          error: (error) =>
            this.snackBar.open(this.i18n.t(serverErrorText(error)), undefined, { duration: 8000 }),
        });
      });
  }
}
