# Combinador — productos individuales y empaques

Actualizado el 2026-10-26. El bosquejo se convirtió en una primera implementación conectada a la API. El alcance funcional está en `../../docs/requirements/REQ-001-compositor-productos-catalogo.md`.

## Preparar contenido desde administración

1. Ingresar al panel y abrir **Combinador → Productos individuales**.
2. Elegir un producto existente, cargar una foto de ese producto por separado y revisar la vista previa. La galería original no se modifica.
3. Definir el orden, marcar **Publicar en el combinador** y guardar. Sin marcarlo se guarda como borrador. Un producto inactivo no puede publicarse.
4. Abrir **Empaques**. Escribir nombre, elegir caja/bolsa/acetato y seleccionar **Icono ligero** o **Imagen propia**.
5. Revisar la vista previa, ordenar y publicar. Cada tarjeta permite **Activar/Inactivar** directamente. Inactivar conserva la configuración para recuperarla. **Eliminar** pide confirmación y retira solo la opción del combinador; el producto y las fotos del catálogo permanecen intactos. También puede ocultarse desde el formulario desmarcando publicación.

El usuario necesita `content.read` para entrar y `content.update` para guardar, o `admin.full_access`. Si otro administrador cambió una opción, el formulario se conserva y se solicita actualizar la lista antes de volver a editarla.

Las imágenes fuente admiten PNG/JPEG/WebP de hasta 10 MB. El navegador prepara una copia de máximo 600 px de lado y 2 MB para cargarla. Usar fotos individuales, preferiblemente sin fondo. La selección de icono no carga fotografías en la página pública. No se descargan modelos de IA ni dependencias de edición de capas.

## Selección pública

Abrir `/crea-tu-combinacion`. La tarjeta «¿Qué quieres incluir?» tiene scroll interno y carga bloques de 12 opciones; el botón «Ver más productos» ofrece una alternativa. Los productos elegidos se mantienen al cargar más opciones y al cambiar de empaque.

El cliente elige al menos un producto, un empaque y revisa el resumen. Los empaques se consultan cuando se necesitan, por tipo. La vista dentro del empaque, la imagen final y el envío a cotización/webhook siguen pendientes. Recargar la página reinicia la selección.

Una biblioteca vacía muestra un mensaje: primero hay que configurar y publicar opciones reales. No se reutiliza automáticamente una foto de conjunto del catálogo.

## Desarrollo y verificación

Se requiere API con el SQL de esta entrega aplicado en una base de pruebas y almacenamiento de medios local configurado. El front utiliza su configuración habitual de API; no se agregó un host productivo ni un proxy permanente.

```sh
npm start -- --host 127.0.0.1 --port 8080
npm test -- --watch=false --browsers=ChromeHeadless --include='src/app/pages/compositor/compositor.spec.ts' --include='src/app/admin/admin-combinations.spec.ts' --include='src/app/core/combination*.spec.ts'
npm run build
```

Para la revisión de esta entrega se levantaron servicios aislados en localhost: front 8080 con proxy temporal, API 8091, PostgreSQL 55439 y Redis 56389; medios bajo `/tmp/amas-combinations-review-media`. Las fotos y registros visibles allí son de prueba. No constituyen una importación de catálogo real.

Resultados: 20 pruebas del front y 20 del backend aprobadas. Chrome verificó publicación de foto individual y empaques con foto/icono, scroll de 12 a 14 productos, conservación de selección, ausencia de solicitudes a producción y resumen móvil sin desbordamiento horizontal. La API publicó la foto de prueba como WebP de aproximadamente 30 KB.

El módulo administrativo se descarga al abrir su pestaña; el configurador público mantiene su ruta diferida. No se elevaron los presupuestos del build.

Despliegue y limitaciones: `../../api-amas/ApiAmas/deploy/combinations.md`.
