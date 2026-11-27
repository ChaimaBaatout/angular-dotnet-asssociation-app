import { DatePipe, DecimalPipe } from '@angular/common';
import { afterNextRender, Component, computed, inject, Injector, input, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { DeliveryNotesApi, OrdersApi } from '../../core/api';
import { errorMessage } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import { Company, CURRENCY, DeliveryNote, deliveryNoteNumber, orderNumber } from '../../core/models';

/** The delivery note as a printable A4 page. Prices are left off unless asked for. */
@Component({
  selector: 'app-delivery-note-print',
  imports: [DatePipe, DecimalPipe, RouterLink, MatButtonModule, MatIconModule, MatSlideToggleModule, TranslatePipe],
  template: `
    <div class="toolbar">
      <a matButton routerLink="/delivery-notes">
        <mat-icon>arrow_back</mat-icon>
        {{ 'Delivery notes' | t }}
      </a>
      <mat-slide-toggle [checked]="showPrices()" (change)="showPrices.set($event.checked)">
        {{ 'Show prices' | t }}
      </mat-slide-toggle>
      <button matButton="filled" type="button" [disabled]="!note()" (click)="printNow()">
        <mat-icon>print</mat-icon>
        {{ 'Print or save as PDF' | t }}
      </button>
    </div>

    @if (error(); as message) {
      <p class="form-error" role="alert">{{ message | t }}</p>
    }

    @if (note(); as n) {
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
          <div class="document references">
            <h1>{{ 'Delivery note' | t }}</h1>
            <p class="doc-number">{{ number() }}</p>
            <p>{{ 'Date: {date}' | t: { date: (n.deliveryDate | date: 'longDate') } }}</p>
            <p>{{ 'Order: {number}' | t: { number: orderNumber(n.order.id) } }}</p>
          </div>
        </header>

        <div class="parties">
          <section class="customer">
            <h2>{{ 'Customer' | t }}</h2>
            @if (n.order.customer; as customer) {
              <p class="customer-name">{{ customer.name }}</p>
              @if (customer.phone) {
                <p>{{ customer.phone }}</p>
              }
              @if (customer.taxNumber) {
                <p>{{ 'Tax number (MF): {number}' | t: { number: customer.taxNumber } }}</p>
              }
            } @else {
              <p class="customer-name">{{ 'Walk-in customer' | t }}</p>
            }
          </section>
          @if (address(); as where) {
            <section class="customer">
              <h2>{{ 'Delivery address' | t }}</h2>
              <p class="pre">{{ where }}</p>
            </section>
          }
        </div>

        <table class="lines">
          <thead>
            <tr>
              <th>{{ 'Reference' | t }}</th>
              <th>{{ 'Description' | t }}</th>
              <th class="num">{{ 'Qty' | t }}</th>
              @if (showPrices()) {
                <th class="num">{{ 'Unit price excl. VAT' | t }}</th>
                <th class="num">{{ 'Total excl. VAT' | t }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (line of n.order.lines; track line.id) {
              <tr>
                <td class="ref">{{ line.reference }}</td>
                <td>{{ line.name }}</td>
                <td class="num">{{ line.quantity | number }}</td>
                @if (showPrices()) {
                  <td class="num">{{ line.unitPrice | number: '1.3-3' }}</td>
                  <td class="num">{{ line.lineTotal | number: '1.3-3' }}</td>
                }
              </tr>
            }
          </tbody>
        </table>

        <div class="bottom">
          <div class="payment">
            <h2>{{ 'Total quantity' | t }}</h2>
            <p class="payment-status">{{ quantity() | number }}</p>
            @if (n.notes) {
              <h2 class="notes-title">{{ 'Notes' | t }}</h2>
              <p class="pre">{{ n.notes }}</p>
            }
          </div>
          @if (showPrices()) {
            <table class="totals">
              <tbody>
                <tr>
                  <th>{{ 'Subtotal excl. VAT' | t }}</th>
                  <td>{{ n.order.subtotal | number: '1.3-3' }}</td>
                </tr>
                <tr>
                  <th>{{ 'VAT {rate}%' | t: { rate: (n.order.vatRate * 100 | number: '1.0-2') } }}</th>
                  <td>{{ n.order.vatAmount | number: '1.3-3' }}</td>
                </tr>
                <tr class="grand">
                  <th>{{ 'Total incl. VAT' | t }}</th>
                  <td>{{ n.order.total | number: '1.3-3' }} {{ currency }}</td>
                </tr>
              </tbody>
            </table>
          }
        </div>

        <div class="signatures">
          <div>{{ 'Received in good condition — customer signature' | t }}</div>
          <div>{{ 'Company stamp and signature' | t }}</div>
        </div>
      </article>
    }
  `,
  styleUrls: ['../orders/order-print.scss', './billing-print.scss'],
})
export class DeliveryNotePrint implements OnInit {
  private readonly api = inject(DeliveryNotesApi);
  private readonly ordersApi = inject(OrdersApi);
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);

  /** Route parameter. */
  readonly id = input.required<string>();
  /** Query parameter. */
  readonly print = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly orderNumber = orderNumber;
  protected readonly note = signal<DeliveryNote | null>(null);
  protected readonly company = signal<Company | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly showPrices = signal(false);
  protected readonly number = computed(() => deliveryNoteNumber(Number(this.id())));
  protected readonly quantity = computed(() => this.note()?.order.lines.reduce((sum, l) => sum + l.quantity, 0) ?? 0);

  /** The address the note was given, or else the customer's. */
  protected readonly address = computed(() => {
    const note = this.note();
    if (!note) return null;
    if (note.deliveryAddress) return note.deliveryAddress;
    const customer = note.order.customer;
    return [customer?.address, customer?.city].filter(Boolean).join(', ') || null;
  });

  ngOnInit(): void {
    forkJoin({ note: this.api.get(Number(this.id())), company: this.ordersApi.company() }).subscribe({
      next: ({ note, company }) => {
        this.note.set(note);
        this.company.set(company);
        this.title.setTitle(`${this.number()} ${note.order.customer?.name ?? ''}`.trim());
        if (this.print() === 'true') afterNextRender(() => window.print(), { injector: this.injector });
      },
      error: (error) =>
        this.error.set(error.status === 404 ? 'This delivery note no longer exists.' : errorMessage(error)),
    });
  }

  protected printNow(): void {
    window.print();
  }
}
