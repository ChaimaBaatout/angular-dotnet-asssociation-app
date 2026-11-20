import { Location } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/errors';
import { TranslatePipe } from '../../core/i18n';
import { tokenFromFragment } from '../../core/link-token';

/** Where a phone lands after scanning an account's QR code with its camera. */
@Component({
  selector: 'app-qr-login',
  imports: [RouterLink, MatButtonModule, TranslatePipe],
  template: `
    <div class="auth-page">
      <main class="auth-card">
        @if (error(); as message) {
          <h1>{{ 'Could not sign in' | t }}</h1>
          <p class="form-error" role="alert">{{ message | t }}</p>
          <a matButton="filled" class="full-width" routerLink="/login">{{ 'Go to sign in' | t }}</a>
        } @else {
          <h1>{{ 'Signing in…' | t }}</h1>
        }
      </main>
    </div>
  `,
})
export class QrLogin implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const token = tokenFromFragment(this.route.snapshot.fragment);
    // The code keeps working for weeks, so keep its secret out of the browser's history.
    this.location.replaceState('/qr-login');
    if (!token) {
      this.error.set('This QR code is not valid.');
      return;
    }
    this.auth.qrLogin(token).subscribe({
      next: () => this.auth.enter('/'),
      error: (error) => this.error.set(errorMessage(error)),
    });
  }
}
