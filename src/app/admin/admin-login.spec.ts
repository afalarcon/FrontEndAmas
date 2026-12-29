import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { AdminLogin } from './admin-login';
import { AuthService } from '../core/auth.service';
import { LoginResponse } from '../core/api.types';

describe('AdminLogin con detección sin zonas', () => {
  let response: Subject<LoginResponse>;
  let login: jasmine.Spy;
  let navigate: jasmine.Spy;
  beforeEach(async () => {
    response = new Subject<LoginResponse>();
    login = jasmine.createSpy('login').and.returnValue(response.asObservable());
    navigate = jasmine.createSpy('navigate').and.resolveTo(true);
    await TestBed.configureTestingModule({
      imports: [AdminLogin],
      providers: [provideZonelessChangeDetection(), {provide: AuthService, useValue: {login}}, {provide: Router, useValue: {navigate}}],
    }).compileComponents();
  });

  it('updates the visible error and re-enables access after an asynchronous failure', async () => {
    const fixture = TestBed.createComponent(AdminLogin);
    const component = fixture.componentInstance;
    component.email = 'demo@example.invalid'; component.password = 'ficticia';
    fixture.detectChanges();
    component.submit();
    component.submit();
    expect(login).toHaveBeenCalledTimes(1);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('button')?.textContent).toContain('Ingresando');
    response.error(new Error('Credenciales inválidas.'));
    await fixture.whenStable();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('Credenciales inválidas.');
    expect(view.querySelector('button')?.textContent).toContain('Ingresar');
    expect((view.querySelector('button') as HTMLButtonElement).disabled).toBeFalse();
  });

  it('navigates after successful asynchronous authentication', async () => {
    const fixture = TestBed.createComponent(AdminLogin);
    fixture.componentInstance.email = 'demo@example.invalid'; fixture.componentInstance.password = 'ficticia';
    fixture.detectChanges();
    fixture.componentInstance.submit();
    response.next({accessToken:'test', expiresAt:'2099-01-01T00:00:00Z', email:'demo@example.invalid', fullName:'Demo', roles:[], permissions:[]});
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledOnceWith(['/configuration']);
    expect(fixture.componentInstance.loading()).toBeFalse();
  });

  it('stops waiting and allows retry when the API does not respond', () => {
    jasmine.clock().install();
    try {
      const fixture = TestBed.createComponent(AdminLogin);
      const component = fixture.componentInstance;
      component.email = 'demo@example.invalid'; component.password = 'ficticia';
      fixture.detectChanges();
      component.submit();
      jasmine.clock().tick(15001);
      expect(component.loading()).toBeFalse();
      expect(component.error()).toContain('tardó demasiado');
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
