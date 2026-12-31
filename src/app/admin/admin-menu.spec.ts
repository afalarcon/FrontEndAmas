import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AdminDashboard } from './admin-dashboard';
import { AuthService } from '../core/auth.service';

describe('Administrative menu', () => {
  let original: [string | null, string | null];
  beforeEach(async () => {
    original = [localStorage.getItem('amas_admin_token'), localStorage.getItem('amas_admin_expires_at')];
    const payload = btoa(JSON.stringify({ permission: ['admin.full_access'] })).replace(/=/g, '');
    localStorage.setItem('amas_admin_token', 'e30.' + payload + '.test');
    localStorage.setItem('amas_admin_expires_at', new Date(Date.now() + 60000).toISOString());
    await TestBed.configureTestingModule({
      imports: [AdminDashboard],
      providers: [provideZonelessChangeDetection(), provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
  });
  afterEach(() => {
    TestBed.inject(AuthService).ngOnDestroy();
    for (const [index, key] of ['amas_admin_token', 'amas_admin_expires_at'].entries()) {
      if (original[index] === null) localStorage.removeItem(key);
      else localStorage.setItem(key, original[index]!);
    }
  });
  it('shows authorized sections for a full access token', () => {
    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('#admin-navigation button'))
      .map(button => button.textContent?.trim());
    expect(buttons).toContain('Productos');
    expect(buttons).toContain('Usuarios');
  });

  it('hides sections without their corresponding permissions', () => {
    const payload = btoa(JSON.stringify({ permission: ['products.read'] })).replace(/=/g, '');
    localStorage.setItem('amas_admin_token', 'e30.' + payload + '.test');
    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('#admin-navigation button'))
      .map(button => button.textContent?.trim());
    expect(buttons).toContain('Productos');
    expect(buttons).not.toContain('Usuarios');
  });

  it('restricts user and role management controls to full administrators', () => {
    const payload = btoa(JSON.stringify({ permission: ['users.read', 'users.create', 'users.update', 'roles.create', 'roles.update'] })).replace(/=/g, '');
    localStorage.setItem('amas_admin_token', 'e30.' + payload + '.test');
    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.componentInstance.activeTab = 'users';
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Usuarios');
    expect(text).not.toContain('Crear usuario');
    expect(text).not.toContain('Crear rol');
  });

  it('allows a full administrator to see user and role management controls', () => {
    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.componentInstance.activeTab = 'users';
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Crear usuario');
    expect(text).toContain('Crear rol');
  });

  it('summarizes active items without combining different units', () => {
    const fixture = TestBed.createComponent(AdminDashboard);
    const component = fixture.componentInstance;
    const item = (id: string, stock: number, minimum: number, active = true) => ({
      id, inventoryItemNumber: 1, productId: null, productName: null, name: id, sku: id,
      type: 'Supply', unit: id === 'out' ? 'kg' : 'unidad', currentStock: stock,
      minimumStock: minimum, isActive: active, imageUrl: null, imageFileName: null,
      imageContentType: null, imageSizeBytes: null, isBelowMinimum: stock <= minimum,
    });
    component.dashboardLoaded = true;
    component.inventoryItems = [item('low', 2, 3), item('out', 0, 0), item('inactive', 0, 2, false), item('ok', 8, 1)];
    expect(component.activeInventoryItems.length).toBe(3);
    expect(component.outOfStockItems).toBe(1);
    expect(component.lowStockItems).toBe(2);
    expect(component.inventoryAlerts.map(i => i.id)).toEqual(['out', 'low']);
    expect(component.healthyStockItems).toBe(1);
    expect(component.stockAttentionItems).toBe(1);
    expect(component.healthyStockPercent).toBe(33);
    expect(component.inventoryTypeBreakdown).toEqual([{label: 'Insumos', count: 3, percent: 100}]);
    component.inventoryAlertFilter = 'out';
    expect(component.filteredInventoryAlerts.map(i => i.id)).toEqual(['out']);
    component.inventoryAlertFilter = 'low';
    expect(component.filteredInventoryAlerts.map(i => i.id)).toEqual(['low']);
    component.inventoryAlertFilter = 'all';
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Inventario que requiere atención');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Unidades totales');
  });

  it('does not show zero-valued metrics before data is loaded', () => {
    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.querySelector('[aria-label="Resumen del negocio"]')).toBeNull();
    expect(view.textContent).toContain('Cargando el resumen');
  });
});
