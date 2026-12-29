import {
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Product } from '../core/api.types';
import { AuthService } from '../core/auth.service';
import {
  DraftPhoto,
  combinationImageUrl,
  CombinationKind,
  CombinationOption,
  CombinationPayload,
  CombinationService,
  PACKAGING_ICONS,
  PACKAGING_TYPES,
} from '../core/combination.service';
import { prepareCombinationImage } from '../core/combination-image-upload';
import { CombinationVisual } from '../components/combination-visual';
import { SearchableSelect } from '../components/searchable-select/searchable-select';

@Component({
  selector: 'app-admin-combinations',
  imports: [FormsModule, CombinationVisual, SearchableSelect],
  templateUrl: './admin-combinations.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-combinations.css',
})
export class AdminCombinations implements OnInit, OnDestroy {
  readonly products = input<Product[]>([]);
  private readonly api = inject(CombinationService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  readonly canWrite = computed(() => this.auth.hasPermission('content.update'));
  readonly kind = signal<CombinationKind>('product');
  readonly options = signal<CombinationOption[]>([]);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly preparing = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly pendingDelete = signal<CombinationOption | null>(null);
  readonly more = signal(false);
  readonly page = signal(1);
  readonly photos = signal<DraftPhoto[]>([]);
  readonly photoUrl = combinationImageUrl;
  readonly maxPhotos = 8;
  readonly imagePreview = signal('');
  readonly packagingTypes = PACKAGING_TYPES;
  readonly icons = PACKAGING_ICONS;
  readonly visualModes = [{ id: 'icon', name: 'Icono ligero' }, { id: 'image', name: 'Imagen propia' }];
  editing: CombinationOption | null = null;
  form: CombinationPayload = this.emptyForm('product');
  image: File | null = null;
  private sequence = 0;
  private imageSequence = 0;
  private objectUrl = '';

  ngOnInit(): void {
    this.load();
  }
  ngOnDestroy(): void {
    this.imageSequence++;
    this.clearPhotos();
    this.revokePreview();
  }

  changeKind(kind: CombinationKind): void {
    if (this.saving()) return;
    this.kind.set(kind);
    this.page.set(1);
    this.resetForm();
    this.load();
  }
  load(page = this.page()): void {
    this.pendingDelete.set(null);
    const sequence = ++this.sequence;
    this.loading.set(true);
    this.error.set('');
    this.api
      .list(this.kind(), page, true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (sequence !== this.sequence) return;
          this.options.set(result.items);
          this.more.set(result.hasMore);
          this.page.set(result.page);
          this.loading.set(false);
        },
        error: (error: Error) => {
          if (sequence === this.sequence) {
            this.error.set(error.message);
            this.loading.set(false);
          }
        },
      });
  }
  resetForm(): void {
    this.clearPhotos();
    this.imageSequence++;
    this.preparing.set(false);
    this.editing = null;
    this.form = this.emptyForm(this.kind());
    this.image = null;
    this.imagePreview.set('');
    this.revokePreview();
  }
  readonly productOptions = computed(() =>
    this.products().map(({ id, name, isActive, productNumber, sku }) => ({
      id,
      name: name + (isActive ? '' : ' (inactivo)'),
      detail: [productNumber ? '#' + productNumber : '', sku].filter(Boolean).join(' · '),
    })),
  );
  edit(option: CombinationOption): void {
    if (this.saving()) return;
    this.pendingDelete.set(null);
    this.resetForm();
    this.editing = option;
    if (option.kind === 'product') {
      this.photos.set(option.images?.length ? [...option.images] :
        option.imageUrl ? [{ id: option.id, url: option.imageUrl }] : []);
    }
    this.form = {
      kind: option.kind,
      productId: option.productId,
      name: option.name,
      packagingType: option.packagingType,
      visualMode: option.visualMode,
      icon: option.icon,
      isActive: option.isActive,
      sortOrder: option.sortOrder,
      revision: option.revision,
    };
    this.error.set('');
    this.success.set('');
  }
  private clearPhotos(): void {
    for (const photo of this.photos()) if (photo.file) URL.revokeObjectURL(photo.url);
    this.photos.set([]);
  }

  async addPhotos(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || this.preparing() || !this.canWrite() || this.saving()) return;
    if (files.length + this.photos().length > this.maxPhotos) {
      this.error.set('Puedes añadir hasta 8 fotos por producto.');
      return;
    }
    const sequence = ++this.imageSequence;
    this.preparing.set(true);
    this.error.set('');
    try {
      const prepared: File[] = [];
      for (const file of files) {
        prepared.push(await prepareCombinationImage(file));
        if (sequence !== this.imageSequence) return;
      }
      this.photos.update(current => [...current, ...prepared.map(file => ({
        id: crypto.randomUUID(), url: URL.createObjectURL(file), file,
      }))]);
    } catch (error) {
      if (sequence === this.imageSequence)
        this.error.set(error instanceof Error ? error.message : 'No se pudieron preparar las fotos.');
    } finally {
      if (sequence === this.imageSequence) this.preparing.set(false);
    }
  }

  movePhoto(from: number, to: number): void {
    const next = [...this.photos()];
    if (!this.canWrite() || this.saving() || !next[from] || !next[to]) return;
    next.splice(to, 0, ...next.splice(from, 1));
    this.photos.set(next);
  }

  removePhoto(photo: DraftPhoto): void {
    if (!this.canWrite() || this.saving()) return;
    if (photo.file) URL.revokeObjectURL(photo.url);
    this.photos.update(items => items.filter(item => item.id !== photo.id));
  }

  async selectImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const sequence = ++this.imageSequence;
    this.preparing.set(true);
    this.error.set('');
    try {
      const image = await prepareCombinationImage(file);
      if (sequence !== this.imageSequence) return;
      this.revokePreview();
      this.image = image;
      this.objectUrl = URL.createObjectURL(image);
      this.imagePreview.set(this.objectUrl);
    } catch (error) {
      if (sequence === this.imageSequence)
        this.error.set(error instanceof Error ? error.message : 'No pudimos preparar esta imagen.');
    } finally {
      if (sequence === this.imageSequence) this.preparing.set(false);
      input.value = '';
    }
  }
  previewOption(): CombinationOption {
    return {
      ...this.form,
      id: this.editing?.id ?? 'preview',
      revision: this.editing?.revision ?? '',
      name:
        this.form.kind === 'product'
          ? (this.products().find((item) => item.id === this.form.productId)?.name ?? 'Producto')
          : this.form.name,
      imageUrl: this.form.kind === 'product' ? this.photos()[0]?.url ?? null : this.imagePreview() || this.editing?.imageUrl || null,
    };
  }
  setVisualMode(): void {
    if (this.form.visualMode === 'icon') {
      this.imageSequence++;
      this.preparing.set(false);
      this.image = null;
      this.imagePreview.set('');
      this.revokePreview();
    }
  }
  save(): void {
    if (!this.canWrite() || this.saving() || this.preparing()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const id = this.editing?.id ?? null;
    const request = this.form.kind === 'product'
      ? this.api.save(id, this.form, null, this.photos())
      : this.api.save(id, this.form, this.image);
    request
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (option) => {
          this.saving.set(false);
          this.resetForm();
          this.success.set(
            option.isActive
              ? 'Configuración guardada y publicada.'
              : 'Borrador guardado. No se muestra al cliente.',
          );
          this.load(1);
        },
        error: (error: Error) => {
          this.saving.set(false);
          this.error.set(error.message);
        },
      });
  }
  toggleActive(option: CombinationOption): void {
    if (!this.canWrite() || this.saving() || this.loading()) return;
    this.pendingDelete.set(null);
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const { id, imageUrl, images, ...payload } = option;
    this.api
      .save(id, { ...payload, isActive: !option.isActive }, null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          if (this.editing?.id === id) this.resetForm();
          this.success.set(
            updated.isActive
              ? 'Opción activada en el combinador.'
              : 'Opción inactivada. Ya no se muestra al cliente.',
          );
          this.load();
        },
        error: (error: Error) => {
          this.saving.set(false);
          this.error.set(error.message);
        },
      });
  }
  requestDelete(option: CombinationOption): void {
    if (!this.canWrite() || this.saving() || this.loading()) return;
    this.error.set('');
    this.success.set('');
    this.pendingDelete.set(option);
  }
  confirmDelete(): void {
    const option = this.pendingDelete();
    if (!option || !this.canWrite() || this.saving() || this.loading()) return;
    this.saving.set(true);
    this.error.set('');
    this.api
      .remove(option.id, option.revision)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          if (this.editing?.id === option.id) this.resetForm();
          this.pendingDelete.set(null);
          this.success.set('Opción eliminada del combinador.');
          this.load(this.options().length === 1 && this.page() > 1 ? this.page() - 1 : this.page());
        },
        error: (error: Error) => {
          this.saving.set(false);
          this.error.set(error.message);
        },
      });
  }
  productInactive(option: CombinationOption): boolean {
    return (
      option.kind === 'product' &&
      !this.products().some((product) => product.id === option.productId && product.isActive)
    );
  }
  private emptyForm(kind: CombinationKind): CombinationPayload {
    return {
      kind,
      productId: null,
      name: '',
      packagingType: kind === 'packaging' ? 'caja' : null,
      visualMode: kind === 'product' ? 'image' : 'icon',
      icon: 'box',
      isActive: false,
      sortOrder: 0,
    };
  }
  private revokePreview(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = '';
  }
}
