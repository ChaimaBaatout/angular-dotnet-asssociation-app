import { Route, Routes } from '@angular/router';
import { authGuard, guestGuard, mustChangePasswordGuard, permissionGuard } from './core/guards';
import { Permissions } from './core/models';
import { CONTACT_KINDS, ContactKind } from './features/contacts/contact-kinds';

/**
 * Suppliers and customers share their pages; the kind in the route data tells them which one to show.
 * Titles are in English; the title strategy translates them.
 */
function contactRoutes(kind: ContactKind): Route[] {
  const info = CONTACT_KINDS[kind];
  const list = () => import('./features/contacts/contact-list').then((m) => m.ContactList);
  const form = () => import('./features/contacts/contact-form').then((m) => m.ContactForm);
  return [
    { path: kind, canActivate: [permissionGuard(info.read)], title: info.plural, data: { kind }, loadComponent: list },
    {
      path: `${kind}/new`,
      canActivate: [permissionGuard(info.write)],
      title: info.newTitle,
      data: { kind },
      loadComponent: form,
    },
    {
      path: `${kind}/:id`,
      canActivate: [permissionGuard(info.read)],
      title: info.detailsTitle,
      data: { kind },
      loadComponent: form,
    },
  ];
}

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in',
    loadComponent: () => import('./features/auth/login').then((m) => m.Login),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    title: 'Create an account',
    loadComponent: () => import('./features/auth/register').then((m) => m.Register),
  },
  {
    path: 'forgot-password',
    canActivate: [guestGuard],
    title: 'Forgot password',
    loadComponent: () => import('./features/auth/forgot-password').then((m) => m.ForgotPassword),
  },
  {
    path: 'reset-password',
    title: 'Choose a password',
    loadComponent: () => import('./features/auth/reset-password').then((m) => m.ResetPassword),
  },
  {
    path: 'qr-scan',
    canActivate: [guestGuard],
    title: 'Sign in with a QR code',
    loadComponent: () => import('./features/auth/qr-scan').then((m) => m.QrScan),
  },
  {
    path: 'qr-login',
    title: 'Signing in',
    loadComponent: () => import('./features/auth/qr-login').then((m) => m.QrLogin),
  },
  {
    path: 'change-password',
    canActivate: [mustChangePasswordGuard],
    title: 'Choose a new password',
    loadComponent: () => import('./features/auth/change-password').then((m) => m.ChangePassword),
  },
  {
    // Outside the shell, so the page prints without the menu and toolbar.
    path: 'orders/:id/print',
    canActivate: [authGuard, permissionGuard(Permissions.ordersRead)],
    title: 'Print order',
    loadComponent: () => import('./features/orders/order-print').then((m) => m.OrderPrint),
  },
  {
    path: 'delivery-notes/:id/print',
    canActivate: [authGuard, permissionGuard(Permissions.deliveriesRead)],
    title: 'Print delivery note',
    loadComponent: () => import('./features/billing/delivery-note-print').then((m) => m.DeliveryNotePrint),
  },
  {
    path: 'invoices/:id/print',
    canActivate: [authGuard, permissionGuard(Permissions.invoicesRead)],
    title: 'Print invoice',
    loadComponent: () => import('./features/billing/invoice-print').then((m) => m.InvoicePrint),
  },
  {
    path: 'credit-notes/:id/print',
    canActivate: [authGuard, permissionGuard(Permissions.invoicesRead)],
    title: 'Print return invoice',
    loadComponent: () => import('./features/billing/credit-note-print').then((m) => m.CreditNotePrint),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Home',
        loadComponent: () => import('./features/home/home').then((m) => m.Home),
      },
      {
        path: 'account',
        title: 'My account',
        loadComponent: () => import('./features/account/account').then((m) => m.Account),
      },
      {
        path: 'orders',
        canActivate: [permissionGuard(Permissions.ordersRead)],
        title: 'Orders',
        loadComponent: () => import('./features/orders/order-list').then((m) => m.OrderList),
      },
      {
        path: 'orders/new',
        canActivate: [permissionGuard(Permissions.ordersWrite)],
        title: 'New order',
        loadComponent: () => import('./features/orders/order-form').then((m) => m.OrderForm),
      },
      {
        path: 'orders/:id',
        canActivate: [permissionGuard(Permissions.ordersRead)],
        title: 'Order details',
        loadComponent: () => import('./features/orders/order-form').then((m) => m.OrderForm),
      },
      {
        path: 'delivery-notes',
        canActivate: [permissionGuard(Permissions.deliveriesRead)],
        title: 'Delivery notes',
        loadComponent: () => import('./features/billing/delivery-note-list').then((m) => m.DeliveryNoteList),
      },
      {
        path: 'invoices',
        canActivate: [permissionGuard(Permissions.invoicesRead)],
        title: 'Invoices',
        loadComponent: () => import('./features/billing/invoice-list').then((m) => m.InvoiceList),
      },
      {
        path: 'invoices/new',
        canActivate: [permissionGuard(Permissions.invoicesWrite)],
        title: 'New invoice',
        loadComponent: () => import('./features/billing/invoice-form').then((m) => m.InvoiceForm),
      },
      {
        path: 'invoices/:id',
        canActivate: [permissionGuard(Permissions.invoicesRead)],
        title: 'Invoice details',
        loadComponent: () => import('./features/billing/invoice-form').then((m) => m.InvoiceForm),
      },
      {
        path: 'credit-notes',
        canActivate: [permissionGuard(Permissions.invoicesRead)],
        title: 'Return invoices',
        loadComponent: () => import('./features/billing/credit-note-list').then((m) => m.CreditNoteList),
      },
      {
        path: 'credit-notes/new',
        canActivate: [permissionGuard(Permissions.invoicesWrite)],
        title: 'New return invoice',
        loadComponent: () => import('./features/billing/credit-note-form').then((m) => m.CreditNoteForm),
      },
      {
        path: 'purchases',
        canActivate: [permissionGuard(Permissions.purchasesRead)],
        title: 'Purchases',
        loadComponent: () => import('./features/purchases/purchase-list').then((m) => m.PurchaseList),
      },
      {
        path: 'purchases/new',
        canActivate: [permissionGuard(Permissions.purchasesWrite)],
        title: 'New purchase',
        loadComponent: () => import('./features/purchases/purchase-form').then((m) => m.PurchaseForm),
      },
      {
        path: 'purchases/:id',
        canActivate: [permissionGuard(Permissions.purchasesRead)],
        title: 'Purchase details',
        loadComponent: () => import('./features/purchases/purchase-form').then((m) => m.PurchaseForm),
      },
      {
        path: 'inventories',
        canActivate: [permissionGuard(Permissions.inventoryRead)],
        title: 'Inventory',
        loadComponent: () => import('./features/inventory/inventory-list').then((m) => m.InventoryList),
      },
      {
        path: 'inventories/:id',
        canActivate: [permissionGuard(Permissions.inventoryRead)],
        title: 'Inventory count',
        loadComponent: () => import('./features/inventory/inventory-count').then((m) => m.InventoryCount),
      },
      {
        path: 'supply',
        canActivate: [permissionGuard(Permissions.supplyDashboard)],
        title: 'Supply dashboard',
        loadComponent: () => import('./features/supply/supply-dashboard').then((m) => m.SupplyDashboardPage),
      },
      {
        path: 'articles',
        canActivate: [permissionGuard(Permissions.articlesRead)],
        title: 'Articles',
        loadComponent: () => import('./features/articles/article-list').then((m) => m.ArticleList),
      },
      {
        path: 'articles/new',
        canActivate: [permissionGuard(Permissions.articlesWrite)],
        title: 'New article',
        loadComponent: () => import('./features/articles/article-form').then((m) => m.ArticleForm),
      },
      {
        path: 'articles/:id',
        canActivate: [permissionGuard(Permissions.articlesRead)],
        title: 'Article details',
        loadComponent: () => import('./features/articles/article-form').then((m) => m.ArticleForm),
      },
      ...contactRoutes('suppliers'),
      ...contactRoutes('customers'),
      {
        path: 'admin/users',
        canActivate: [permissionGuard(Permissions.usersRead)],
        title: 'Users',
        loadComponent: () => import('./features/users/user-list').then((m) => m.UserList),
      },
      {
        path: 'admin/users/new',
        canActivate: [permissionGuard(Permissions.usersWrite)],
        title: 'New user',
        loadComponent: () => import('./features/users/user-form').then((m) => m.UserForm),
      },
      {
        path: 'admin/users/:id',
        canActivate: [permissionGuard(Permissions.usersRead)],
        title: 'User details',
        loadComponent: () => import('./features/users/user-form').then((m) => m.UserForm),
      },
      {
        path: 'admin/profiles',
        canActivate: [permissionGuard(Permissions.profilesRead)],
        title: 'Profiles',
        loadComponent: () => import('./features/profiles/profile-list').then((m) => m.ProfileList),
      },
      {
        path: 'admin/profiles/new',
        canActivate: [permissionGuard(Permissions.profilesWrite)],
        title: 'New profile',
        loadComponent: () => import('./features/profiles/profile-form').then((m) => m.ProfileForm),
      },
      {
        path: 'admin/profiles/:id',
        canActivate: [permissionGuard(Permissions.profilesRead)],
        title: 'Profile details',
        loadComponent: () => import('./features/profiles/profile-form').then((m) => m.ProfileForm),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
