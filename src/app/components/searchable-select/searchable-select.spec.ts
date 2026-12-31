import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { SearchableSelect } from './searchable-select';

describe('SearchableSelect', () => {
  let fixture: ComponentFixture<SearchableSelect>;
  let component: SearchableSelect;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SearchableSelect], providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(SearchableSelect);
    component = fixture.componentInstance;
    component.id = 'test';
    component.label = 'Producto';
    fixture.componentRef.setInput('options', [{ id: '1', name: 'Corazón' }, { id: '2', name: 'Caja' }]);
    component.writeValue('2');
    fixture.detectChanges();
  });
  it('filters in the selection input and selects with keyboard', () => {
    const changed = jasmine.createSpy('changed');
    component.registerOnChange(changed);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.dispatchEvent(new FocusEvent('focus'));
    input.value = 'corazon'; input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('[role=option]').length).toBe(1);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(changed).toHaveBeenCalledWith('1');
    expect(input.value).toBe('Corazón');
  });
  it('restores the selected value when search is abandoned', () => {
    component.show();
    component.search({ target: { value: 'nada' } } as unknown as Event);
    component.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.query).toBe('Caja');
    expect(component.value).toBe('2');
  });
  it('reopens while focused and rejects unmatched text', () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.focus();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[role=option]').click();
    fixture.detectChanges();
    input.click();
    fixture.detectChanges();
    expect(input.value).toBe('');
    input.value = 'xyz';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sin resultados');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    input.blur();
    fixture.detectChanges();
    expect(component.value).toBe('1');
    expect(input.value).toBe('Corazón');
  });

  it('closes and restores the selection when disabled', () => {
    component.show();
    component.setDisabledState(true);
    fixture.changeDetectorRef.markForCheck();
    component.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    expect(component.open).toBeFalse();
    expect(component.query).toBe('Caja');
    expect(fixture.nativeElement.querySelector('input').disabled).toBeTrue();
  });
});
