import { DecimalPipe } from '@angular/common';
import { Component, computed, input, LOCALE_ID, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '../../core/i18n';
import { MonthAmounts, NamedAmount } from '../../core/models';

/** About four round steps from zero to just above the largest value: 0, 2 000, 4 000, 6 000. */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0];
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => s >= rough)!;
  const ticks = [];
  for (let tick = 0; tick < max + step; tick += step) ticks.push(tick);
  return ticks;
}

/**
 * Purchases and sales side by side for each month, on one axis. Hovering or focusing a month shows its figures;
 * the table view shows them all.
 */
@Component({
  selector: 'app-monthly-chart',
  imports: [DecimalPipe, MatButtonModule, MatIconModule, TranslatePipe],
  template: `
    <div class="chart-head">
      <ul class="legend">
        <li><span class="swatch purchases"></span>{{ 'Purchases excl. VAT' | t }}</li>
        <li><span class="swatch sales"></span>{{ 'Sales excl. VAT' | t }}</li>
      </ul>
      <button matButton type="button" (click)="asTable.set(!asTable())">
        <mat-icon>{{ asTable() ? 'bar_chart' : 'table_rows' }}</mat-icon>
        {{ (asTable() ? 'Show as a chart' : 'Show as a table') | t }}
      </button>
    </div>

    @if (asTable()) {
      <table class="figures">
        <thead>
          <tr>
            <th scope="col">{{ 'Month' | t }}</th>
            <th scope="col">{{ 'Purchases excl. VAT' | t }}</th>
            <th scope="col">{{ 'Sales excl. VAT' | t }}</th>
          </tr>
        </thead>
        <tbody>
          @for (month of months(); track month.month) {
            <tr>
              <th scope="row">{{ monthName(month.month, 'long') }}</th>
              <td>{{ month.purchases | number: '1.3-3' }}</td>
              <td>{{ month.sales | number: '1.3-3' }}</td>
            </tr>
          }
        </tbody>
      </table>
    } @else {
      <div class="plot" [attr.aria-label]="'Purchases and sales by month' | t" role="group">
        <div class="axis" aria-hidden="true">
          @for (tick of ticks(); track tick) {
            <span class="tick" [style.bottom.%]="(tick / top()) * 100">{{ compact(tick) }}</span>
          }
        </div>
        <div class="area">
          @for (tick of ticks(); track tick) {
            <span class="grid" [class.base]="tick === 0" [style.bottom.%]="(tick / top()) * 100" aria-hidden="true"></span>
          }
          <div class="groups">
            @for (month of months(); track month.month) {
              <div
                class="group"
                tabindex="0"
                [class.active]="hovered() === month.month"
                [attr.aria-label]="
                  '{month}: purchases {purchases}, sales {sales}'
                    | t
                      : {
                          month: monthName(month.month, 'long'),
                          purchases: (month.purchases | number: '1.0-0'),
                          sales: (month.sales | number: '1.0-0'),
                        }
                "
                (mouseenter)="hovered.set(month.month)"
                (mouseleave)="hovered.set(null)"
                (focus)="hovered.set(month.month)"
                (blur)="hovered.set(null)"
              >
                <span class="bar purchases" [style.height.%]="(month.purchases / top()) * 100"></span>
                <span class="bar sales" [style.height.%]="(month.sales / top()) * 100"></span>
                @if (hovered() === month.month) {
                  <div class="tooltip" [class.left]="month.month > 8" role="presentation">
                    <strong>{{ monthName(month.month, 'long') }}</strong>
                    <span><i class="swatch purchases"></i>{{ 'Purchases' | t }}<b>{{ month.purchases | number: '1.3-3' }}</b></span>
                    <span><i class="swatch sales"></i>{{ 'Sales' | t }}<b>{{ month.sales | number: '1.3-3' }}</b></span>
                  </div>
                }
              </div>
            }
          </div>
        </div>
        <span></span>
        <div class="months" aria-hidden="true">
          @for (month of months(); track month.month) {
            <span>{{ monthName(month.month, 'short') }}</span>
          }
        </div>
      </div>
      @if (empty()) {
        <p class="muted none">{{ 'No purchases or sales this year yet.' | t }}</p>
      }
    }
  `,
  styleUrl: './charts.scss',
})
export class MonthlyChart {
  private readonly locale = inject(LOCALE_ID);

  readonly months = input.required<MonthAmounts[]>();

  protected readonly asTable = signal(false);
  protected readonly hovered = signal<number | null>(null);
  protected readonly empty = computed(() => this.months().every((m) => !m.purchases && !m.sales));
  protected readonly ticks = computed(() => niceTicks(Math.max(0, ...this.months().flatMap((m) => [m.purchases, m.sales]))));
  /** The top of the axis: the last tick, so the tallest bar stays inside the plot. */
  protected readonly top = computed(() => this.ticks().at(-1) || 1);

  private readonly compactFormat = new Intl.NumberFormat(this.locale, { notation: 'compact', maximumFractionDigits: 1 });

  protected compact(value: number): string {
    return this.compactFormat.format(value);
  }

  protected monthName(month: number, style: 'short' | 'long'): string {
    return new Intl.DateTimeFormat(this.locale, { month: style }).format(new Date(2000, month - 1, 1));
  }
}

/** A ranked list of amounts, each with its bar and value written out. */
@Component({
  selector: 'app-bar-list',
  imports: [DecimalPipe, TranslatePipe],
  template: `
    @if (items().length) {
      <ol class="bar-list">
        @for (item of items(); track item.name) {
          <li>
            <span class="name" [class.muted]="item.name === null || item.name === ''">
              {{ item.name === null ? ('Everything else' | t) : item.name === '' ? (emptyName() | t) : item.name }}
            </span>
            <span class="track" aria-hidden="true">
              <span class="fill" [style.width.%]="(item.amount / max()) * 100"></span>
            </span>
            <span class="amount">
              {{ item.amount | number: '1.0-0' }} {{ unit() }}
              <span class="muted share">{{ share(item.amount) | number: '1.0-0' }} %</span>
            </span>
          </li>
        }
      </ol>
    } @else {
      <p class="muted none">{{ emptyMessage() | t }}</p>
    }
  `,
  styleUrl: './charts.scss',
})
export class BarList {
  readonly items = input.required<NamedAmount[]>();
  readonly unit = input('');
  /** Shown for an entry with an empty name. */
  readonly emptyName = input('None');
  readonly emptyMessage = input('Nothing yet.');

  protected readonly max = computed(() => Math.max(1, ...this.items().map((i) => i.amount)));
  private readonly sum = computed(() => this.items().reduce((total, i) => total + i.amount, 0) || 1);

  protected share(amount: number): number {
    return (amount / this.sum()) * 100;
  }
}
