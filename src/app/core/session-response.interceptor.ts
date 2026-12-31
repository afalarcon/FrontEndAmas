import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { API_BASE_URL } from './api.config';

// Capture the credential that actually went on the wire, not the current session
// when a delayed response eventually arrives.
export const sessionResponseInterceptor: HttpInterceptorFn = (request, next) => {
  const authorization = request.headers.get('Authorization');
  const match = authorization?.match(/^Bearer (.+)$/i);
  if (!match) return next(request);
  // A bearer credential may only leave for the configured API path.
  let target: URL;
  let api: URL;
  try {
    target = new URL(request.url, window.location.href);
    api = new URL(API_BASE_URL, window.location.href);
  } catch {
    return throwError(() => new Error('La dirección de la API no es válida.'));
  }
  const apiPath = api.pathname.replace(/\/+$/, '');
  if (target.origin !== api.origin ||
      !(target.pathname === apiPath || target.pathname.startsWith(apiPath + '/'))) {
    return throwError(() => new Error('Se bloqueó el envío de credenciales a un destino no autorizado.'));
  }
  const auth = inject(AuthService);
  const sentToken = match[1];
  return next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        auth.logoutIfTokenMatches(sentToken);
      }
      return throwError(() => error);
    }),
  );
};
