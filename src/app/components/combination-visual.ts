import { Component, computed, input, signal, ChangeDetectionStrategy } from '@angular/core';
import {
  CombinationOption,
  PACKAGING_ICONS,
  combinationImageUrl,
} from '../core/combination.service';

@Component({
  selector: 'app-combination-visual',
  template: `
    @if (option().visualMode === 'image' && url() && failedUrl() !== url()) {
      <img
        [src]="url()"
        [alt]="option().name"
        loading="lazy"
        decoding="async"
        (error)="failedUrl.set(url())"
      />
    } @else if (option().visualMode === 'icon') {
      <span class="icon-holder" aria-hidden="true"
        ><span [class]="'illustration ' + illustration()"></span
      ></span>
    } @else {
      <span class="missing">Imagen no disponible</span>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './combination-visual.css',
})
export class CombinationVisual {
  readonly option = input.required<CombinationOption>();
  readonly url = computed(() => combinationImageUrl(this.option().imageUrl));
  readonly failedUrl = signal('');
  readonly illustration = computed(
    () =>
      PACKAGING_ICONS.find((icon) => icon.id === this.option().icon)?.illustration ?? 'box kraft',
  );
}
