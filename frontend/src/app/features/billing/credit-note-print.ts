import { DatePipe, DecimalPipe } from '@angular/common';
import { afterNextRender, Component, computed, inject, Injector, input, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CreditNotesApi, OrdersApi } from '../../core/api';
import { errorMessage } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import { Company, CreditNote, creditNoteNumber, CURRENCY, invoiceNumber } from '../../core/models';

/** The return invoice (avoir) as a printable A4 page. */
@Component({
  selector: 'app-credit-note-print',
  imports: [DatePipe, DecimalPipe, RouterLink, MatButtonModule, MatIconModule, TranslatePipe],
  template: `
    <div class="toolbar">
      <a matButton routerLink="/credit-notes">
        <mat-icon>arrow_back</mat-icon>
        {{ 'Return invoices' | t }}
      </a>
      <span class="hint">{{ 'In the print dialog, choose "Save as PDF" as the printer to get a PDF file.' | t }}</span>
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
            <h1>{{ 'Return invoice' | t }}</h1>
            <p class="doc-number">{{ number() }}</p>
            <p>{{ 'Date: {date}' | t: { date: (n.creditNoteDate | date: 'longDate') } }}</p>
            <p>
              {{
                'For invoice {number} of {date}'
                  | t: { number: invoiceNumber(n.invoiceId), date: (n.invoiceDate | date: 'mediumDate') }
              }}
            </p>
          </div>
        </header>

        <section class="customer">
          <h2>{{ 'Customer' | t }}</h2>
          <p class="customer-name">{{ n.customer.name }}</p>
          @if (n.customer.address || n.customer.city) {
            <p>{{ n.customer.address }}{{ n.customer.address && n.customer.city ? ', ' : '' }}{{ n.customer.city }}</p>
          }
          @if (n.customer.taxNumber) {
            <p>{{ 'Tax number (MF): {number}' | t: { number: n.customer.taxNumber } }}</p>
          }
        </section>

        <table class="lines">
          <thead>
            <tr>
              <th>{{ 'Reference' | t }}</th>
              <th>{{ 'Description' | t }}</th>
              <th class="num">{{ 'Qty returned' | t }}</th>
              <th class="num">{{ 'Unit price excl. VAT' | t }}</th>
              <th class="num">{{ 'Total excl. VAT' | t }}</th>
            </tr>
          </thead>
          <tbody>
            @for (line of n.lines; track line.id) {
              <tr>
                <td class="ref">{{ line.reference }}</td>
                <td>{{ line.name }}</td>
                <td class="num">{{ line.quantity | number }}</td>
                <td class="num">{{ line.unitPrice | number: '1.3-3' }}</td>
                <td class="num">{{ line.lineTotal | number: '1.3-3' }}</td>
              </tr>
            }
          </tbody>
        </table>

        <div class="bottom">
          <div class="payment">
            @if (n.reason) {
              <h2>{{ 'Reason' | t }}</h2>
              <p class="pre">{{ n.reason }}</p>
            }
          </div>
          <table class="totals">
            <tbody>
              <tr>
                <th>{{ 'Subtotal excl. VAT' | t }}</th>
                <td>{{ n.subtotal | number: '1.3-3' }}</td>
              </tr>
              <tr>
                <th>
                  @if (n.vatRate !== null) {
                    {{ 'VAT {rate}%' | t: { rate: (n.vatRate * 100 | number: '1.0-2') } }}
                  } @else {
                    {{ 'VAT' | t }}
                  }
                </th>
                <td>{{ n.vatAmount | number: '1.3-3' }}</td>
              </tr>
              <tr class="grand">
                <th>{{ 'Total credited incl. VAT' | t }}</th>
                <td class="credit">{{ n.total | number: '1.3-3' }} {{ currency }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="signatures">
          <div>{{ 'Customer signature' | t }}</div>
          <div>{{ 'Company stamp and signature' | t }}</div>
        </div>

        <footer class="foot">{{ 'Amounts in {currency}.' | t: { currency } }}</footer>
      </article>
    }
  `,
  styleUrls: ['../orders/order-print.scss', './billing-print.scss'],
})
export class CreditNotePrint implements OnInit {
  private readonly api = inject(CreditNotesApi);
  private readonly ordersApi = inject(OrdersApi);
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);

  /** Route parameter. */
  readonly id = input.required<string>();
  /** Query parameter. */
  readonly print = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly invoiceNumber = invoiceNumber;
  protected readonly note = signal<CreditNote | null>(null);
  protected readonly company = signal<Company | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly number = computed(() => creditNoteNumber(Number(this.id())));

  ngOnInit(): void {
    forkJoin({ note: this.api.get(Number(this.id())), company: this.ordersApi.company() }).subscribe({
      next: ({ note, company }) => {
        this.note.set(note);
        this.company.set(company);
        this.title.setTitle(`${this.number()} ${note.customer.name}`);
        if (this.print() === 'true') afterNextRender(() => window.print(), { injector: this.injector });
      },
      error: (error) =>
        this.error.set(error.status === 404 ? 'This return invoice no longer exists.' : errorMessage(error)),
    });
  }

  protected printNow(): void {
    window.print();
  }
}
