import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { API_BASE_URL } from './api.config';
import { sessionResponseInterceptor } from './session-response.interceptor';

describe('session response interceptor', () => {
  let http: HttpClient;
  let requests: HttpTestingController;
  let token: string | null;
  let logout: jasmine.Spy;
  beforeEach(() => {
    token = 'old';
    logout = jasmine.createSpy('logout');
    TestBed.configureTestingModule({ providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withXhr(), withInterceptors([sessionResponseInterceptor])),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: { logoutIfTokenMatches: (sent: string) => {
        if (token === sent) logout();
      } } },
    ] });
    http = TestBed.inject(HttpClient);
    requests = TestBed.inject(HttpTestingController);
  });
  afterEach(() => requests.verify());

  it('does not close a new session on an old 401', () => {
    http.get(API_BASE_URL + '/admin', { headers: { Authorization: 'Bearer old' } }).subscribe({ error: () => {} });
    token = 'new';
    requests.expectOne(API_BASE_URL + '/admin').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(logout).not.toHaveBeenCalled();
  });
  it('closes the current session on an authenticated 401', () => {
    http.get(API_BASE_URL + '/admin', { headers: { Authorization: 'Bearer old' } }).subscribe({ error: () => {} });
    requests.expectOne(API_BASE_URL + '/admin').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(logout).toHaveBeenCalledTimes(1);
  });
  it('does not close a session for public 401 or authenticated 403', () => {
    http.get('/public').subscribe({ error: () => {} });
    requests.expectOne('/public').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.get(API_BASE_URL + '/admin', { headers: { Authorization: 'Bearer old' } }).subscribe({ error: () => {} });
    requests.expectOne(API_BASE_URL + '/admin').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(logout).not.toHaveBeenCalled();
  });

  it('blocks bearer credentials for another origin or a sibling path', () => {
    for (const url of ['https://other.example.invalid/api/v1/admin', API_BASE_URL + '-other/admin']) {
      let rejected = false;
      http.get(url, { headers: { Authorization: 'Bearer old' } })
        .subscribe({ error: () => { rejected = true; } });
      requests.expectNone(url);
      expect(rejected).toBeTrue();
    }
    expect(logout).not.toHaveBeenCalled();
  });
});
