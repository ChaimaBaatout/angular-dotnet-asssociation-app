import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { I18n, languageInterceptor } from './i18n';
import { FR } from './i18n-fr';

function i18nIn(language: 'fr' | 'en'): I18n {
  localStorage.setItem('language', language);
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withInterceptors([languageInterceptor])), provideHttpClientTesting()],
  });
  return TestBed.inject(I18n);
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('I18n', () => {
  afterEach(() => localStorage.clear());

  it('translates to French and fills in values', () => {
    const i18n = i18nIn('fr');

    expect(i18n.t('Save')).toBe('Enregistrer');
    expect(i18n.t('Welcome, {name}', { name: 'Amel' })).toBe('Bienvenue, Amel');
  });

  it('keeps English, and any text without a translation, as it is', () => {
    expect(i18nIn('en').t('Welcome, {name}', { name: 'Amel' })).toBe('Welcome, Amel');
    TestBed.resetTestingModule();
    expect(i18nIn('fr').t('A message from the API.')).toBe('A message from the API.');
  });

  it('uses the context after a bar in French, and drops it otherwise', () => {
    expect(i18nIn('fr').t('Paid|purchase')).toBe('Payé');
    expect(TestBed.inject(I18n).t('Paid')).toBe('Payée');
    expect(TestBed.inject(I18n).t('Unknown|purchase')).toBe('Unknown');
    TestBed.resetTestingModule();
    expect(i18nIn('en').t('Paid|purchase')).toBe('Paid');
  });

  it('remembers a new language and reports whether it changed', () => {
    const i18n = i18nIn('en');

    expect(i18n.use('fr')).toBe(true);
    expect(i18n.use('fr')).toBe(false);
    expect(localStorage.getItem('language')).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
    expect(i18n.t('Cancel')).toBe('Annuler');
  });

  it('asks the API for messages in the current language', () => {
    i18nIn('fr');
    TestBed.inject(HttpClient).get('/api/me').subscribe();

    const request = TestBed.inject(HttpTestingController).expectOne('/api/me');
    expect(request.request.headers.get('Accept-Language')).toBe('fr');
  });

  it('keeps the same values in every French translation', () => {
    const broken = Object.entries(FR).filter(
      ([english, french]) => placeholders(english).join() !== placeholders(french).join(),
    );
    expect(broken).toEqual([]);
  });
});
