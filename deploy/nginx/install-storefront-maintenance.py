#!/usr/bin/env python3
import argparse
import fcntl
import hashlib
import os
from pathlib import Path
import tempfile


PAGE_NAME = "storefront-maintenance.html"
ASSET_DIRECTORY = "__maintenance_assets"
ASSET_NAMES = (
    "Peyda-Bold.ttf",
    "Peyda-Regular.ttf",
    "bale.svg",
    "hamidian-signature.png",
    "maintenance.css",
)


def atomic_write(path, contents):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stage:
        staged_path = Path(stage.name)
        try:
            stage.write(contents)
            stage.flush()
            os.fchmod(stage.fileno(), 0o644)
            os.fsync(stage.fileno())
            os.replace(staged_path, path)
        finally:
            staged_path.unlink(missing_ok=True)


def install(bundle, webroot):
    html = (bundle / PAGE_NAME).read_bytes()
    (source,) = (bundle / ASSET_DIRECTORY).iterdir()
    assets = {name: (source / name).read_bytes() for name in ASSET_NAMES}
    digest = hashlib.sha256()
    for name, contents in assets.items():
        digest.update(name.encode() + b"\0" + hashlib.sha256(contents).digest())
    version = digest.hexdigest()[:16]
    css_url = f"/{ASSET_DIRECTORY}/{version}/maintenance.css"
    if source.name != version or css_url.encode() not in html:
        raise ValueError("Bundle page and asset checksums do not match")

    webroot.mkdir(mode=0o755, parents=True, exist_ok=True)
    with (webroot / ".storefront-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        asset_root = webroot / ASSET_DIRECTORY
        asset_root.mkdir(mode=0o755, exist_ok=True)
        target = asset_root / version
        if not target.exists():
            with tempfile.TemporaryDirectory(dir=asset_root) as stage:
                staging = Path(stage) / version
                staging.mkdir(mode=0o755)
                staging.chmod(0o755)
                for name, contents in assets.items():
                    (staging / name).write_bytes(contents)
                    (staging / name).chmod(0o644)
                staging.rename(target)
        elif any((target / name).read_bytes() != contents for name, contents in assets.items()):
            raise ValueError("Installed asset version does not match the bundle")

        page = webroot / PAGE_NAME
        if page.exists():
            previous = page.read_bytes()
            if previous == html:
                return
            atomic_write(webroot / f"{PAGE_NAME}.previous", previous)
        atomic_write(page, html)


def main():
    parser = argparse.ArgumentParser(description="Install a built storefront maintenance bundle")
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--webroot", type=Path, default=Path("/var/www/hamidian-silver"))
    args = parser.parse_args()
    os.umask(0o022)
    install(args.bundle, args.webroot)


if __name__ == "__main__":
    main()
