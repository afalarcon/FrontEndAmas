import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CatalogGallery } from '../../components/catalog-gallery/catalog-gallery';

@Component({
  selector: 'app-papeleria-creativa',
  imports: [CatalogGallery],
  templateUrl: './papeleria-creativa.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './papeleria-creativa.css',
})
export class PapeleriaCreativa {}
