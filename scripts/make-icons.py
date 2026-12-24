"""Eklenti ikonlarını 4x çözünürlükte çizip küçülterek public/icons/ altına üretir.

Tasarım: koyu yuvarlatılmış kare zemin, soldan sağa yükselen üç kehribar basamak
ve en üstte parlak kıvılcım.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / 'public' / 'icons'
SIZES = (16, 32, 48, 128)
SCALE = 4

TILE_BG = (17, 24, 39, 255)  # Koyu arduvaz zemin
TILE_BORDER = (45, 58, 79, 255)  # Açık ve koyu araç çubuklarında sınırın seçilmesi için
STEP_COLORS = (
    (217, 119, 6, 255),  # 1. basamak: koyu kehribar
    (245, 158, 11, 255),  # 2. basamak: kehribar
    (251, 191, 36, 255),  # 3. basamak: parlak altın
)
SPARK_FILL = (254, 243, 199, 255)
SPARK_GLOW = (251, 191, 36, 130)


def spark_polygon(cx: float, cy: float, outer_r: float, inner_r: float) -> list[tuple[float, float]]:
    """Dört köşeli kıvılcım çokgeni döndürür."""
    diag = inner_r * 0.7071
    return [
        (cx, cy - outer_r),
        (cx + diag, cy - diag),
        (cx + outer_r, cy),
        (cx + diag, cy + diag),
        (cx, cy + outer_r),
        (cx - diag, cy + diag),
        (cx - outer_r, cy),
        (cx - diag, cy - diag),
    ]


def draw_icon(size: int) -> Image.Image:
    """Hedef boyut için 4x süperörneklemeli ikon çizer ve küçültür."""
    w = size * SCALE
    small = size <= 16
    medium = size <= 32

    img = Image.new('RGBA', (w, w), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Küçük boyutta piksel kaybetmemek için dış boşluk ve ince çerçeve atlanır.
    pad = 0 if small else round(w * (0.02 if medium else 0.03))
    tile_r = round(w * 0.22)
    border_w = 0 if small else max(SCALE, round(w * 0.02))
    draw.rounded_rectangle(
        [pad, pad, w - 1 - pad, w - 1 - pad],
        radius=tile_r,
        fill=TILE_BG,
        outline=TILE_BORDER if border_w else None,
        width=border_w,
    )

    # 16px'te basamakların birbirine karışmaması için daha kalın oranlar kullanılır.
    if small:
        margin_x = 0.125
        bar_w = 0.20
        gap_x = 0.075
        y_bottom = 0.85
        tops = (0.66, 0.52, 0.39)
        bar_r = round(w * 0.03)
    else:
        margin_x = 0.15
        bar_w = 0.18
        gap_x = 0.08
        y_bottom = 0.83
        tops = (0.64, 0.50, 0.36)
        bar_r = round(w * 0.04)

    step3_cx = 0.0
    for i, (top, color) in enumerate(zip(tops, STEP_COLORS, strict=True)):
        x0 = (margin_x + i * (bar_w + gap_x)) * w
        x1 = x0 + bar_w * w
        y0 = top * w
        y1 = y_bottom * w
        draw.rounded_rectangle([round(x0), round(y0), round(x1), round(y1)], radius=bar_r, fill=color)
        if i == 2:
            step3_cx = (x0 + x1) / 2

    # Kıvılcım en yüksek basamağın hemen üstünde yer alır.
    spark_cx = step3_cx - (w * 0.015 if small else 0.0)
    spark_cy = w * (0.205 if small else 0.195)
    outer_r = w * (0.115 if small else 0.105)

    if not medium:
        # Büyük boyutlarda kıvılcımı arka plandan ayırmak için hafif hale eklenir.
        glow = Image.new('RGBA', (w, w), (0, 0, 0, 0))
        glow_draw = ImageDraw.Draw(glow)
        gr = outer_r * 1.45
        glow_draw.ellipse(
            [round(spark_cx - gr), round(spark_cy - gr), round(spark_cx + gr), round(spark_cy + gr)],
            fill=SPARK_GLOW,
        )
        glow = glow.filter(ImageFilter.GaussianBlur(radius=w * 0.045))
        img = Image.alpha_composite(img, glow)
        draw = ImageDraw.Draw(img)

    if small:
        # 16px'te ince uçlar silikleşeceği için sade eşkenar dörtgen çizilir.
        diamond = [
            (spark_cx, spark_cy - outer_r),
            (spark_cx + outer_r, spark_cy),
            (spark_cx, spark_cy + outer_r),
            (spark_cx - outer_r, spark_cy),
        ]
        draw.polygon(diamond, fill=SPARK_FILL)
    else:
        inner_r = outer_r * (0.42 if medium else 0.36)
        draw.polygon(spark_polygon(spark_cx, spark_cy, outer_r, inner_r), fill=SPARK_FILL)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        icon = draw_icon(size)
        out_path = OUT_DIR / f'icon{size}.png'
        icon.save(out_path, format='PNG')
        print(f'Generated → {out_path.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
