import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatToolbarModule } from '@angular/material/toolbar';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { errorMessage } from '../core/errors';
import { I18n, Language, LANGUAGES, TranslatePipe } from '../core/i18n';
import { translatedPaginator } from '../core/paginator-intl';
import { Permissions } from '../core/models';

interface NavItem {
  label: string;
  icon: string;
  link: string;
  exact: boolean;
}

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatToolbarModule,
    MatListModule,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    TranslatePipe,
  ],
  // The pages shown in the shell's outlet get these labels.
  providers: [{ provide: MatPaginatorIntl, useFactory: translatedPaginator }],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  private readonly snackBar = inject(MatSnackBar);
  protected readonly languages = LANGUAGES;

  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 959.98px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  /** Menu sections, each showing only the pages the user may open. Empty sections are left out. */
  protected readonly navSections = computed(() => {
    const allowed = (items: (NavItem & { permission: string })[]) =>
      items.filter((item) => this.auth.can(item.permission));
    return [
      { title: null, items: [{ label: 'Home', icon: 'home', link: '/', exact: true }] },
      {
        title: 'Business',
        items: allowed([
          { label: 'Orders', icon: 'receipt_long', link: '/orders', exact: false, permission: Permissions.ordersRead },
          {
            label: 'Purchases',
            icon: 'shopping_cart',
            link: '/purchases',
            exact: false,
            permission: Permissions.purchasesRead,
          },
          { label: 'Articles', icon: 'inventory_2', link: '/articles', exact: false, permission: Permissions.articlesRead },
          {
            label: 'Inventory',
            icon: 'fact_check',
            link: '/inventories',
            exact: false,
            permission: Permissions.inventoryRead,
          },
          {
            label: 'Supply',
            icon: 'insights',
            link: '/supply',
            exact: false,
            permission: Permissions.supplyDashboard,
          },
          { label: 'Suppliers', icon: 'local_shipping', link: '/suppliers', exact: false, permission: Permissions.suppliersRead },
          { label: 'Customers', icon: 'storefront', link: '/customers', exact: false, permission: Permissions.customersRead },
        ]),
      },
      {
        title: 'Administration',
        items: allowed([
          { label: 'Users', icon: 'group', link: '/admin/users', exact: false, permission: Permissions.usersRead },
          {
            label: 'Profiles',
            icon: 'admin_panel_settings',
            link: '/admin/profiles',
            exact: false,
            permission: Permissions.profilesRead,
          },
        ]),
      },
    ].filter((section) => section.items.length > 0);
  });

  protected setLanguage(language: Language): void {
    this.auth.setLanguage(language).subscribe({
      error: (error) => this.snackBar.open(this.i18n.t(errorMessage(error)), undefined, { duration: 5000 }),
    });
  }
}
