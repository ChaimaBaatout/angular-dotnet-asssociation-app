import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { catchError, EMPTY, merge, Subject, switchMap, tap } from 'rxjs';
import { ContactsApi, SupplyApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import { ContactOption, CURRENCY, Permissions, SupplyDashboard } from '../../core/models';
import { BarList, MonthlyChart } from './charts';

@Component({
  selector: 'app-supply-dashboard',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatSelectModule,
    MatIconModule,
    MatProgressBarModule,
    MatTableModule,
    TranslatePipe,
    MonthlyChart,
    BarList,
  ],
  templateUrl: './supply-dashboard.html',
  styleUrl: './supply-dashboard.scss',
})
export class SupplyDashboardPage implements OnInit {
  private readonly api = inject(SupplyApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly auth = inject(AuthService);

  protected readonly currency = CURRENCY;
  protected readonly year = new FormControl<number | null>(null);
  protected readonly supplierId = new FormControl<number | null>(null);
  protected readonly data = signal<SupplyDashboard | null>(null);
  protected readonly suppliers = signal<ContactOption[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly reorderColumns = ['article', 'supplier', 'stock', 'sales', 'suggested', 'cost'];
  protected readonly dormantColumns = ['article', 'quantity', 'value', 'lastSold'];

  protected readonly reorderCost = computed(() => (this.data()?.reorder ?? []).reduce((sum, r) => sum + r.estimatedCost, 0));
  /** Articles and purchases links only show for people who may open those pages. */
  protected readonly canSeeArticles = computed(() => this.auth.can(Permissions.articlesRead));
  protected readonly canSeePurchases = computed(() => this.auth.can(Permissions.purchasesRead));

  private readonly reload$ = new Subject<void>();

  constructor() {
    merge(this.reload$, this.year.valueChanges, this.supplierId.valueChanges)
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(() =>
          this.api.dashboard(this.year.value, this.supplierId.value).pipe(
            catchError((error) => {
              this.error.set(errorMessage(error));
              this.loading.set(false);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((data) => {
        this.error.set(null);
        this.data.set(data);
        if (this.year.value === null) this.year.setValue(data.year, { emitEvent: false });
        this.loading.set(false);
      });
  }

  ngOnInit(): void {
    this.reload$.next();
    this.contactsApi.supplierOptions().subscribe((suppliers) => this.suppliers.set(suppliers));
  }
}
