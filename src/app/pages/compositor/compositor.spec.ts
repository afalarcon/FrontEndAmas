import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import {
  CombinationOption,
  CombinationPage,
  CombinationService,
} from '../../core/combination.service';
import { Compositor } from './compositor';

function option(id: string, kind: 'product' | 'packaging' = 'product'): CombinationOption {
  return {
    id,
    kind,
    productId: kind === 'product' ? id : null,
    name: id,
    packagingType: kind === 'packaging' ? 'caja' : null,
    visualMode: kind === 'product' ? 'image' : 'icon',
    icon: 'box',
    imageUrl: null,
    isActive: true,
    sortOrder: 0,
    revision: 'v1',
  };
}
function page(items: CombinationOption[], number = 1, hasMore = false): CombinationPage {
  return { items, page: number, pageSize: 12, hasMore };
}

describe('Compositor with administrated options', () => {
  let fixture: ComponentFixture<Compositor>;
  let component: Compositor;
  let service: jasmine.SpyObj<CombinationService>;
  let intersection: IntersectionObserverCallback;
  let observerOptions: IntersectionObserverInit | undefined;
  let observer: jasmine.SpyObj<IntersectionObserver>;
  beforeEach(async () => {
    service = jasmine.createSpyObj('CombinationService', ['list', 'save']);
    service.list.and.returnValue(of(page([option('Agenda'), option('Termo')])));
    observer = jasmine.createSpyObj('IntersectionObserver', [
      'observe',
      'disconnect',
      'unobserve',
      'takeRecords',
    ]);
    spyOn(window, 'IntersectionObserver').and.callFake(function (callback, options) {
      intersection = callback;
      observerOptions = options;
      return observer;
    });
    await TestBed.configureTestingModule({
      imports: [Compositor],
      providers: [
        provideZonelessChangeDetection(),
        { provide: CombinationService, useValue: service },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Compositor);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  it('loads only published product options and delays packaging until it is needed', () => {
    expect(service.list).toHaveBeenCalledOnceWith('product', 1);
    expect(component.products().map((item) => item.name)).toEqual(['Agenda', 'Termo']);
    expect(component.packaging()).toEqual([]);
    expect(fixture.nativeElement.textContent).not.toContain('Ilustraciones de ejemplo');
  });

  it('loads the next page inside the scroll card, deduplicates results and prevents concurrent requests', async () => {
    component.moreProducts.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(observerOptions?.root).toBe(fixture.nativeElement.querySelector('.product-picker'));
    const pending = new Subject<CombinationPage>();
    service.list.and.returnValue(pending);
    intersection([{ isIntersecting: true } as IntersectionObserverEntry], observer);
    component.loadMoreProducts();
    component.loadMoreProducts();
    expect(service.list.calls.count()).toBe(2);
    pending.next(page([option('Agenda'), option('Espejo')], 2));
    expect(component.products().map((item) => item.id)).toEqual(['Agenda', 'Termo', 'Espejo']);
    component.loadMoreProducts();
    expect(service.list.calls.count()).toBe(2);
  });

  it('keeps selected products after a page fails and retries the same page', () => {
    component.toggleProduct('Agenda');
    component.moreProducts.set(true);
    service.list.and.returnValue(throwError(() => new Error('Sin conexión')));
    component.loadMoreProducts();
    expect(component.productsError()).toBe('Sin conexión');
    expect(component.selectedIds()).toEqual(['Agenda']);
    service.list.and.returnValue(of(page([option('Espejo')], 2)));
    component.loadMoreProducts();
    expect(service.list.calls.mostRecent().args).toEqual(['product', 2]);
    expect(component.products().length).toBe(3);
  });

  it('ignores a late response for an old packaging type and retains selection across types', () => {
    component.toggleProduct('Agenda');
    const boxes = new Subject<CombinationPage>();
    const bags = new Subject<CombinationPage>();
    service.list.and.callFake((_kind, _page, _admin, type) => (type === 'caja' ? boxes : bags));
    component.goToStep(2);
    component.changePackagingType('bolsa');
    const bag = { ...option('Bolsa', 'packaging'), packagingType: 'bolsa' as const };
    bags.next(page([bag]));
    component.choosePackaging('Bolsa');
    boxes.next(page([option('Caja', 'packaging')]));
    expect(component.packaging().map((item) => item.id)).toEqual(['Bolsa']);
    component.changePackagingType('caja');
    expect(component.selectedPackaging()?.id).toBe('Bolsa');
    expect(component.selectedIds()).toEqual(['Agenda']);
  });

  it('renders icon packaging without loading its photo and keeps quotation inactive', () => {
    component.toggleProduct('Agenda');
    service.list.and.returnValue(
      of(page([{ ...option('Caja', 'packaging'), imageUrl: '/media/unused.png' }])),
    );
    component.goToStep(2);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.packaging-grid img')).toBeNull();
    component.choosePackaging('Caja');
    component.goToStep(3);
    fixture.detectChanges();
    const quote = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Continuar a cotización'),
    );
    expect(quote?.disabled).toBeTrue();
    component.toggleProduct('Agenda');
    expect(component.step()).toBe(1);
  });

  it('shows an empty or failed real library instead of falling back to fictitious products', () => {
    component.products.set([]);
    component.moreProducts.set(true);
    service.list.and.returnValue(throwError(() => new Error('No disponible')));
    component.loadMoreProducts();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.choice').length).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('Reintentar productos');
    service.list.and.returnValue(of(page([])));
    component.loadMoreProducts();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Aún no hay productos con fotografía individual',
    );
  });

  it('keeps separate designs and quantities when switching previews', () => {
    const item = { ...option('Termo'), imageUrl: '/a.png', images: [
      { id: 'a', url: '/a.png' }, { id: 'b', url: '/b.png' },
    ] };
    component.products.set([item]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const buttons = root.querySelectorAll<HTMLButtonElement>('.thumbnails button');
    expect(buttons.length).toBe(2);
    buttons[1].click();
    component.toggleProduct(item.id);
    expect(component.selectedProducts()[0].imageUrl).toBe('/b.png');
    buttons[0].click();
    expect(component.selectedProducts().length).toBe(1);
    component.toggleProduct(item.id);
    const first = component.selectedProducts()[0];
    component.adjust(first.key, 1);
    expect(component.selectedProducts().map(row => row.imageUrl)).toEqual(['/b.png', '/a.png']);
    expect(component.totalUnits()).toBe(3);
    component.removeDesign(first.key);
    expect(component.totalUnits()).toBe(1);
    expect(component.selectedProducts()[0].imageUrl).toBe('/a.png');
  });
});
