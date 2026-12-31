import { Injectable, OnDestroy, computed, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, map, throwError, tap } from 'rxjs';
import { API_BASE_URL } from './api.config';
import { ApiResponse, LoginResponse } from './api.types';

const TOKEN_KEY = 'amas_admin_token';
const EXPIRES_KEY = 'amas_admin_expires_at';

@Injectable({ providedIn: 'root' })
export class AuthService implements OnDestroy {
  private readonly tokenState = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  readonly userEmail = computed(() => this.readEmail(this.tokenState()) ?? 'Administrador');
  readonly roles = computed(() => this.readArrayClaim(this.tokenState(), 'role'));
  readonly permissions = computed(() => this.readArrayClaim(this.tokenState(), 'permission'));
  private expiresAt = 0;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage &&
        (event.key === null || event.key === TOKEN_KEY || event.key === EXPIRES_KEY)) {
      this.synchronizeSession();
    }
  };
  private readonly onResume = () => this.synchronizeSession();

  readonly isAuthenticated = (): boolean => {
    this.synchronizeSession();
    return this.tokenState() !== null;
  };

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
  ) {
    this.synchronizeSession();
    window.addEventListener('storage', this.onStorage);
    window.addEventListener('focus', this.onResume);
    document.addEventListener('visibilitychange', this.onResume);
  }

  ngOnDestroy(): void {
    this.clearExpiryTimer();
    window.removeEventListener('storage', this.onStorage);
    window.removeEventListener('focus', this.onResume);
    document.removeEventListener('visibilitychange', this.onResume);
  }

  private synchronizeSession(): void {
    const previousToken = this.tokenState();
    const token = localStorage.getItem(TOKEN_KEY);
    const deadline = Date.parse(localStorage.getItem(EXPIRES_KEY) ?? '');
    if (!token || !Number.isFinite(deadline) || deadline <= Date.now()) {
      this.clearExpiryTimer();
      this.tokenState.set(null);
      this.expiresAt = 0;
      // Another tab may be in the middle of writing the two session fields.
      // Deny access while the pair is incomplete, but do not erase its write.
      if (token && Number.isFinite(deadline) && deadline <= Date.now()) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(EXPIRES_KEY);
      }
      if (previousToken) this.leaveAdmin();
      return;
    }

    const changed = previousToken !== token || this.expiresAt !== deadline;
    this.tokenState.set(token);
    this.expiresAt = deadline;
    // Leave the old account's screen when another tab replaces its session.
    if (previousToken && previousToken !== token) this.leaveAdmin();
    if (changed || this.expiryTimer === null) {
      this.clearExpiryTimer();
      this.expiryTimer = setTimeout(() => {
        this.expiryTimer = null;
        this.synchronizeSession();
      }, Math.min(Math.max(1, deadline - Date.now()), 2_147_483_647));
    }
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
  }

  private leaveAdmin(): void {
    if (/^\/configuration(?:[/?#]|$)/.test(this.router.url ?? '') &&
        !this.router.url.startsWith('/configuration/login')) {
      void this.router.navigate(['/configuration/login']);
    }
  }

  login(email: string, password: string) {
    return this.http
      .post<ApiResponse<LoginResponse>>(`${API_BASE_URL}/auth/login`, { email, password })
      .pipe(
        map((response) => {
          if (!response.succeeded || !response.data) {
            throw new Error(response.error ?? 'No fue posible iniciar sesión.');
          }

          return response.data;
        }),
        tap((session) => {
          localStorage.setItem(TOKEN_KEY, session.accessToken);
          localStorage.setItem(EXPIRES_KEY, session.expiresAt);
          this.tokenState.set(session.accessToken);
          this.synchronizeSession();
        }),
        catchError((error) => this.handleLoginError(error)),
      );
  }

  token(): string | null {
    return this.isAuthenticated() ? this.tokenState() : null;
  }

  hasPermission(permission: string): boolean {
    const token = this.tokenState();
    const deadline = Date.parse(localStorage.getItem(EXPIRES_KEY) ?? '');
    // Permission checks run during rendering and must never mutate signals.
    if (!token || token !== localStorage.getItem(TOKEN_KEY) ||
        !Number.isFinite(deadline) || deadline <= Date.now()) return false;
    const permissions = this.permissions();
    return permissions.includes('admin.full_access') || permissions.includes(permission);
  }

  logoutIfTokenMatches(token: string): void {
    if (this.token() === token) this.logout();
  }

  logout(): void {
    this.clearExpiryTimer();
    this.expiresAt = 0;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EXPIRES_KEY);
    this.tokenState.set(null);
    this.router.navigate(['/configuration/login']);
  }

  private readEmail(token: string | null): string | null {
    if (!token) {
      return null;
    }

    try {
      const encodedPayload = token.split('.')[1] ?? '';
      const base64 = encodedPayload.replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
      return payload.email ?? payload.sub ?? null;
    } catch {
      return null;
    }
  }

  private readArrayClaim(token: string | null, claim: string): string[] {
    if (!token) {
      return [];
    }

    try {
      const encodedPayload = token.split('.')[1] ?? '';
      const base64 = encodedPayload.replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
      const value = payload[claim] ?? payload[`http://schemas.microsoft.com/ws/2008/06/identity/claims/${claim}`];

      if (Array.isArray(value)) {
        return value;
      }

      return value ? [value] : [];
    } catch {
      return [];
    }
  }

  private handleLoginError(error: unknown) {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 429) {
        return throwError(
          () => new Error('Demasiados intentos de ingreso. Espera un momento e intenta de nuevo.'),
        );
      }

      const apiError = error.error as Partial<ApiResponse<unknown>> | string | null;

      if (apiError && typeof apiError === 'object' && apiError.error === 'Invalid credentials.') {
        return throwError(() => new Error('Credenciales inválidas.'));
      }

      return throwError(() => new Error('No fue posible iniciar sesión. Intenta de nuevo.'));
    }

    if (error instanceof Error && error.message && !error.message.includes('Http failure response')) {
      return throwError(() => error);
    }

    return throwError(() => new Error('No fue posible iniciar sesión. Intenta de nuevo.'));
  }
}
