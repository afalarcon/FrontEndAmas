import { AuthService } from './auth.service';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { of } from 'rxjs';

describe('AuthService session lifecycle', () => {
  let service: AuthService;
  let navigate: jasmine.Spy;
  let saved: [string | null, string | null];
  const tokenKey = 'amas_admin_token';
  const expiryKey = 'amas_admin_expires_at';
  const start = 1_800_000_000_000;
  const save = (token: string, deadline: number) => {
    localStorage.setItem(tokenKey, token);
    localStorage.setItem(expiryKey, new Date(deadline).toISOString());
  };
  const storageEvent = (key: string | null = tokenKey) =>
    window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));

  beforeEach(() => {
    saved = [localStorage.getItem(tokenKey), localStorage.getItem(expiryKey)];
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(start));
    save('test-token', start + 1000);
    navigate = jasmine.createSpy('navigate');
    service = new AuthService({} as HttpClient,
      { url: '/configuration', navigate } as unknown as Router);
  });
  afterEach(() => {
    service.ngOnDestroy();
    jasmine.clock().uninstall();
    [tokenKey, expiryKey].forEach((key, i) => {
      if (saved[i] === null) localStorage.removeItem(key);
      else localStorage.setItem(key, saved[i]!);
    });
  });

  it('expires automatically at the deadline without an HTTP request', () => {
    expect(service.token()).toBe('test-token');
    jasmine.clock().tick(999);
    expect(navigate).not.toHaveBeenCalled();
    jasmine.clock().tick(1);
    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(navigate).toHaveBeenCalledOnceWith(['/configuration/login']);
    expect(service.token()).toBeNull();
  });
  it('checks time when a timer was suspended', () => {
    jasmine.clock().mockDate(new Date(start + 1001));
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.token()).toBeNull();
  });
  it('expires on browser resume', () => {
    jasmine.clock().mockDate(new Date(start + 1001));
    window.dispatchEvent(new Event('focus'));
    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(navigate).toHaveBeenCalled();
  });
  it('rejects an invalid expiration', () => {
    localStorage.setItem(expiryKey, 'invalid');
    expect(service.token()).toBeNull();
  });
  it('synchronizes logout from another tab', () => {
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(expiryKey);
    storageEvent();
    expect(service.token()).toBeNull();
    expect(navigate).toHaveBeenCalledOnceWith(['/configuration/login']);
  });
  it('preserves a token while another tab is still writing its expiration', () => {
    service.ngOnDestroy();
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(expiryKey);
    service = new AuthService({} as HttpClient, { url: '/configuration/login', navigate } as unknown as Router);
    localStorage.setItem(tokenKey, 'new-token');
    storageEvent(tokenKey);
    expect(service.isAuthenticated()).toBeFalse();
    expect(localStorage.getItem(tokenKey)).toBe('new-token');
    localStorage.setItem(expiryKey, new Date(start + 4000).toISOString());
    storageEvent(expiryKey);
    expect(service.token()).toBe('new-token');
  });

  it('preserves an expiration while another tab is still writing its token', () => {
    service.ngOnDestroy();
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(expiryKey);
    service = new AuthService({} as HttpClient, { url: '/configuration/login', navigate } as unknown as Router);
    localStorage.setItem(expiryKey, new Date(start + 4000).toISOString());
    storageEvent(expiryKey);
    expect(service.isAuthenticated()).toBeFalse();
    expect(localStorage.getItem(expiryKey)).not.toBeNull();
    localStorage.setItem(tokenKey, 'new-token');
    storageEvent(tokenKey);
    expect(service.token()).toBe('new-token');
  });
  it('handles localStorage.clear from another tab', () => {
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(expiryKey);
    storageEvent(null);
    expect(navigate).toHaveBeenCalled();
  });
  it('adopts a new session and leaves the previous account screen', () => {
    save('new-token', start + 4000);
    storageEvent();
    expect(service.token()).toBe('new-token');
    expect(navigate).toHaveBeenCalledOnceWith(['/configuration/login']);
    jasmine.clock().tick(1000);
    expect(service.token()).toBe('new-token');
    jasmine.clock().tick(3000);
    expect(service.token()).toBeNull();
  });
  it('does not let an old timer clear a session renewed before its storage event', () => {
    save('new-token', start + 4000);
    jasmine.clock().tick(1000);
    expect(service.token()).toBe('new-token');
    expect(localStorage.getItem(tokenKey)).toBe('new-token');
  });
  it('reads a replaced token before storage events arrive', () => {
    save('new-token', start + 4000);
    expect(service.token()).toBe('new-token');
  });
  it('caps timer delays without expiring a long session immediately', () => {
    save('long-token', start + 3_000_000_000);
    storageEvent();
    jasmine.clock().tick(10);
    expect(service.token()).toBe('long-token');
  });
  it('only logs out for the token currently stored', () => {
    save('new-token', start + 4000);
    service.logoutIfTokenMatches('test-token');
    expect(localStorage.getItem(tokenKey)).toBe('new-token');
    expect(navigate).toHaveBeenCalledTimes(1);
    service.logoutIfTokenMatches('new-token');
    expect(localStorage.getItem(tokenKey)).toBeNull();
  });
  it('cleans up listeners and timers on destruction', () => {
    service.ngOnDestroy();
    localStorage.removeItem(tokenKey);
    storageEvent();
    window.dispatchEvent(new Event('focus'));
    jasmine.clock().tick(1000);
    expect(navigate).not.toHaveBeenCalled();
  });
  it('does not redirect public pages when their stored session expires', () => {
    service.ngOnDestroy();
    service = new AuthService({} as HttpClient,
      { url: '/catalogo', navigate } as unknown as Router);
    jasmine.clock().tick(1000);
    expect(navigate).not.toHaveBeenCalled();
    expect(service.token()).toBeNull();
  });
  it('schedules the expiration returned by login', () => {
    service.ngOnDestroy();
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(expiryKey);
    const http = { post: () => of({ succeeded: true, data: {
      accessToken: 'login-token', expiresAt: new Date(start + 500).toISOString(),
    } }) };
    service = new AuthService(http as unknown as HttpClient,
      { url: '/configuration', navigate } as unknown as Router);
    service.login('test@example.invalid', 'fake').subscribe();
    expect(service.token()).toBe('login-token');
    jasmine.clock().tick(500);
    expect(service.token()).toBeNull();
  });

  it('allows menu permissions from an authenticated token', () => {
    const payload = btoa(JSON.stringify({permission: ['admin.full_access']})).replace(/=/g, '');
    save('e30.' + payload + '.fake', start + 4000);
    expect(service.token()).not.toBeNull();
    expect(service.permissions()).toContain('admin.full_access');
    expect(service.hasPermission('products.read')).toBeTrue();
  });

  it('denies permissions when the stored session changes or expires', () => {
    const payload = btoa(JSON.stringify({permission: ['admin.full_access']})).replace(/=/g, '');
    const token = 'e30.' + payload + '.fake';
    save(token, start + 1000);
    service.token();
    expect(service.hasPermission('products.read')).toBeTrue();
    localStorage.setItem('amas_admin_token', 'another-session');
    expect(service.hasPermission('products.read')).toBeFalse();
    localStorage.setItem('amas_admin_token', token);
    jasmine.clock().mockDate(new Date(start + 1000));
    expect(service.hasPermission('products.read')).toBeFalse();
  });
});
