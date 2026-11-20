import { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, Pipe, PipeTransform, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { FR } from './i18n-fr';

export type Language = 'fr' | 'en';

export const LANGUAGES: { value: Language; label: string }[] = [
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
];

const STORAGE_KEY = 'language';

/** The language this browser last used, else the browser's own if it is English, else French. */
function startingLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {
    // Storage can be blocked; the browser language is a fine fallback.
  }
  return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

/**
 * Translates the app's text. The English text is the key, so text without a French translation still reads correctly.
 * Values go in {braces}: t('Delete {name}?', { name }).
 *
 * A key can end with a context after a bar, as in 'Paid|purchase', when French needs different words for the same
 * English text. English, and any language without that entry, shows the text before the bar.
 *
 * The language only changes by reloading the page, so that dates, numbers and every screen switch together.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly current = signal<Language>(startingLanguage());
  readonly language = this.current.asReadonly();

  constructor() {
    document.documentElement.lang = this.current();
  }

  t(text: string, values?: Record<string, string | number | null | undefined>): string {
    const translated = (this.current() === 'fr' && FR[text]) || text.replace(/\|\w+$/, '');
    if (!values) return translated;
    return translated.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key] ?? '') : match));
  }

  /**
   * Makes `language` the one this browser uses. Only call it before the app first renders, or before reloading.
   * Returns whether it changed.
   */
  use(language: Language): boolean {
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Not remembered for the next visit, which only affects the sign-in page.
    }
    if (language === this.current()) return false;
    this.current.set(language);
    document.documentElement.lang = language;
    return true;
  }

  /** Switches to `language` by reloading the page. */
  switchTo(language: Language): void {
    if (this.use(language)) location.reload();
  }
}

@Pipe({ name: 't' })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(text: string, values?: Record<string, string | number | null | undefined>): string {
    return this.i18n.t(text, values);
  }
}

/** Asks the API for its messages in the app's language. */
export const languageInterceptor: HttpInterceptorFn = (request, next) =>
  next(request.clone({ setHeaders: { 'Accept-Language': inject(I18n).language() } }));

/** Translates the route titles shown in the browser tab. */
@Injectable()
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(I18n);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot);
    if (title !== undefined) this.title.setTitle(this.i18n.t(title));
  }
}
