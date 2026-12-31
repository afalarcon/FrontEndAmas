#!/usr/bin/env python3
"""Inspección previa de un docker save; nunca carga ni activa la imagen."""
import hashlib
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tarfile


class InvalidImageArchive(ValueError):
    pass


def fail(message):
    raise InvalidImageArchive(message)


def json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            fail('Metadato duplicado')
        result[key] = value
    return result


def verify(path, *, service, source_sha, expected_archive_sha, expected_image_id):
    """Verifica estructura y etiquetas según huellas obtenidas por un canal confiable.

    Esto no autentica por sí solo la procedencia y no elimina carreras si el
    archivo cambia antes de cargarse; el futuro adaptador debe custodiarlo.
    """
    repos = {'amas-api': 'amas-api', 'amas-front': 'amas-front'}
    if service not in repos or not re.fullmatch(r'[0-9a-f]{40}', source_sha):
        fail('Servicio o revisión inválidos')
    if not re.fullmatch(r'[0-9a-f]{64}', expected_archive_sha) or not re.fullmatch(r'sha256:[0-9a-f]{64}', expected_image_id):
        fail('Huella o ID inválido')
    repository = repos[service]
    tag = 'ci-' + source_sha
    full_tag = repository + ':' + tag
    flags = os.O_RDONLY | os.O_NOFOLLOW | getattr(os, 'O_CLOEXEC', 0)
    try:
        fd = os.open(str(Path(path)), flags)
        with os.fdopen(fd, 'rb') as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size > 512 * 1024 * 1024:
                fail('Archivo inválido o demasiado grande')
            digest = hashlib.sha256()
            for block in iter(lambda: source.read(1024 * 1024), b''):
                digest.update(block)
            if digest.hexdigest() != expected_archive_sha:
                fail('Huella del archivo incorrecta')
            source.seek(0)
            with tarfile.open(fileobj=source, mode='r:gz') as archive:
                entries = {}
                total = 0
                for member in archive:
                    normalized = PurePosixPath(member.name)
                    parts = normalized.parts
                    name = normalized.as_posix()
                    if (not parts or member.name.startswith('/') or '..' in parts or '.' in parts or
                            (member.name != name and not (member.isdir() and member.name == name + '/')) or name in entries or
                            not (member.isdir() or member.isfile())):
                        fail('Entrada de imagen insegura o duplicada')
                    entries[name] = member
                    total += member.size
                    if len(entries) > 10000 or total > 4 * 1024 * 1024 * 1024:
                        fail('Imagen descomprimida excede límites de inspección')

                def read_file(name, limit=8 * 1024 * 1024):
                    entry = entries.get(name)
                    if not entry or not entry.isfile() or entry.size > limit:
                        fail('Metadato ausente o demasiado grande')
                    file = archive.extractfile(entry)
                    if file is None:
                        fail('Metadato ilegible')
                    return file.read(limit + 1)

                def read_json(name):
                    return json.loads(read_file(name), object_pairs_hook=json_object)

                manifest = read_json('manifest.json')
                index = read_json('index.json')
                repositories = read_json('repositories') if 'repositories' in entries else None
                if not isinstance(manifest, list) or len(manifest) != 1 or manifest[0].get('RepoTags') != [full_tag]:
                    fail('La imagen contiene etiquetas no autorizadas')
                if repositories is not None and (set(repositories) != {repository} or set(repositories[repository]) != {tag}):
                    fail('El inventario de etiquetas no coincide')
                if index.get('schemaVersion') != 2:
                    fail('Versión de índice inválida')
                descriptors = index.get('manifests')
                if not isinstance(descriptors, list) or len(descriptors) != 1:
                    fail('Índice de imagen no permitido')
                desc = descriptors[0]
                annotations = desc.get('annotations', {})
                if (desc.get('mediaType') not in ('application/vnd.oci.image.manifest.v1+json', 'application/vnd.oci.image.index.v1+json') or
                        annotations.get('org.opencontainers.image.ref.name') != tag or
                        annotations.get('io.containerd.image.name') not in (full_tag, 'docker.io/library/' + full_tag)):
                    fail('Referencia OCI no autorizada')
                descriptor_digest = desc.get('digest', '')
                if not re.fullmatch(r'sha256:[0-9a-f]{64}', descriptor_digest):
                    fail('Descriptor OCI inválido')
                oci_bytes = read_file('blobs/sha256/' + descriptor_digest[7:])
                if hashlib.sha256(oci_bytes).hexdigest() != descriptor_digest[7:] or desc.get('size') != len(oci_bytes):
                    fail('Descriptor OCI alterado')
                oci = json.loads(oci_bytes, object_pairs_hook=json_object)
                if oci.get('schemaVersion') != 2:
                    fail('Manifiesto OCI inválido')
                if desc.get('mediaType') == 'application/vnd.oci.image.index.v1+json':
                    if descriptor_digest != expected_image_id:
                        fail('ID de índice de imagen incorrecto')
                    nested = oci.get('manifests')
                    if not isinstance(nested, list) or not 1 <= len(nested) <= 2:
                        fail('Plataformas OCI no permitidas')
                    images = [item for item in nested if item.get('platform') == {'architecture': 'amd64', 'os': 'linux'}]
                    if len(images) != 1:
                        fail('Plataforma de imagen incorrecta')
                    image_desc = images[0]
                    image_digest = image_desc.get('digest', '')
                    if not re.fullmatch(r'sha256:[0-9a-f]{64}', image_digest):
                        fail('Descriptor de plataforma inválido')
                    for item in nested:
                        if item.get('mediaType') != 'application/vnd.oci.image.manifest.v1+json':
                            fail('Tipo de manifiesto anidado inválido')
                        annotation = item.get('annotations', {})
                        if 'io.containerd.image.name' in annotation or 'org.opencontainers.image.ref.name' in annotation:
                            fail('Etiqueta anidada no permitida')
                        if item is not image_desc and (item.get('platform') != {'architecture': 'unknown', 'os': 'unknown'} or
                                annotation.get('vnd.docker.reference.type') != 'attestation-manifest' or
                                annotation.get('vnd.docker.reference.digest') != image_digest):
                            fail('Referencia de atestación inválida')
                        nested_digest = item.get('digest', '')
                        if not re.fullmatch(r'sha256:[0-9a-f]{64}', nested_digest):
                            fail('Descriptor anidado inválido')
                        nested_bytes = read_file('blobs/sha256/' + nested_digest[7:])
                        if hashlib.sha256(nested_bytes).hexdigest() != nested_digest[7:] or item.get('size') != len(nested_bytes):
                            fail('Manifiesto anidado alterado')
                        if item is image_desc:
                            oci = json.loads(nested_bytes, object_pairs_hook=json_object)
                    if oci.get('schemaVersion') != 2:
                        fail('Manifiesto de plataforma inválido')
                config_digest = oci.get('config', {}).get('digest', '')
                if not re.fullmatch(r'sha256:[0-9a-f]{64}', config_digest):
                    fail('ID de imagen OCI incorrecto')
                if desc.get('mediaType') == 'application/vnd.oci.image.manifest.v1+json' and config_digest != expected_image_id:
                    fail('ID de imagen OCI incorrecto')
                config_path = manifest[0].get('Config')
                if config_path != 'blobs/sha256/' + config_digest[7:]:
                    fail('Configuración de imagen no coincide')
                config_bytes = read_file(config_path)
                if (hashlib.sha256(config_bytes).hexdigest() != config_digest[7:] or
                        oci.get('config', {}).get('size') != len(config_bytes)):
                    fail('Configuración de imagen alterada')
                config = json.loads(config_bytes, object_pairs_hook=json_object)
                if config.get('os') != 'linux' or config.get('architecture') != 'amd64':
                    fail('Arquitectura de imagen incorrecta')
                layers = oci.get('layers')
                legacy_layers = manifest[0].get('Layers')
                if not isinstance(layers, list) or not isinstance(legacy_layers, list) or len(layers) != len(legacy_layers):
                    fail('Capas de imagen inválidas')
                for layer, name in zip(layers, legacy_layers):
                    layer_digest = layer.get('digest', '')
                    if (not re.fullmatch(r'sha256:[0-9a-f]{64}', layer_digest) or
                            name != 'blobs/sha256/' + layer_digest[7:] or name not in entries or
                            not entries[name].isfile() or entries[name].size != layer.get('size')):
                        fail('Capas de imagen no coinciden')
    except (OSError, tarfile.TarError, json.JSONDecodeError, UnicodeError, TypeError, KeyError, AttributeError):
        raise InvalidImageArchive('No se pudo inspeccionar la imagen') from None
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--service', choices=('amas-api', 'amas-front'), required=True)
    parser.add_argument('--source-sha', required=True)
    parser.add_argument('--archive-sha', required=True)
    parser.add_argument('--image-id', required=True)
    args = parser.parse_args()
    try:
        verify(args.archive, service=args.service, source_sha=args.source_sha,
               expected_archive_sha=args.archive_sha, expected_image_id=args.image_id)
    except InvalidImageArchive as error:
        parser.exit(1, f'Imagen rechazada: {error}\n')
    print('Formato e identidad inspeccionados; no se cargó ni desplegó la imagen.')


if __name__ == '__main__':
    main()
