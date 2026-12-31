#!/usr/bin/env python3
"""Add the flat segment aliases that Next's client router requests."""

import shutil
import sys
from pathlib import Path


def normalize(root: Path) -> int:
    aliases = 0
    for route in {page.parent for page in root.rglob('index.html')}:
        for directory in route.glob('__next.*'):
            if not directory.is_dir():
                continue
            for source in directory.rglob('*.txt'):
                relative = source.relative_to(route)
                target = route / '.'.join(relative.parts)
                if target.exists():
                    if target.read_bytes() != source.read_bytes():
                        raise ValueError(f'Conflicting Next segment: {target}')
                else:
                    shutil.copyfile(source, target)
                    aliases += 1
    return aliases


if __name__ == '__main__':
    print(f'Added {normalize(Path(sys.argv[1]))} Next segment aliases')
