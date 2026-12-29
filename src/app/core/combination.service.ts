import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { catchError, map, throwError, timeout } from 'rxjs';
import { API_BASE_URL, API_ORIGIN_URL } from './api.config';
import { ApiResponse } from './api.types';
import { AuthService } from './auth.service';

export type CombinationKind = 'product' | 'packaging';
export type PackagingType = 'caja' | 'bolsa' | 'acetato';
export type PackagingIcon =
  'box' | 'gift-box' | 'bag' | 'gift-bag' | 'acetate-box' | 'acetate-case';
export interface GalleryPhoto { id: string; url: string; }
export interface DraftPhoto extends GalleryPhoto { file?: File; }

export interface CombinationOption {
  images?: GalleryPhoto[];
  id: string;
  kind: CombinationKind;
  productId: string | null;
  name: string;
  packagingType: PackagingType | null;
  visualMode: 'image' | 'icon';
  icon: PackagingIcon;
  imageUrl: string | null;
  isActive: boolean;
  sortOrder: number;
  revision: string;
}
export interface CombinationPage {
  items: CombinationOption[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}
export type CombinationPayload = Omit<CombinationOption, 'id' | 'imageUrl' | 'revision' | 'images'> & {
  revision?: string;
};
export const PACKAGING_TYPES: { id: PackagingType; name: string }[] = [
  { id: 'caja', name: 'Cajas' },
  { id: 'bolsa', name: 'Bolsas' },
  { id: 'acetato', name: 'Acetato' },
];
export const PACKAGING_ICONS: { id: PackagingIcon; name: string; illustration: string }[] = [
  { id: 'box', name: 'Caja kraft', illustration: 'box kraft' },
  { id: 'gift-box', name: 'Caja de regalo', illustration: 'box gift' },
  { id: 'bag', name: 'Bolsa kraft', illustration: 'bag kraft' },
  { id: 'gift-bag', name: 'Bolsa de regalo', illustration: 'bag gift' },
  { id: 'acetate-box', name: 'Caja de acetato', illustration: 'box clear' },
  { id: 'acetate-case', name: 'Estuche de acetato', illustration: 'box clear long' },
];

export function combinationImageUrl(url: string | null): string {
  if (!url) return '';
  return /^(https?:\/\/|blob:)/i.test(url)
    ? url
    : `${API_ORIGIN_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

@Injectable({ providedIn: 'root' })
export class CombinationService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  list(kind: CombinationKind, page = 1, admin = false, packagingType?: PackagingType) {
    return this.http
      .get<ApiResponse<CombinationPage>>(
        `${API_BASE_URL}/combinations/${admin ? 'admin/' : ''}options`,
        {
          params: { kind, page, pageSize: 12, ...(packagingType ? { packagingType } : {}) },
          headers: admin ? this.headers() : undefined,
        },
      )
      .pipe(
        timeout(15000),
        map((response) => this.unwrap(response)),
        catchError((error) => this.failure(error)),
      );
  }

  save(id: string | null, payload: CombinationPayload, image: File | null, photos?: readonly DraftPhoto[]) {
    const body = new FormData();
    for (const [key, value] of Object.entries(payload)) {
      if (value !== null && value !== undefined) body.append(key, String(value));
    }
    if (photos) {
      body.append('galleryOrder', photos.map(photo => photo.file ? 'new' : photo.id).join(',') || 'empty');
      for (const photo of photos) if (photo.file) body.append('images', photo.file);
    }
    if (image) body.append('image', image);
    const url = `${API_BASE_URL}/combinations/admin/options${id ? `/${id}` : ''}`;
    const request = id
      ? this.http.put<ApiResponse<CombinationOption>>(url, body, { headers: this.headers() })
      : this.http.post<ApiResponse<CombinationOption>>(url, body, { headers: this.headers() });
    return request.pipe(
      timeout(30000),
      map((response) => this.unwrap(response)),
      catchError((error) => this.failure(error)),
    );
  }

  remove(id: string, revision: string) {
    return this.http
      .delete<ApiResponse<boolean>>(`${API_BASE_URL}/combinations/admin/options/${id}`, {
        params: { revision },
        headers: this.headers(),
      })
      .pipe(
        timeout(15000),
        map((response) => this.unwrap(response)),
        catchError((error) => this.failure(error)),
      );
  }

  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${this.auth.token() ?? ''}` });
  }
  private unwrap<T>(response: ApiResponse<T>): T {
    if (!response.succeeded || response.data === null)
      throw new Error(response.error ?? 'No fue posible cargar la configuración.');
    return response.data;
  }
  private failure(error: unknown) {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 409)
        return throwError(
          () =>
            new Error(
              'Otro administrador cambió esta opción o el producto ya está configurado. Actualiza la lista antes de guardar.',
            ),
        );
      if (error.status === 404)
        return throwError(() => new Error('La opción ya no existe. Actualiza la lista.'));
      if (error.status === 403)
        return throwError(() => new Error('No tienes permisos para gestionar las combinaciones.'));
      if (error.status === 401) {
        return throwError(
          () => new Error('Tu sesión no está disponible. Inicia sesión nuevamente.'),
        );
      }
      if (error.status === 413)
        return throwError(() => new Error('La imagen supera el tamaño permitido.'));
      if (typeof error.error?.error === 'string')
        return throwError(() => new Error(error.error.error));
    }
    return throwError(
      () => new Error('No fue posible cargar o guardar las opciones. Reintenta en unos momentos.'),
    );
  }
}
