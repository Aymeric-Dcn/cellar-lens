"""Photo storage. Every upload is decoded and re-encoded, which drops EXIF (and GPS)."""

import io
import math
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 20 * 1024 * 1024
MAX_SIDE = 1600


def to_jpeg(upload: UploadFile) -> bytes:
    raw = upload.file.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, "Photo larger than 20 MB")
    try:
        with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
            image = ImageOps.exif_transpose(image).convert("RGB")
            image.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            image.save(out, "JPEG", quality=85)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as error:
        raise HTTPException(415, "Send a JPEG, PNG or WebP photo") from error
    return out.getvalue()


type Quad = list[list[float]]
MAX_LABEL = 900


def cut_out(jpeg: bytes, quad: Quad) -> bytes:
    """The label alone, straightened. The first corner becomes the top left."""
    with Image.open(io.BytesIO(jpeg)) as image:
        corners = [(x * image.width, y * image.height) for x, y in quad]
        a, b, c, d = corners
        width = (math.dist(a, b) + math.dist(d, c)) / 2
        height = (math.dist(a, d) + math.dist(b, c)) / 2
        scale = min(1, MAX_LABEL / max(width, height))
        size = (max(8, round(width * scale)), max(8, round(height * scale)))
        # Pillow wants top left, bottom left, bottom right, top right.
        flat = [v for corner in (a, d, c, b) for v in corner]
        label = image.transform(size, Image.Transform.QUAD, flat, Image.Resampling.BICUBIC)
        out = io.BytesIO()
        label.save(out, "JPEG", quality=88)
    return out.getvalue()


def usable(quad: Quad | None) -> bool:
    """Four corners in the photo, in clockwise order, around something big enough to read."""
    if not quad or len(quad) != 4 or any(len(p) != 2 for p in quad):
        return False
    if any(not -0.02 <= v <= 1.02 for p in quad for v in p):
        return False
    turns, area = [], 0.0
    for i in range(4):
        (ax, ay), (bx, by), (cx, cy) = quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]
        turns.append((bx - ax) * (cy - by) - (by - ay) * (cx - bx))
        area += (ax * by - bx * ay) / 2
    return all(turn > 0 for turn in turns) and area > 0.005


def store(folder: Path, jpeg: bytes) -> str:
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.jpg"
    (folder / filename).write_bytes(jpeg)
    return filename
