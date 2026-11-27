import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatToolbarModule } from '@angular/material/toolbar';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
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
  /** Sub-modules, shown indented under the item when it is opened with its arrow. */
  children?: NavItem[];
}

type AllowedItem = NavItem & { permission: string; children?: AllowedItem[] };

/** Remembers whether Orders' sub-modules are shown. */
const ORDERS_OPEN_KEY = 'nav.orders.open';

function readOrdersOpen(): boolean {
  try {
    return localStorage.getItem(ORDERS_OPEN_KEY) === 'true';
  } catch {
    return false;
  }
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
  private readonly router = inject(Router);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Whether the sub-modules under Orders are shown. */
  protected readonly ordersOpen = signal(readOrdersOpen());

  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 959.98px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  /** Menu sections, each showing only the pages the user may open. Empty sections are left out. */
  protected readonly navSections = computed(() => {
    // Sub-modules the user may open stay under their parent; without the parent they stand on their own.
    const allowed = (items: AllowedItem[]): NavItem[] =>
      items.flatMap((item) => {
        const children = item.children ? (allowed(item.children) as NavItem[]) : undefined;
        if (!this.auth.can(item.permission)) return children ?? [];
        return [{ ...item, children: children?.length ? children : undefined }];
      });
    return [
      { title: null, items: [{ label: 'Home', icon: 'home', link: '/', exact: true } as NavItem] },
      {
        title: 'Business',
        items: allowed([
          {
            label: 'Orders',
            icon: 'receipt_long',
            link: '/orders',
            exact: false,
            permission: Permissions.ordersRead,
            children: [
              {
                label: 'Delivery notes',
                icon: 'local_shipping',
                link: '/delivery-notes',
                exact: false,
                permission: Permissions.deliveriesRead,
              },
              {
                label: 'Invoices',
                icon: 'request_quote',
                link: '/invoices',
                exact: false,
                permission: Permissions.invoicesRead,
              },
              {
                label: 'Return invoices',
                icon: 'assignment_return',
                link: '/credit-notes',
                exact: false,
                permission: Permissions.invoicesRead,
              },
            ],
          },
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
          { label: 'Suppliers', icon: 'factory', link: '/suppliers', exact: false, permission: Permissions.suppliersRead },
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

  constructor() {
    // Landing on a sub-module (from a link or a refresh) opens its group, so the current page shows in the menu.
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => {
      if (this.navSections().some((s) => s.items.some((item) => this.childActive(item)))) this.setOrdersOpen(true);
    });
  }

  /** Whether the current page is one of the item's sub-modules. */
  protected childActive(item: NavItem): boolean {
    const url = this.url();
    return !!item.children?.some((child) => url === child.link || url.startsWith(child.link + '/') || url.startsWith(child.link + '?'));
  }

  protected toggleOrders(): void {
    this.setOrdersOpen(!this.ordersOpen());
  }

  private setOrdersOpen(open: boolean): void {
    this.ordersOpen.set(open);
    try {
      localStorage.setItem(ORDERS_OPEN_KEY, String(open));
    } catch {
      // Private windows may refuse storage; the menu still works, it just forgets.
    }
  }

  protected setLanguage(language: Language): void {
    this.auth.setLanguage(language).subscribe({
      error: (error) => this.snackBar.open(this.i18n.t(errorMessage(error)), undefined, { duration: 5000 }),
    });
  }
}
