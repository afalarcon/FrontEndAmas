import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { timeout, TimeoutError } from 'rxjs';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-admin-login',
  imports: [FormsModule],
  templateUrl: './admin-login.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-login.css',
})
export class AdminLogin {
  email = '';
  password = '';
  readonly error = signal('');
  readonly loading = signal(false);

  constructor(
    private readonly auth: AuthService,
    private readonly router: Router,
  ) {}

  submit(): void {
    if (this.loading()) return;
    this.error.set('');
    this.loading.set(true);

    this.auth.login(this.email, this.password).pipe(timeout({ first: 15000 })).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigate(['/configuration']).then((navigated) => {
          if (!navigated) this.error.set('No fue posible abrir el panel. Intenta nuevamente.');
        }).catch(() => this.error.set('No fue posible abrir el panel. Intenta nuevamente.'));
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(error instanceof TimeoutError
          ? 'La conexión tardó demasiado. Verifica que la API esté disponible e intenta nuevamente.'
          : error instanceof Error && error.message ? error.message : 'No fue posible iniciar sesión.');
      },
    });
  }
}
