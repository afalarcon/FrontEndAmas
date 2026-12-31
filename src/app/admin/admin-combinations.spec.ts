import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal, WritableSignal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { CombinationOption, CombinationService } from '../core/combination.service';
import { AdminCombinations } from './admin-combinations';

const packaging: CombinationOption = {
  id: 'box1',
  kind: 'packaging',
  productId: null,
  name: 'Caja propia',
  packagingType: 'caja',
  visualMode: 'image',
  icon: 'box',
  imageUrl: '/media/current.png',
  isActive: true,
  sortOrder: 1,
  revision: 'revision-current',
};

describe('AdminCombinations', () => {
  let fixture: ComponentFixture<AdminCombinations>;
  let component: AdminCombinations;
  let service: jasmine.SpyObj<CombinationService>;
  let auth: jasmine.SpyObj<AuthService>;
  let allowed: WritableSignal<boolean>;
  beforeEach(async () => {
    service = jasmine.createSpyObj('CombinationService', ['list', 'save', 'remove']);
    service.list.and.returnValue(of({ items: [], page: 1, pageSize: 12, hasMore: false }));
    auth = jasmine.createSpyObj('AuthService', ['hasPermission']);
    allowed = signal(true);
    auth.hasPermission.and.callFake(() => allowed());
    await TestBed.configureTestingModule({
      imports: [AdminCombinations],
      providers: [
        provideZonelessChangeDetection(),
        { provide: CombinationService, useValue: service },
        { provide: AuthService, useValue: auth },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AdminCombinations);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());
  it('opens with drafts by default and reads the authenticated administrative page', () => {
    expect(service.list).toHaveBeenCalledOnceWith('product', 1, true);
    expect(component.form.isActive).toBeFalse();
    expect(component.form.visualMode).toBe('image');
  });
  it('switches a stored photo to an icon without uploading or losing its revision', () => {
    component.changeKind('packaging');
    component.edit(packaging);
    component.form.visualMode = 'icon';
    component.setVisualMode();
    service.save.and.returnValue(of({ ...packaging, visualMode: 'icon' }));
    component.save();
    const args = service.save.calls.mostRecent().args;
    expect(args[0]).toBe('box1');
    expect(args[1].revision).toBe('revision-current');
    expect(args[1].visualMode).toBe('icon');
    expect(args[2]).toBeNull();
  });
  it('keeps the draft when a concurrent edit or network error prevents saving', () => {
    component.changeKind('packaging');
    component.edit(packaging);
    component.form.name = 'Mi cambio';
    service.save.and.returnValue(throwError(() => new Error('Actualiza la lista')));
    component.save();
    expect(component.form.name).toBe('Mi cambio');
    expect(component.editing?.id).toBe('box1');
    expect(component.error()).toBe('Actualiza la lista');
    expect(component.saving()).toBeFalse();
  });
  it('does not submit changes for a read-only role', () => {
    allowed.set(false);
    component.save();
    expect(service.save).not.toHaveBeenCalled();
  });
  it('inactivates directly with the saved revision and preserves a different draft', () => {
    component.form.name = 'Borrador sin guardar';
    service.save.and.returnValue(of({ ...packaging, isActive: false }));
    component.toggleActive(packaging);
    expect(service.save).toHaveBeenCalledWith(
      'box1',
      jasmine.objectContaining({ isActive: false, revision: 'revision-current' }),
      null,
    );
    expect(component.form.name).toBe('Borrador sin guardar');
    expect(component.success()).toContain('inactivada');
  });
  it('requires confirmation and permits cancelling deletion without sending a request', () => {
    component.options.set([packaging]);
    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    buttons.find((button) => button.textContent?.trim() === 'Eliminar')!.click();
    fixture.detectChanges();
    expect(service.remove).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'El producto y las imágenes del catálogo se conservan',
    );
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Cancelar')!
      .click();
    component.confirmDelete();
    expect(service.remove).not.toHaveBeenCalled();
  });
  it('deletes only after confirmation and returns to the previous page when the last row is removed', () => {
    component.options.set([packaging]);
    component.page.set(2);
    component.edit(packaging);
    service.remove.and.returnValue(of(true));
    component.requestDelete(packaging);
    component.confirmDelete();
    expect(service.remove).toHaveBeenCalledOnceWith('box1', 'revision-current');
    expect(component.editing).toBeNull();
    expect(service.list).toHaveBeenCalledWith('product', 1, true);
    expect(component.pendingDelete()).toBeNull();
  });
  it('retains the option and draft if deletion conflicts with another administrator', () => {
    component.options.set([packaging]);
    component.edit(packaging);
    service.remove.and.returnValue(throwError(() => new Error('Actualiza la lista')));
    component.requestDelete(packaging);
    component.confirmDelete();
    expect(component.options()).toEqual([packaging]);
    expect(component.editing?.id).toBe('box1');
    expect(component.error()).toBe('Actualiza la lista');
    expect(component.saving()).toBeFalse();
  });
  it('does not expose or execute activation and deletion for read-only roles', () => {
    allowed.set(false);
    component.options.set([packaging]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Eliminar');
    expect(fixture.nativeElement.textContent).not.toContain('Inactivar');
    component.toggleActive(packaging);
    component.requestDelete(packaging);
    component.confirmDelete();
    expect(service.save).not.toHaveBeenCalled();
    expect(service.remove).not.toHaveBeenCalled();
  });

  it('finds a product by name, SKU and number in one dropdown and saves its ID', async () => {
    fixture.componentRef.setInput('products', [
      { id: 'abc', name: 'Tazón azul', sku: 'TAZ-77', productNumber: 42, isActive: true },
      { id: 'def', name: 'Tazón rosa', sku: 'TAZ-88', productNumber: 43, isActive: true },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const input = root.querySelector<HTMLInputElement>('input#combination-product')!;
    expect(root.querySelectorAll('#combination-product').length).toBe(1);
    expect(input.placeholder).toContain('Buscar');
    input.focus();
    for (const term of ['TAZ-77', '42', 'AZUL tazon']) {
      input.value = term;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      const matches = root.querySelectorAll('[role=option]');
      expect(matches.length).toBe(1);
      expect(matches[0].textContent).toContain('Tazón azul');
    }
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(component.form.productId).toBe('abc');
    expect(input.value).toBe('Tazón azul');
  });

  it('reorders and removes product previews without mutating the saved option', () => {
    const images = [{ id: 'a', url: '/a.png' }, { id: 'b', url: '/b.png' }];
    component.edit({ ...packaging, kind: 'product', productId: 'p', images });
    component.movePhoto(1, 0);
    expect(component.previewOption().imageUrl).toBe('/b.png');
    component.removePhoto(images[1]);
    expect(component.previewOption().imageUrl).toBe('/a.png');
    expect(images.length).toBe(2);
    component.resetForm();
    expect(component.photos()).toEqual([]);
  });
});
