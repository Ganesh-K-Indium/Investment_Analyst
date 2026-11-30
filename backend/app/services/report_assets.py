"""
Images analysts paste or upload into a report.

Hosted on Cloudinary when it is configured (like research charts); otherwise stored under <data_dir>/report_images and served
by GET /reports/images/{name}. Names are random 128-bit tokens, so the serving route needs no login — an <img> tag, a PDF
renderer and an email reader can't send a bearer token anyway.
"""
import asyncio
import ipaddress
import os
import re
import secrets
import socket
import tempfile
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

from app.core.config import get_settings
from app.core.paths import DATA_DIR

MAX_IMAGE_BYTES = 8 * 1024 * 1024
_EXT_BY_TYPE = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}
_MAGIC = {  # sniffed from the bytes; the client's Content-Type is not trusted
    b"\x89PNG\r\n\x1a\n": "png",
    b"\xff\xd8\xff": "jpg",
    b"GIF87a": "gif",
    b"GIF89a": "gif",
}
_NAME_RE = re.compile(r"^[a-f0-9]{32}\.(png|jpg|gif|webp)$")
LOCAL_ROUTE = "/reports/images/"


def images_dir() -> Path:
    d = DATA_DIR / "report_images"
    d.mkdir(parents=True, exist_ok=True)
    return d


def sniff_ext(data: bytes) -> Optional[str]:
    for magic, ext in _MAGIC.items():
        if data.startswith(magic):
            return ext
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def local_path_for(name: str) -> Optional[Path]:
    """The file behind a served name, or None for anything that isn't one of ours (blocks path tricks)."""
    if not _NAME_RE.match(name):
        return None
    p = images_dir() / name
    return p if p.is_file() else None


def local_name_from_url(url: str) -> Optional[str]:
    """If `url` points at our own image route, the stored file name."""
    path = urlparse(url).path
    if LOCAL_ROUTE in path:
        return path.rsplit("/", 1)[-1]
    return None


async def save_image(data: bytes) -> str:
    """Store an uploaded image and return the URL to put in the report."""
    ext = sniff_ext(data)
    if not ext:
        raise ValueError("Only PNG, JPEG, GIF or WebP images can be added")
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError("Image is larger than 8 MB")

    from app import cloudinary as cloud
    if cloud.configured():
        with tempfile.NamedTemporaryFile(delete=False, suffix=f".{ext}") as tmp:
            tmp.write(data)
            tmp_path = tmp.name
        try:
            result = await asyncio.to_thread(cloud.upload_to_cloudinary, tmp_path)
        finally:
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        if result.get("success") and result.get("url"):
            return result["url"]
        # fall through to local storage when hosting fails

    name = f"{secrets.token_hex(16)}.{ext}"
    (images_dir() / name).write_bytes(data)
    return f"{get_settings().public_api_url.rstrip('/')}{LOCAL_ROUTE}{name}"


def is_public_http_url(url: str) -> bool:
    """True for http(s) URLs whose host resolves only to public addresses — what the PDF renderer may fetch."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False
    try:
        infos = socket.getaddrinfo(parsed.hostname, None)
    except OSError:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            return False
    return True
