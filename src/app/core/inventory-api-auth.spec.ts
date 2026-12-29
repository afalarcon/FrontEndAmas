import { provideZonelessChangeDetection } from '@angular/core';
import { HttpClient, provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminApiService } from './admin-api.service';
import { AuthService } from './auth.service';

describe('Inventory API authorization', () => {
  let api: AdminApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideZonelessChangeDetection(), provideHttpClient(withXhr()), provideHttpClientTesting(),
      { provide: AuthService, useValue: { token: () => 'test-token' } },
    ] });
    api = TestBed.inject(AdminApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('sends the current session for inventory reads', () => {
    api.inventoryItems().subscribe();
    const request = http.expectOne(r => r.url.endsWith('/inventory/items'));
    expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');
    request.flush({succeeded: true, data: [], error: null});
  });
  it('sends the current session for movement reads', () => {
    api.inventoryMovements('123').subscribe();
    const request = http.expectOne(r => r.url.endsWith('/inventory/items/123/movements'));
    expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');
    request.flush({succeeded: true, data: [], error: null});
  });
  it('explains a concurrency conflict without retrying the movement', () => {
    let message = '';
    api.createInventoryMovement('123', {movementType:'Exit',quantity:1,unitCost:null,reason:null,reference:null})
      .subscribe({error: (error: Error) => message = error.message});
    const request = http.expectOne(r => r.url.endsWith('/inventory/items/123/movements'));
    request.flush({}, {status: 409, statusText: 'Conflict'});
    expect(message).toContain('Actualiza');
  });
});
