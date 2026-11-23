import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, ElementRef, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, EMPTY, Subject, switchMap, tap } from 'rxjs';
import { InventoriesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage, serverErrorText } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import { CURRENCY, Permissions, StockCount, StockCountFilter, StockCountLine } from '../../core/models';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs';

type SaveState = 'saving' | 'saved' | 'error';

@Component({
  selector: 'app-inventory-count',
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    MatTableModule,
    MatPaginatorModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatProgressBarModule,
    MatDialogModule,
    MatSnackBarModule,
    TranslatePipe,
  ],
  templateUrl: './inventory-count.html',
  styleUrl: './inventory-count.scss',
})
export class InventoryCount implements OnInit {
  private readonly api = inject(InventoriesApi);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Route parameter. */
  readonly id = input.required<string>();

  protected readonly currency = CURRENCY;
  protected readonly columns = ['article', 'expected', 'counted', 'difference'];
  protected readonly filters: { value: StockCountFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'uncounted', label: 'To count' },
    { value: 'counted', label: 'Counted|filter' },
    { value: 'differences', label: 'With a difference' },
  ];

  protected readonly count = signal<StockCount | null>(null);
  protected readonly lines = signal<StockCountLine[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(0);
  protected readonly pageSize = signal(50);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly saveStates = signal(new Map<number, SaveState>());

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly filter = new FormControl<StockCountFilter>('all', { nonNullable: true });

  protected readonly editable = computed(
    () => this.count()?.status === 'InProgress' && this.auth.can(Permissions.inventoryWrite),
  );
  protected readonly progress = computed(() => {
    const count = this.count();
    return count && count.lineCount ? (count.countedCount / count.lineCount) * 100 : 0;
  });

  private readonly reload$ = new Subject<void>();

  constructor() {
    this.reload$
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(() =>
          this.api
            .lines(Number(this.id()), {
              search: this.search.value.trim(),
              filter: this.filter.value,
              page: this.page() + 1,
              pageSize: this.pageSize(),
            })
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
        this.lines.set(result.items);
        this.total.set(result.total);
        this.loading.set(false);
      });

    this.search.valueChanges.pipe(debounceTime(300), takeUntilDestroyed()).subscribe(() => this.firstPage());
    this.filter.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.firstPage());
  }

  ngOnInit(): void {
    this.loadSummary();
    this.reload$.next();
  }

  protected onPage(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload$.next();
  }

  /** Saves a count as soon as it is entered. An empty field clears it. */
  protected saveCount(line: StockCountLine, input: HTMLInputElement): void {
    const text = input.value.trim();
    const quantity = text === '' ? null : Number(text);
    if (quantity === line.countedQuantity) return;
    if (quantity !== null && (!Number.isInteger(quantity) || quantity < 0)) {
      this.setState(line.id, 'error');
      return;
    }

    this.setState(line.id, 'saving');
    this.api.count(this.count()!.id, line.id, quantity).subscribe({
      next: (saved) => {
        this.lines.update((lines) => lines.map((l) => (l.id === saved.id ? saved : l)));
        this.setState(line.id, 'saved');
        this.loadSummary();
      },
      error: (error) => {
        this.setState(line.id, 'error');
        this.snackBar.open(this.i18n.t(serverErrorText(error)), undefined, { duration: 5000 });
      },
    });
  }

  /** Enter saves and moves to the next article, so a count can be typed in one go. */
  protected next(input: HTMLInputElement): void {
    const inputs = Array.from(this.host.nativeElement.querySelectorAll<HTMLInputElement>('input.count-input'));
    const following = inputs[inputs.indexOf(input) + 1];
    if (following) following.focus();
    else input.blur();
  }

  protected validate(): void {
    const count = this.count()!;
    const data: ConfirmDialogData = {
      title: this.i18n.t('Validate the {year} inventory?', { year: count.year }),
      message: this.i18n.t(
        '{counted} of {total} articles are counted. Stock will be corrected for the {differences} with a difference, and articles not counted keep their stock. The inventory can no longer change after this.',
        { counted: count.countedCount, total: count.lineCount, differences: count.differenceCount },
      ),
      confirmLabel: this.i18n.t('Validate'),
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data, width: '520px' })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.busy.set(true);
        this.api.validate(count.id).subscribe({
          next: (validated) => {
            this.busy.set(false);
            this.count.set(validated);
            this.snackBar.open(this.i18n.t('The inventory is validated and stock is corrected.'), undefined, {
              duration: 5000,
            });
            this.reload$.next();
          },
          error: (error) => {
            this.busy.set(false);
            this.error.set(serverErrorText(error));
          },
        });
      });
  }

  protected delete(): void {
    const count = this.count()!;
    const data: ConfirmDialogData = {
      title: this.i18n.t('Delete the {year} inventory?', { year: count.year }),
      message: this.i18n.t('Its counts will be lost. Stock is not changed.'),
      confirmLabel: this.i18n.t('Delete'),
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.api.delete(count.id).subscribe({
          next: () => void this.router.navigate(['/inventories']),
          error: (error) => this.error.set(serverErrorText(error)),
        });
      });
  }

  private firstPage(): void {
    this.page.set(0);
    this.reload$.next();
  }

  private loadSummary(): void {
    this.api.get(Number(this.id())).subscribe({
      next: (count) => this.count.set(count),
      error: (error) => this.error.set(error.status === 404 ? 'This inventory no longer exists.' : errorMessage(error)),
    });
  }

  private setState(lineId: number, state: SaveState): void {
    this.saveStates.update((states) => new Map(states).set(lineId, state));
  }
}
