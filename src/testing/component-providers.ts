import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

export function componentProviders() {
  return [
    provideZonelessChangeDetection(),
    provideRouter([]),
    provideHttpClient(withXhr()),
    provideHttpClientTesting(),
  ];
}
