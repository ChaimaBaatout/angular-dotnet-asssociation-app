import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../core/auth.service';
import { I18n, Language, LANGUAGES } from '../core/i18n';

/** Offers the other language on the pages outside the app's menu, such as sign-in. */
@Component({
  selector: 'app-language-switch',
  imports: [MatButtonModule, MatIconModule],
  template: `
    @for (language of languages; track language.value) {
      @if (language.value !== i18n.language()) {
        <button matButton type="button" [attr.lang]="language.value" (click)="switchTo(language.value)">
          <mat-icon>translate</mat-icon>
          {{ language.label }}
        </button>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      justify-content: flex-end;
      margin: -12px -12px 4px 0;
    }
  `,
})
export class LanguageSwitch {
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  protected readonly languages = LANGUAGES;

  protected switchTo(language: Language): void {
    // Signed in only on the change-password page, where a failure to save just leaves the language as it is.
    this.auth.setLanguage(language).subscribe({ error: () => undefined });
  }
}
