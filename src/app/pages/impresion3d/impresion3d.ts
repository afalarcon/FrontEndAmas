import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CatalogGallery } from '../../components/catalog-gallery/catalog-gallery';

@Component({
  selector: 'app-impresion3d',
  imports: [CatalogGallery],
  templateUrl: './impresion3d.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './impresion3d.css',
})
export class Impresion3d {

}
