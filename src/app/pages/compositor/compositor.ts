import {
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  combinationImageUrl,
  CombinationOption,
  CombinationService,
  PACKAGING_TYPES,
  PackagingType,
} from '../../core/combination.service';
import { CombinationVisual } from '../../components/combination-visual';

import { prepareReference } from '../../core/customer-reference';

type Selection = CombinationOption & { key: string; label: string; quantity: number };

@Component({
  selector: 'app-compositor',
  imports: [CombinationVisual],
  templateUrl: './compositor.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './compositor.css',
})
export class Compositor implements OnInit, OnDestroy {
  private readonly service = inject(CombinationService);
  private readonly destroyRef = inject(DestroyRef);
  private productScroller?: HTMLElement;
  private loadMoreTrigger?: HTMLElement;
  @ViewChild('productScroller') set scroller(value: ElementRef<HTMLElement> | undefined) {
    this.productScroller = value?.nativeElement;
    this.observeProducts();
  }
  @ViewChild('loadMoreTrigger') set trigger(value: ElementRef<HTMLElement> | undefined) {
    this.loadMoreTrigger = value?.nativeElement;
    this.observeProducts();
  }
  private observer?: IntersectionObserver;
  private productPage = 0;
  private packagingPage = 0;
  private packagingSequence = 0;
  private loadedPackagingType: PackagingType | null = null;

  readonly products = signal<CombinationOption[]>([]);
  readonly packaging = signal<CombinationOption[]>([]);
  readonly loadingProducts = signal(false);
  readonly loadingPackaging = signal(false);
  readonly productsError = signal('');
  readonly packagingError = signal('');
  readonly moreProducts = signal(true);
  readonly morePackaging = signal(true);
  readonly step = signal<1 | 2 | 3>(1);
  readonly selectedProducts = signal<Selection[]>([]);
  readonly totalUnits = computed(() => this.selectedProducts().reduce((n, row) => n + row.quantity, 0));
  readonly instructions = signal('');
  readonly reference = signal('');
  readonly processing = signal(false);
  readonly referenceError = signal('');
  readonly selectedIds = computed(() => this.selectedProducts().map((item) => item.id));
  readonly packagingTypes = PACKAGING_TYPES;
  readonly packagingType = signal<PackagingType>('caja');
  readonly selectedPackaging = signal<CombinationOption | null>(null);
  readonly selectedPackagingId = computed(() => this.selectedPackaging()?.id ?? '');
  readonly visiblePackaging = computed(() => this.packaging());

  ngOnInit(): void {
    this.loadMoreProducts();
  }
  private observeProducts(): void {
    const sentinel = this.loadMoreTrigger;
    this.observer?.disconnect();
    if (!sentinel || !this.productScroller || typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !this.productsError())
          this.loadMoreProducts();
      },
      { root: this.productScroller, rootMargin: '120px' },
    );
    this.observer.observe(sentinel);
  }
  ngOnDestroy(): void {
    this.clearReference();
    this.observer?.disconnect();
  }

  loadMoreProducts(): void {
    if (this.loadingProducts() || !this.moreProducts()) return;
    this.loadingProducts.set(true);
    this.productsError.set('');
    this.service
      .list('product', this.productPage + 1)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.products.update((items) => this.merge(items, page.items));
          this.productPage = page.page;
          this.moreProducts.set(page.hasMore);
          this.loadingProducts.set(false);
        },
        error: (error: Error) => {
          this.productsError.set(error.message);
          this.loadingProducts.set(false);
        },
      });
  }

  changePackagingType(type: PackagingType): void {
    this.packagingType.set(type);
    this.packagingSequence++;
    this.packagingPage = 0;
    this.packaging.set([]);
    this.morePackaging.set(true);
    this.loadingPackaging.set(false);
    this.loadedPackagingType = type;
    this.loadMorePackaging();
  }

  loadMorePackaging(): void {
    if (this.loadingPackaging() || !this.morePackaging()) return;
    const sequence = this.packagingSequence;
    this.loadingPackaging.set(true);
    this.packagingError.set('');
    this.service
      .list('packaging', this.packagingPage + 1, false, this.packagingType())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (sequence !== this.packagingSequence) return;
          this.packaging.update((items) => this.merge(items, page.items));
          this.packagingPage = page.page;
          this.morePackaging.set(page.hasMore);
          this.loadingPackaging.set(false);
        },
        error: (error: Error) => {
          if (sequence !== this.packagingSequence) return;
          this.packagingError.set(error.message);
          this.loadingPackaging.set(false);
        },
      });
  }

  readonly photoUrl = combinationImageUrl;

  choosePhoto(item: CombinationOption, url: string): void {
    if (!item.images?.some(photo => photo.url === url)) return;
    const update = (items: CombinationOption[]) =>
      items.map(current => current.id === item.id ? { ...current, imageUrl: url } : current);
    this.products.update(update);
  }

  private design(item: CombinationOption) {
    const index = item.images?.findIndex(photo => photo.url === item.imageUrl) ?? -1;
    const key = JSON.stringify([item.id, item.images?.[index]?.id ?? null]);
    const label = index >= 0 && (item.images?.length ?? 0) > 1
      ? item.name + ' · Diseño ' + (index + 1) : item.name;
    return { key, label };
  }

  selection(item: CombinationOption) {
    const { key } = this.design(item);
    return this.selectedProducts().find(row => row.key === key);
  }

  toggleProduct(id: string): void {
    const product = this.products().find(item => item.id === id);
    if (!product) return;
    const row = this.selection(product);
    if (row) this.removeDesign(row.key);
    else this.selectedProducts.update(rows => [...rows, { ...product, ...this.design(product), quantity: 1 }]);
  }

  removeDesign(key: string): void {
    this.selectedProducts.update(rows => rows.filter(row => row.key !== key));
    if (!this.selectedProducts().length) this.step.set(1);
  }

  adjust(key: string, delta: 1 | -1): void {
    this.selectedProducts.update(rows => rows.map(row => row.key === key
      ? { ...row, quantity: Math.max(1, Math.min(99, row.quantity + delta)) } : row));
  }

  clearReference(): void {
    if (this.reference()) URL.revokeObjectURL(this.reference());
    this.reference.set('');
    this.referenceError.set('');
  }

  async attach(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.processing()) return;
    this.processing.set(true);
    this.referenceError.set('');
    try {
      const optimized = await prepareReference(file);
      if (this.destroyRef.destroyed) return;
      this.clearReference();
      this.reference.set(URL.createObjectURL(optimized));
    } catch (error) {
      this.referenceError.set(error instanceof Error ? error.message : 'No se pudo procesar la imagen.');
    } finally {
      this.processing.set(false);
    }
  }

  choosePackaging(id: string): void {
    const item = this.packaging().find((option) => option.id === id);
    if (item) this.selectedPackaging.set(item);
  }
  goToStep(step: 1 | 2 | 3): void {
    if (step > 1 && !this.selectedProducts().length) return;
    if (step === 3 && !this.selectedPackaging()) return;
    this.step.set(step);
    if (step === 2 && this.loadedPackagingType === null)
      this.changePackagingType(this.packagingType());
  }
  private merge(existing: CombinationOption[], incoming: CombinationOption[]): CombinationOption[] {
    const result = new Map(existing.map((item) => [item.id, item]));
    for (const item of incoming) result.set(item.id, item);
    return [...result.values()];
  }
}
