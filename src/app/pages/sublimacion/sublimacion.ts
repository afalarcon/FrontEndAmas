import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CatalogGallery } from '../../components/catalog-gallery/catalog-gallery';

@Component({
  selector: 'app-sublimacion',
  imports: [CatalogGallery],
  templateUrl: './sublimacion.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sublimacion.css',
})
export class Sublimacion {}
