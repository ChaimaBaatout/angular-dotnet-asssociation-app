import { DatePipe, DecimalPipe } from '@angular/common';
import { afterNextRender, Component, computed, inject, Injector, input, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { InvoicesApi, OrdersApi } from '../../core/api';
import { errorMessage } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import {
  Company,
  creditNoteNumber,
  CURRENCY,
  deliveryNoteNumber,
  Invoice,
  invoiceNumber,
  orderNumber,
  paymentLabel,
} from '../../core/models';

/** The invoice as a printable A4 page, its lines grouped by order. */
@Component({
  selector: 'app-invoice-print',
  imports: [DatePipe, DecimalPipe, RouterLink, MatButtonModule, MatIconModule, TranslatePipe],
  template: `
    <div class="toolbar">
      <a matButton [routerLink]="['/invoices', id()]">
        <mat-icon>arrow_back</mat-icon>
        {{ 'Back to the invoice' | t }}
      </a>
      <span class="hint">{{ 'In the print dialog, choose "Save as PDF" as the printer to get a PDF file.' | t }}</span>
      <button matButton="filled" type="button" [disabled]="!invoice()" (click)="printNow()">
        <mat-icon>print</mat-icon>
        {{ 'Print or save as PDF' | t }}
      </button>
    </div>

    @if (error(); as message) {
      <p class="form-error" role="alert">{{ message | t }}</p>
    }

    @if (invoice(); as inv) {
      <article class="sheet">
        <header class="top">
          <div class="seller">
            @if (company(); as c) {
              <p class="seller-name">{{ c.name }}</p>
              @if (c.address) {
                <p class="pre">{{ c.address }}</p>
              }
              @if (c.phone || c.email) {
                <p>{{ c.phone }}{{ c.phone && c.email ? ' · ' : '' }}{{ c.email }}</p>
              }
              @if (c.taxNumber) {
                <p>{{ 'Tax number (MF): {number}' | t: { number: c.taxNumber } }}</p>
              }
            }
          </div>
          <div class="document">
            <h1>{{ 'Invoice' | t }}</h1>
            <p class="doc-number">{{ number() }}</p>
            <p>{{ 'Date: {date}' | t: { date: (inv.invoiceDate | date: 'longDate') } }}</p>
          </div>
        </header>

        <section class="customer">
          <h2>{{ 'Customer' | t }}</h2>
          <p class="customer-name">{{ inv.customer.name }}</p>
          @if (inv.customer.address || inv.customer.city) {
            <p>{{ inv.customer.address }}{{ inv.customer.address && inv.customer.city ? ', ' : '' }}{{ inv.customer.city }}</p>
          }
          @if (inv.customer.phone || inv.customer.email) {
            <p>{{ inv.customer.phone }}{{ inv.customer.phone && inv.customer.email ? ' · ' : '' }}{{ inv.customer.email }}</p>
          }
          @if (inv.customer.taxNumber) {
            <p>{{ 'Tax number (MF): {number}' | t: { number: inv.customer.taxNumber } }}</p>
          }
        </section>

        <table class="lines">
          <thead>
            <tr>
              <th>{{ 'Reference' | t }}</th>
              <th>{{ 'Description' | t }}</th>
              <th class="num">{{ 'Qty' | t }}</th>
              <th class="num">{{ 'Unit price excl. VAT' | t }}</th>
              <th class="num">{{ 'Total excl. VAT' | t }}</th>
            </tr>
          </thead>
          <tbody>
            @for (order of inv.orders; track order.id) {
              @if (inv.orders.length > 1) {
                <tr class="group-row">
                  <td colspan="5">
                    {{ 'Order {number} of {date}' | t: { number: orderNumber(order.id), date: (order.orderDate | date: 'mediumDate') } }}
                    @if (order.deliveryNoteId) {
                      · {{ 'Delivery note {number}' | t: { number: deliveryNoteNumber(order.deliveryNoteId) } }}
                    }
                  </td>
                </tr>
              }
              @for (line of order.lines; track line.id) {
                <tr>
                  <td class="ref">{{ line.reference }}</td>
                  <td>{{ line.name }}</td>
                  <td class="num">{{ line.quantity | number }}</td>
                  <td class="num">{{ line.unitPrice | number: '1.3-3' }}</td>
                  <td class="num">{{ line.lineTotal | number: '1.3-3' }}</td>
                </tr>
              }
            }
          </tbody>
        </table>

        <div class="bottom">
          <div class="payment">
            @if (inv.orders.length === 1) {
              <h2>{{ 'Order' | t }}</h2>
              <p>
                {{ orderNumber(inv.orders[0].id) }}
                @if (inv.orders[0].deliveryNoteId; as noteId) {
                  · {{ 'Delivery note {number}' | t: { number: deliveryNoteNumber(noteId) } }}
                }
              </p>
            }
            <h2 class="notes-title">{{ 'Payment' | t }}</h2>
            <p class="payment-status">{{ paymentLabel(inv.paymentStatus) | t }}</p>
            @if (inv.creditNotes.length) {
              <h2 class="notes-title">{{ 'Return invoices' | t }}</h2>
              @for (note of inv.creditNotes; track note.id) {
                <p>{{ creditNoteNumber(note.id) }} · {{ note.creditNoteDate | date: 'mediumDate' }}</p>
              }
            }
            @if (inv.notes) {
              <h2 class="notes-title">{{ 'Notes' | t }}</h2>
              <p class="pre">{{ inv.notes }}</p>
            }
          </div>

          <table class="totals">
            <tbody>
              <tr>
                <th>{{ 'Subtotal excl. VAT' | t }}</th>
                <td>{{ inv.subtotal | number: '1.3-3' }}</td>
              </tr>
              <tr>
                <th>
                  @if (inv.vatRate !== null) {
                    {{ 'VAT {rate}%' | t: { rate: (inv.vatRate * 100 | number: '1.0-2') } }}
                  } @else {
                    {{ 'VAT' | t }}
                  }
                </th>
                <td>{{ inv.vatAmount | number: '1.3-3' }}</td>
              </tr>
              <tr>
                <th>{{ 'Stamp duty' | t }}</th>
                <td>{{ inv.stampDuty | number: '1.3-3' }}</td>
              </tr>
              <tr class="grand">
                <th>{{ 'Total incl. VAT' | t }}</th>
                <td>{{ inv.total | number: '1.3-3' }} {{ currency }}</td>
              </tr>
              @if (inv.returnedTotal) {
                <tr>
                  <th>{{ 'Returns' | t }}</th>
                  <td class="credit">− {{ inv.returnedTotal | number: '1.3-3' }}</td>
                </tr>
                <tr class="grand">
                  <th>{{ 'Net to pay' | t }}</th>
                  <td>{{ inv.netTotal | number: '1.3-3' }} {{ currency }}</td>
                </tr>
              }
              @if (inv.amountPaid) {
                <tr>
                  <th>{{ 'Amount paid' | t }}</th>
                  <td>{{ inv.amountPaid | number: '1.3-3' }}</td>
                </tr>
              }
              <tr class="due">
                <th>{{ 'Amount due' | t }}</th>
                <td>{{ inv.amountDue | number: '1.3-3' }} {{ currency }}</td>
              </tr>
              @if (inv.refundDue) {
                <tr class="due">
                  <th>{{ 'To refund to the customer' | t }}</th>
                  <td class="credit">{{ inv.refundDue | number: '1.3-3' }} {{ currency }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="signatures">
          <div>{{ 'Company stamp and signature' | t }}</div>
        </div>

        <footer class="foot">{{ 'Amounts in {currency}.' | t: { currency } }}</footer>
      </article>
    }
  `,
  styleUrls: ['../orders/order-print.scss', './billing-print.scss'],
})
export class InvoicePrint implements OnInit {
  private readonly api = inject(InvoicesApi);
  private readonly ordersApi = inject(OrdersApi);
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);

  /** Route parameter. */
  readonly id = input.required<string>();
  /** Query parameter. */
  readonly print = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly orderNumber = orderNumber;
  protected readonly deliveryNoteNumber = deliveryNoteNumber;
  protected readonly creditNoteNumber = creditNoteNumber;
  protected readonly paymentLabel = paymentLabel;
  protected readonly invoice = signal<Invoice | null>(null);
  protected readonly company = signal<Company | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly number = computed(() => invoiceNumber(Number(this.id())));

  ngOnInit(): void {
    forkJoin({ invoice: this.api.get(Number(this.id())), company: this.ordersApi.company() }).subscribe({
      next: ({ invoice, company }) => {
        this.invoice.set(invoice);
        this.company.set(company);
        this.title.setTitle(`${this.number()} ${invoice.customer.name}`);
        if (this.print() === 'true') afterNextRender(() => window.print(), { injector: this.injector });
      },
      error: (error) => this.error.set(error.status === 404 ? 'This invoice no longer exists.' : errorMessage(error)),
    });
  }

  protected printNow(): void {
    window.print();
  }
}
