import { Component, ElementRef, forwardRef, Input, OnChanges, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

export interface SearchableOption {
  id: string;
  name: string;
  detail?: string;
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

@Component({
  selector: 'app-searchable-select',
  host: { '[attr.id]': 'null' },
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SearchableSelect), multi: true }],
  templateUrl: './searchable-select.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './searchable-select.css',
})
export class SearchableSelect implements ControlValueAccessor, OnChanges {
  @Input({ required: true }) id = '';
  @Input({ required: true }) label = '';
  @Input() placeholder = 'Buscar y seleccionar';
  @Input() options: readonly SearchableOption[] = [];
  @ViewChild('list') list?: ElementRef<HTMLElement>;

  value: string | null = null;
  query = '';
  open = false;
  disabled = false;
  activeIndex = -1;
  filtered: readonly SearchableOption[] = [];
  private index: string[] = [];
  private change: (value: string | null) => void = () => {};
  private touched: () => void = () => {};

  ngOnChanges(): void {
    this.index = this.options.map(o => normalize(o.name + ' ' + (o.detail ?? '')));
    if (this.open) this.filter();
    else this.restore();
  }

  writeValue(value: string | null): void {
    this.value = value;
    this.restore();
  }

  registerOnChange(fn: (value: string | null) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.touched = fn; }

  setDisabledState(disabled: boolean): void {
    this.disabled = disabled;
    if (disabled) this.restore();
  }

  show(): void {
    if (this.disabled || this.open) return;
    this.open = true;
    this.query = '';
    this.filter();
  }

  search(event: Event): void {
    if (this.disabled) return;
    const input = event.target as HTMLInputElement;
    if (!this.open && this.value !== null && event instanceof InputEvent && event.data) {
      input.value = event.data;
    }
    this.open = true;
    this.query = input.value;
    this.filter();
  }

  private filter(): void {
    const terms = normalize(this.query).split(/\s+/).filter(Boolean);
    this.filtered = terms.length
      ? this.options.filter((_, i) => terms.every(term => this.index[i]?.includes(term)))
      : this.options;
    this.activeIndex = -1;
    if (this.list) this.list.nativeElement.scrollTop = 0;
  }

  choose(option: SearchableOption): void {
    if (this.disabled || !this.open) return;
    this.value = option.id;
    this.restore();
    this.change(option.id);
    this.touched();
  }

  onFocusOut(event: FocusEvent): void {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
      this.restore();
      this.touched();
    }
  }

  onKeydown(event: KeyboardEvent): void {
    if (this.disabled || event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.show();
      const count = this.filtered.length;
      if (!count) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex = this.activeIndex < 0 && step < 0
        ? count - 1 : (this.activeIndex + step + count) % count;
      this.list?.nativeElement.children[this.activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && this.open) {
      event.preventDefault();
      const option = this.filtered[this.activeIndex] ?? (this.filtered.length === 1 ? this.filtered[0] : null);
      if (option) this.choose(option);
    } else if (event.key === 'Escape' && this.open) {
      event.preventDefault();
      event.stopPropagation();
      this.restore();
    }
  }

  private restore(): void {
    this.open = false;
    this.activeIndex = -1;
    this.query = this.options.find(o => o.id === this.value)?.name ?? '';
  }
}
