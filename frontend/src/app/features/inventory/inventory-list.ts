import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { InventoriesApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { errorMessage, serverErrorText } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import { CURRENCY, Permissions, StockCount } from '../../core/models';

/** Starts an inventory for a year without one. Closes with the new inventory. */
@Component({
  selector: 'app-start-inventory-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, TranslatePipe],
  template: `
    <h2 mat-dialog-title>{{ 'Start an inventory' | t }}</h2>
    <mat-dialog-content>
      @if (error(); as message) {
        <p class="form-error" role="alert">{{ message | t }}</p>
      }
      <p>
        {{
          'Every active article is listed with its stock now. Enter what you count; validating the inventory then corrects stock by each difference.'
            | t
        }}
      </p>
      <mat-form-field class="full-width">
        <mat-label>{{ 'Year' | t }}</mat-label>
        <mat-select [formControl]="year">
          @for (option of years; track option) {
            <mat-option [value]="option">{{ option }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field class="full-width">
        <mat-label>{{ 'Notes (optional)' | t }}</mat-label>
        <textarea matInput [formControl]="notes" rows="2"></textarea>
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>{{ 'Cancel' | t }}</button>
      <button matButton="filled" [disabled]="busy()" (click)="start()">{{ 'Start' | t }}</button>
    </mat-dialog-actions>
  `,
})
export class StartInventoryDialog {
  private readonly api = inject(InventoriesApi);
  private readonly dialogRef = inject<MatDialogRef<StartInventoryDialog, StockCount>>(MatDialogRef);

  /** Years that have no inventory yet, most recent first. */
  protected readonly years = inject<number[]>(MAT_DIALOG_DATA);
  protected readonly year = new FormControl(this.years[0], { nonNullable: true, validators: Validators.required });
  protected readonly notes = new FormControl('', { nonNullable: true, validators: Validators.maxLength(1000) });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected start(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.create(this.year.value, this.notes.value.trim() || null).subscribe({
      next: (created) => this.dialogRef.close(created),
      error: (error) => {
        this.busy.set(false);
        this.error.set(serverErrorText(error));
      },
    });
  }
}

@Component({
  selector: 'app-inventory-list',
  imports: [DatePipe, DecimalPipe, RouterLink, MatTableModule, MatButtonModule, MatIconModule, MatProgressBarModule, MatDialogModule, TranslatePipe],
  template: `
    <header class="page-header">
      <h1>{{ 'Inventory' | t }}</h1>
      @if (canWrite() && openYears().length) {
        <button matButton="filled" (click)="start()">
          <mat-icon>add</mat-icon>
          {{ 'Start an inventory' | t }}
        </button>
      }
    </header>

    <p class="muted intro">
      {{ 'Once a year, count what is on the shelves. Validating the count corrects stock to match.' | t }}
    </p>

    @if (error(); as message) {
      <p class="form-error" role="alert">{{ message | t }}</p>
    }

    <div class="table-panel">
      @if (loading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <table mat-table class="responsive-table" [dataSource]="counts()">
        <ng-container matColumnDef="year">
          <th mat-header-cell *matHeaderCellDef>{{ 'Year' | t }}</th>
          <td mat-cell *matCellDef="let count" data-label="">
            <div class="cell-stack">
              <a class="cell-link" [routerLink]="[count.id]">{{ 'Inventory {year}' | t: { year: count.year } }}</a>
              <span class="muted">{{ 'Started {date}' | t: { date: (count.createdAt | date: 'mediumDate') } }}</span>
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="status">
          <th mat-header-cell *matHeaderCellDef>{{ 'Status' | t }}</th>
          <td mat-cell *matCellDef="let count" [attr.data-label]="'Status' | t">
            <div class="cell-stack">
              <span>
                <span class="status" [class.active]="count.status === 'Validated'">
                  {{ (count.status === 'Validated' ? 'Validated' : 'In progress') | t }}
                </span>
              </span>
              @if (count.validatedAt) {
                <span class="muted">
                  {{ '{date} by {name}' | t: { date: (count.validatedAt | date: 'mediumDate'), name: count.validatedBy } }}
                </span>
              }
            </div>
          </td>
        </ng-container>

        <ng-container matColumnDef="progress">
          <th mat-header-cell *matHeaderCellDef>{{ 'Counted' | t }}</th>
          <td mat-cell *matCellDef="let count" [attr.data-label]="'Counted' | t">
            {{ '{counted} of {total}' | t: { counted: (count.countedCount | number), total: (count.lineCount | number) } }}
          </td>
        </ng-container>

        <ng-container matColumnDef="differences">
          <th mat-header-cell *matHeaderCellDef>{{ 'Differences' | t }}</th>
          <td mat-cell *matCellDef="let count" [attr.data-label]="'Differences' | t">
            <div class="cell-stack">
              <span>{{ count.differenceCount | number }}</span>
              @if (count.differenceCount) {
                <span class="muted amount">{{ count.differenceValue | number: '1.3-3' }} {{ currency }}</span>
              }
            </div>
          </td>
        </ng-container>

        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr mat-row *matRowDef="let row; columns: columns"></tr>
      </table>

      @if (!loading() && counts().length === 0 && !error()) {
        <p class="empty-state">{{ 'No inventory yet.' | t }}</p>
      }
    </div>
  `,
  styles: `
    .intro {
      margin: -8px 0 16px;
    }

    .amount {
      white-space: nowrap;
    }
  `,
})
export class InventoryList implements OnInit {
  private readonly api = inject(InventoriesApi);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  protected readonly currency = CURRENCY;
  protected readonly columns = ['year', 'status', 'progress', 'differences'];
  protected readonly counts = signal<StockCount[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly canWrite = computed(() => this.auth.can(Permissions.inventoryWrite));

  /** This year and last year, when they have no inventory: a count early in January is often for the year before. */
  protected readonly openYears = computed(() => {
    const thisYear = new Date().getFullYear();
    const taken = new Set(this.counts().map((c) => c.year));
    return [thisYear, thisYear - 1].filter((year) => !taken.has(year));
  });

  ngOnInit(): void {
    this.api.list().subscribe({
      next: (counts) => {
        this.counts.set(counts);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(errorMessage(error));
        this.loading.set(false);
      },
    });
  }

  protected start(): void {
    this.dialog
      .open<StartInventoryDialog, number[], StockCount>(StartInventoryDialog, { data: this.openYears(), width: '480px' })
      .afterClosed()
      .subscribe((created) => {
        if (created) void this.router.navigate(['/inventories', created.id]);
      });
  }
}
