import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { catchError, debounceTime, distinctUntilChanged, filter, of, startWith, switchMap } from 'rxjs';
import { DeliveryNotesApi } from '../../core/api';
import { applyServerErrors } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import { CURRENCY, DeliveryNote, deliveryNoteNumber, OrderOption, orderNumber } from '../../core/models';
import { today } from './billing';

/**
 * Creates a delivery note, or edits one when `note` is given. With `order`, the order is already chosen (from the
 * order's page); otherwise the dialog lets the user search for an order without a delivery note.
 */
export interface DeliveryNoteDialogData {
  note?: Pick<DeliveryNote, 'id' | 'deliveryDate' | 'deliveryAddress' | 'notes'> & { orderId: number };
  order?: { id: number; customerName: string | null };
}

@Component({
  selector: 'app-delivery-note-dialog',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    TranslatePipe,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ data.note ? ('Edit {number}' | t: { number: noteNumber(data.note.id) }) : ('New delivery note' | t) }}
    </h2>
    <mat-dialog-content>
      @if (error(); as message) {
        <p class="form-error" role="alert">{{ message | t }}</p>
      }
      <form [formGroup]="form" (ngSubmit)="save()" id="delivery-note-form" novalidate>
        @if (chosen(); as order) {
          <p class="chosen">
            <mat-icon aria-hidden="true">receipt_long</mat-icon>
            <span>
              <strong>{{ orderNumber(order.id) }}</strong>
              · {{ order.customerName ?? ('Walk-in customer' | t) }}
            </span>
            @if (!data.note && !data.order) {
              <button matButton type="button" (click)="chosen.set(null)">{{ 'Change' | t }}</button>
            }
          </p>
        } @else {
          <mat-form-field class="full-width">
            <mat-label>{{ 'Order' | t }}</mat-label>
            <mat-icon matPrefix>search</mat-icon>
            <input
              matInput
              type="search"
              [placeholder]="'Order number or customer' | t"
              [formControl]="orderSearch"
              [matAutocomplete]="orders"
            />
            <mat-autocomplete #orders="matAutocomplete" [displayWith]="displayNothing" (optionSelected)="choose($event)">
              @for (order of orderOptions(); track order.id) {
                <mat-option [value]="order">
                  <span class="option">
                    <strong>{{ orderNumber(order.id) }} · {{ order.customerName ?? ('Walk-in customer' | t) }}</strong>
                    <span class="muted">
                      {{ order.orderDate | date: 'mediumDate' }} ·
                      {{ order.total | number: '1.3-3' }} {{ currency }}
                    </span>
                  </span>
                </mat-option>
              } @empty {
                <mat-option disabled>{{ 'No order without a delivery note matches.' | t }}</mat-option>
              }
            </mat-autocomplete>
            @if (orderMissing()) {
              <mat-hint class="mismatch">{{ 'Choose an order.' | t }}</mat-hint>
            }
          </mat-form-field>
        }

        <mat-form-field class="full-width">
          <mat-label>{{ 'Delivery date' | t }}</mat-label>
          <input matInput type="date" formControlName="deliveryDate" />
          <mat-error>{{ form.controls.deliveryDate.getError('server') ?? ('Enter the delivery date.' | t) }}</mat-error>
        </mat-form-field>
        <mat-form-field class="full-width">
          <mat-label>{{ 'Delivery address (optional)' | t }}</mat-label>
          <textarea matInput formControlName="deliveryAddress" rows="2"></textarea>
          <mat-hint>{{ "Leave empty to use the customer's address" | t }}</mat-hint>
          <mat-error>{{ 'Use {max} characters or fewer.' | t: { max: 500 } }}</mat-error>
        </mat-form-field>
        <mat-form-field class="full-width">
          <mat-label>{{ 'Notes (optional)' | t }}</mat-label>
          <textarea matInput formControlName="notes" rows="2"></textarea>
          <mat-hint>{{ 'Printed on the delivery note' | t }}</mat-hint>
          <mat-error>{{ 'Use {max} characters or fewer.' | t: { max: 1000 } }}</mat-error>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>{{ 'Cancel' | t }}</button>
      <button matButton="filled" type="submit" form="delivery-note-form" [disabled]="busy()">
        {{ (data.note ? 'Save' : 'Create') | t }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .chosen {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 16px;
    }

    .option {
      display: flex;
      flex-direction: column;
      line-height: 1.3;
      padding: 4px 0;
    }

    mat-form-field + mat-form-field {
      margin-top: 4px;
    }
  `,
})
export class DeliveryNoteDialog {
  private readonly api = inject(DeliveryNotesApi);
  private readonly dialogRef = inject<MatDialogRef<DeliveryNoteDialog, DeliveryNote>>(MatDialogRef);
  protected readonly data = inject<DeliveryNoteDialogData>(MAT_DIALOG_DATA);

  protected readonly currency = CURRENCY;
  protected readonly orderNumber = orderNumber;
  protected readonly noteNumber = deliveryNoteNumber;

  protected readonly chosen = signal<{ id: number; customerName: string | null } | null>(
    this.data.order ?? (this.data.note ? { id: this.data.note.orderId, customerName: null } : null),
  );
  protected readonly orderMissing = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    deliveryDate: [this.data.note?.deliveryDate ?? today(), Validators.required],
    deliveryAddress: [this.data.note?.deliveryAddress ?? '', Validators.maxLength(500)],
    notes: [this.data.note?.notes ?? '', Validators.maxLength(1000)],
  });

  protected readonly orderSearch = new FormControl('', { nonNullable: true });
  protected readonly orderOptions = toSignal(
    this.orderSearch.valueChanges.pipe(
      startWith(''),
      filter((value) => typeof value === 'string'),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((search) => this.api.deliverableOrders(search.trim()).pipe(catchError(() => of([])))),
    ),
    { initialValue: [] as OrderOption[] },
  );

  protected displayNothing(): string {
    return '';
  }

  protected choose(event: MatAutocompleteSelectedEvent): void {
    const order = event.option.value as OrderOption;
    this.chosen.set({ id: order.id, customerName: order.customerName });
    this.orderMissing.set(false);
    this.orderSearch.setValue('');
  }

  protected save(): void {
    const order = this.chosen();
    if (!order) this.orderMissing.set(true);
    if (this.form.invalid || !order || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const request = {
      orderId: order.id,
      deliveryDate: value.deliveryDate,
      deliveryAddress: value.deliveryAddress.trim() || null,
      notes: value.notes.trim() || null,
    };
    this.busy.set(true);
    this.error.set(null);
    const save = this.data.note ? this.api.update(this.data.note.id, request) : this.api.create(request);
    save.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error) => {
        this.busy.set(false);
        this.error.set(applyServerErrors(this.form, error));
      },
    });
  }
}
