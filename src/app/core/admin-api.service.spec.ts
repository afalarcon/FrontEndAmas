import { AdminApiService } from './admin-api.service';
import { AuthService } from './auth.service';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';

describe('Admin API authentication errors', () => {
  for (const status of [401, 403]) {
    it('handles HTTP ' + status + ' consistently', () => {
      const logout = jasmine.createSpy('logout');
      const http = { get: () => throwError(() => new HttpErrorResponse({ status })) };
      const service = new AdminApiService(http as unknown as HttpClient, { logout } as unknown as AuthService);
      service.products().subscribe({
        next: () => fail('Expected error'),
        error: (error: Error) => expect(error.message).toBeTruthy(),
      });
      expect(logout).not.toHaveBeenCalled();
    });
  }
});
