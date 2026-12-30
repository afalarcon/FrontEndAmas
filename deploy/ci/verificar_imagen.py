#!/usr/bin/env python3
"""Verifica un paquete de imagen de CI; no se conecta a servidores ni despliega."""
import argparse
import hashlib
import re
import subprocess
from pathlib import Path


class InvalidPackage(ValueError):
    pass


def regular(directory, name):
    path = directory / name
    if path.is_symlink() or not path.is_file():
        raise InvalidPackage(f'Falta un archivo regular: {name}')
    return path


def text_file(path, limit=256):
    if path.stat().st_size > limit:
        raise InvalidPackage('Metadato demasiado grande')
    try:
        return path.read_text(encoding='ascii').strip()
    except (UnicodeError, OSError) as exc:
        raise InvalidPackage('Metadato ilegible') from exc


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def verify_bundle(directory, source_sha):
    """Comprueba metadatos y archivo; la procedencia de source_sha es externa."""
    if not re.fullmatch(r'[a-f0-9]{40}', source_sha):
        raise InvalidPackage('SHA de origen inválido')
    directory = Path(directory)
    if directory.is_symlink() or not directory.is_dir():
        raise InvalidPackage('Directorio de paquete inválido')
    required = {'image.tar.gz', 'image.tar.gz.sha256', 'image-id.txt', 'source-sha.txt'}
    if {p.name for p in directory.iterdir()} != required:
        raise InvalidPackage('El paquete contiene archivos faltantes o adicionales')
    files = {name: regular(directory, name) for name in required}
    if text_file(files['source-sha.txt']) != source_sha:
        raise InvalidPackage('SHA de origen distinto al autorizado')
    checksum = text_file(files['image.tar.gz.sha256'])
    match = re.fullmatch(r'([a-f0-9]{64})  image\.tar\.gz', checksum)
    if not match or digest(files['image.tar.gz']) != match.group(1):
        raise InvalidPackage('Huella del archivo incorrecta')
    image_id = text_file(files['image-id.txt'])
    if not re.fullmatch(r'sha256:[a-f0-9]{64}', image_id):
        raise InvalidPackage('ID de imagen inválido')
    return files['image.tar.gz'], image_id


def verify_loaded_image(image_id, expected_architecture='amd64'):
    result = subprocess.run(
        ['docker', 'image', 'inspect', '--format', '{{.Id}} {{.Os}} {{.Architecture}}', image_id],
        text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
    )
    if result.returncode or result.stdout.strip() != f'{image_id} linux {expected_architecture}':
        raise InvalidPackage('Imagen cargada ausente o de arquitectura incorrecta')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('source_sha', help='SHA de origen ya verificado independientemente')
    parser.add_argument('--check-loaded', action='store_true', help='Comprueba una imagen ya cargada por ID; no carga archivos')
    args = parser.parse_args()
    try:
        _, image_id = verify_bundle(args.directory, args.source_sha)
        if args.check_loaded:
            verify_loaded_image(image_id)
    except (InvalidPackage, OSError) as exc:
        parser.exit(1, f'Paquete rechazado: {exc}\n')
    print(f'Paquete válido; ID {image_id}. No se desplegó ni aplicó SQL.')


if __name__ == '__main__':
    main()
