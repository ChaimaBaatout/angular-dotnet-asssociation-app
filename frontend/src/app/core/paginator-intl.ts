import { inject } from '@angular/core';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { I18n } from './i18n';

/** Provided by the shell rather than the app, so the paginator code stays out of the first download. */
export function translatedPaginator(): MatPaginatorIntl {
  const i18n = inject(I18n);
  const intl = new MatPaginatorIntl();
  intl.itemsPerPageLabel = i18n.t('Items per page:');
  intl.nextPageLabel = i18n.t('Next page');
  intl.previousPageLabel = i18n.t('Previous page');
  intl.firstPageLabel = i18n.t('First page');
  intl.lastPageLabel = i18n.t('Last page');
  intl.getRangeLabel = (page, pageSize, length) => {
    if (length === 0 || pageSize === 0) return i18n.t('0 of {total}', { total: length });
    const start = page * pageSize;
    const end = start < length ? Math.min(start + pageSize, length) : start + pageSize;
    return i18n.t('{start} – {end} of {total}', { start: start + 1, end, total: length });
  };
  return intl;
}
