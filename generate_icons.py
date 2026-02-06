#!/usr/bin/env python3
"""Generate BigDownloads extension icons."""
from PIL import Image, ImageDraw
import math
import os

def create_icon(size):
    """Create a download icon at the given size."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Background circle
    padding = max(1, size // 16)
    cx, cy = size // 2, size // 2
    r = size // 2 - padding

    # Gradient-like circle (dark blue bg)
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(34, 35, 64, 255))

    # Inner glow
    inner_r = int(r * 0.92)
    draw.ellipse(
        [cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r],
        fill=(42, 43, 74, 255)
    )

    # Arrow (download symbol)
    primary = (79, 140, 255, 255)
    stroke = max(1, size // 10)

    # Vertical line of arrow
    arrow_top = int(cy - r * 0.42)
    arrow_bottom = int(cy + r * 0.18)
    half_stroke = stroke // 2

    draw.rectangle(
        [cx - half_stroke, arrow_top, cx + half_stroke, arrow_bottom],
        fill=primary
    )

    # Arrowhead (V shape)
    head_size = int(r * 0.32)
    head_y = arrow_bottom
    points_left = [
        (cx - head_size, head_y - head_size + half_stroke),
        (cx, head_y + half_stroke),
    ]
    points_right = [
        (cx, head_y + half_stroke),
        (cx + head_size, head_y - head_size + half_stroke),
    ]
    draw.line(points_left, fill=primary, width=stroke)
    draw.line(points_right, fill=primary, width=stroke)

    # Bottom tray line
    tray_y = int(cy + r * 0.52)
    tray_x1 = int(cx - r * 0.5)
    tray_x2 = int(cx + r * 0.5)
    draw.line([(tray_x1, tray_y), (tray_x2, tray_y)], fill=primary, width=stroke)

    # Small vertical tray edges
    tray_edge_h = max(2, int(r * 0.15))
    draw.line([(tray_x1, tray_y), (tray_x1, tray_y - tray_edge_h)], fill=primary, width=stroke)
    draw.line([(tray_x2, tray_y), (tray_x2, tray_y - tray_edge_h)], fill=primary, width=stroke)

    return img

if __name__ == '__main__':
    icons_dir = os.path.join(os.path.dirname(__file__), 'icons')
    os.makedirs(icons_dir, exist_ok=True)

    for size in [16, 48, 128]:
        icon = create_icon(size)
        path = os.path.join(icons_dir, f'icon{size}.png')
        icon.save(path)
        print(f'Created {path} ({size}x{size})')
