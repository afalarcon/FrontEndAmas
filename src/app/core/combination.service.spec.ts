import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CombinationService } from './combination.service';
import { AuthService } from './auth.service';

describe('CombinationService contracts', () => {
  let service: CombinationService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { token: () => 'local-test-token', logout: jasmine.createSpy('logout') } },
      ],
    });
    service = TestBed.inject(CombinationService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('requests a bounded public page without authorization', () => {
    service.list('packaging', 2, false, 'acetato').subscribe();
    const request = http.expectOne((r) => r.url.endsWith('/combinations/options'));
    expect(request.request.params.get('pageSize')).toBe('12');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('packagingType')).toBe('acetato');
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({
      succeeded: true,
      data: { items: [], page: 2, pageSize: 12, hasMore: false },
      error: null,
    });
  });
  it('sends admin edits as multipart with a revision and token', () => {
    service
      .save(
        'id1',
        {
          kind: 'packaging',
          productId: null,
          name: 'Caja',
          packagingType: 'caja',
          visualMode: 'icon',
          icon: 'box',
          isActive: false,
          sortOrder: 3,
          revision: 'v1',
        },
        null,
      )
      .subscribe();
    const request = http.expectOne((r) => r.url.endsWith('/combinations/admin/options/id1'));
    expect(request.request.method).toBe('PUT');
    expect(request.request.headers.get('Authorization')).toBe('Bearer local-test-token');
    expect(request.request.headers.has('Content-Type')).toBeFalse();
    const form = request.request.body as FormData;
    expect(form.get('revision')).toBe('v1');
    expect(form.has('image')).toBeFalse();
    expect(form.get('isActive')).toBe('false');
    request.flush({ succeeded: true, data: { id: 'id1' }, error: null });
  });
  it('deletes only an authenticated configuration with its saved revision', () => {
    service.remove('id1', 'v1').subscribe();
    const request = http.expectOne((r) => r.url.endsWith('/combinations/admin/options/id1'));
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.get('revision')).toBe('v1');
    expect(request.request.headers.get('Authorization')).toBe('Bearer local-test-token');
    request.flush({ succeeded: true, data: true, error: null });
  });

  for (const status of [401, 403]) {
    it('handles HTTP ' + status + ' without confusing expiration and permissions', () => {
      service.remove('test-id', 'rev').subscribe({
        next: () => fail('Expected an HTTP error'),
        error: (error: Error) => expect(error.message).toBeTruthy(),
      });
      http.expectOne((r) => r.method === 'DELETE').flush({}, { status, statusText: 'Rejected' });
      const logout = TestBed.inject(AuthService).logout;
      expect(logout).not.toHaveBeenCalled();
    });
  }
});
