import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CatalogGallery } from '../../components/catalog-gallery/catalog-gallery';

@Component({
  selector: 'app-catalogo',
  imports: [CatalogGallery],
  templateUrl: './catalogo.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './catalogo.css',
})
export class Catalogo {}
