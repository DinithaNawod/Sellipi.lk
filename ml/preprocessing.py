"""Preprocessing and epigraphy-specific augmentation for Brahmi glyph images.

IMPORTANT: `preprocess_glyph` is shared identically between training, evaluation,
and ONNX inference so train/serving preprocessing stays 100% consistent.
"""

from __future__ import annotations

import random
from pathlib import Path
from typing import Union

import numpy as np
from PIL import Image, ImageFilter


def composite_on_white(img: Image.Image) -> Image.Image:
    """Flatten RGBA / palette transparency onto a clean white background."""
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        return Image.alpha_composite(bg, rgba).convert("L")
    return img.convert("L")


def trim_and_pad_square(gray: Image.Image, img_size: int = 64, margin_ratio: float = 0.15) -> Image.Image:
    """Trim excess white margin, preserve aspect ratio, center on white square, and resize."""
    arr = np.asarray(gray, dtype=np.uint8)
    ink_mask = arr < 235
    if ink_mask.any():
        ys, xs = np.where(ink_mask)
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        cropped = gray.crop((x0, y0, x1, y1))
    else:
        cropped = gray

    w, h = cropped.size
    side = max(w, h)
    pad = max(2, int(round(side * margin_ratio)))
    canvas_size = side + 2 * pad

    square = Image.new("L", (canvas_size, canvas_size), 255)
    offset_x = (canvas_size - w) // 2
    offset_y = (canvas_size - h) // 2
    square.paste(cropped, (offset_x, offset_y))

    return square.resize((img_size, img_size), Image.Resampling.LANCZOS)


def preprocess_glyph(source: Union[str, Path, Image.Image], img_size: int = 64, margin_ratio: float = 0.15) -> Image.Image:
    """Load (if path), flatten alpha, aspect-ratio-preserving square pad, and resize."""
    if isinstance(source, Image.Image):
        img = source
    else:
        with Image.open(source) as opened:
            opened.load()
            img = opened.copy()
    gray = composite_on_white(img)
    return trim_and_pad_square(gray, img_size=img_size, margin_ratio=margin_ratio)


def pil_to_tensor_array(gray: Image.Image) -> np.ndarray:
    """Convert a (H, W) L-mode PIL image to float32 CHW array in [0, 1] where ink = 1, bg = 0."""
    arr = np.asarray(gray, dtype=np.float32) / 255.0
    # Invert so ink strokes have high activation (1.0) and background is 0.0
    inverted = 1.0 - arr
    return inverted[np.newaxis, :, :]


class EpigraphyAugment:
    """Realistic stone-inscription augmentations (applied ONLY to the training split).

    Never performs horizontal or vertical flips, because flipping changes Brahmi
    character identity.
    """

    def __init__(self, img_size: int = 64):
        self.img_size = img_size

    def __call__(self, gray: Image.Image) -> Image.Image:
        img = gray

        # 1. Small rotation (+/- 12 deg)
        if random.random() < 0.85:
            angle = random.uniform(-12.0, 12.0)
            img = img.rotate(angle, resample=Image.Resampling.BILINEAR, fillcolor=255)

        # 2. Slight scale / shift / shear affine transform
        if random.random() < 0.85:
            scale_x = random.uniform(0.88, 1.12)
            scale_y = random.uniform(0.88, 1.12)
            shear_x = random.uniform(-0.10, 0.10)
            tx = random.uniform(-0.08, 0.08) * self.img_size
            ty = random.uniform(-0.08, 0.08) * self.img_size
            cx, cy = self.img_size / 2.0, self.img_size / 2.0
            a = 1.0 / scale_x
            b = shear_x
            d = 0.0
            e = 1.0 / scale_y
            c = cx - a * cx - b * cy - tx
            f = cy - d * cx - e * cy - ty
            img = img.transform(
                (self.img_size, self.img_size),
                Image.Transform.AFFINE,
                (a, b, c, d, e, f),
                resample=Image.Resampling.BILINEAR,
                fillcolor=255,
            )

        # 3. Stroke thickness variation (simulates weathered vs deeply carved glyphs)
        r = random.random()
        if r < 0.25:
            img = img.filter(ImageFilter.MinFilter(3))  # thicker ink
        elif r < 0.50:
            img = img.filter(ImageFilter.MaxFilter(3))  # thinner ink

        # 4. Slight blur simulating stone photo focus softness
        if random.random() < 0.25:
            img = img.filter(ImageFilter.GaussianBlur(radius=random.uniform(0.3, 0.8)))

        # 5. Light stone speckle noise & tiny erosion cutouts
        arr = np.asarray(img, dtype=np.float32)
        if random.random() < 0.45:
            noise = np.random.normal(0.0, random.uniform(3.0, 10.0), arr.shape)
            arr = np.clip(arr + noise, 0, 255)
        if random.random() < 0.30:
            # Tiny salt-and-pepper speckles
            prob = random.uniform(0.004, 0.015)
            rnd = np.random.rand(*arr.shape)
            arr[rnd < prob / 2] = 0.0
            arr[rnd > 1.0 - prob / 2] = 255.0
        if random.random() < 0.25:
            # Small rock-crack cutout patch
            ph = random.randint(3, max(4, self.img_size // 9))
            pw = random.randint(3, max(4, self.img_size // 9))
            y0 = random.randint(0, self.img_size - ph)
            x0 = random.randint(0, self.img_size - pw)
            arr[y0 : y0 + ph, x0 : x0 + pw] = 255.0

        return Image.fromarray(arr.astype(np.uint8), mode="L")
