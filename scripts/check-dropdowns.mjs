import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Existing controls only. Remove each exception when migrating its form.
const legacy = new Set([
  ...['invoiceLineItem', 'categoryId', 'inventoryItemType', 'inventoryItemProductId',
      'inventoryMovementType', 'supplierCategoryId', 'supplierStatus']
    .map(name => 'admin/admin-dashboard.html:' + name),
  'components/footer/footer.html:requestType',
  'components/catalog-gallery/catalog-gallery.html:selectedSlug',
]);

for (const file of readdirSync('src/app', { recursive: true })) {
  if (!/\.(html|ts)$/.test(file) || file.endsWith('.spec.ts')) continue;
  const source = readFileSync(join('src/app', file), 'utf8').replace(/<!--[^]*?-->/g, '');
  for (const [tag] of source.matchAll(/<select(?=\s|>)[^>]*>/gi)) {
    const name = tag.match(/\sname=["']([^"']+)["']/)?.[1] ??
      tag.match(/\[\(ngModel\)\]=["']([^"']+)["']/)?.[1];
    if (legacy.delete(file.replaceAll('\\', '/') + ':' + name)) continue;
    console.error(file + ' — Usa app-searchable-select con búsqueda integrada.');
    process.exitCode = 1;
  }
}
