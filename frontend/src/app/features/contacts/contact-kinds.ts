import { Permissions } from '../../core/models';

export type ContactKind = 'suppliers' | 'customers';

/** The texts are in English and translated where they are shown. Whole phrases, because word order varies by language. */
export interface ContactKindInfo {
  /** Page title and navigation label. */
  plural: string;
  newTitle: string;
  editTitle: string;
  detailsTitle: string;
  createLabel: string;
  deleteTitle: string;
  notFound: string;
  noMatch: string;
  pagesLabel: string;
  icon: string;
  read: string;
  write: string;
}

export const CONTACT_KINDS: Record<ContactKind, ContactKindInfo> = {
  suppliers: {
    plural: 'Suppliers',
    newTitle: 'New supplier',
    editTitle: 'Edit supplier',
    detailsTitle: 'Supplier details',
    createLabel: 'Create supplier',
    deleteTitle: 'Delete supplier?',
    notFound: 'This supplier no longer exists.',
    noMatch: 'No suppliers match these filters.',
    pagesLabel: 'Supplier pages',
    icon: 'local_shipping',
    read: Permissions.suppliersRead,
    write: Permissions.suppliersWrite,
  },
  customers: {
    plural: 'Customers',
    newTitle: 'New customer',
    editTitle: 'Edit customer',
    detailsTitle: 'Customer details',
    createLabel: 'Create customer',
    deleteTitle: 'Delete customer?',
    notFound: 'This customer no longer exists.',
    noMatch: 'No customers match these filters.',
    pagesLabel: 'Customer pages',
    icon: 'storefront',
    read: Permissions.customersRead,
    write: Permissions.customersWrite,
  },
};
