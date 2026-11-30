"""Genera el ícono y la pantalla de carga de la APK.

    python scripts/make-icons.py

Dibuja un calendario blanco con un ✓ sobre el verde azulado de la app, en todos los tamaños
que usa Android (íconos adaptativos, íconos clásicos cuadrado y redondo, y splash.png).
"""
from pathlib import Path
from PIL import Image, ImageDraw

RES = Path(__file__).resolve().parent.parent / "android" / "app" / "src" / "main" / "res"
TEAL = (15, 118, 110, 255)
TEAL_SOFT = (214, 236, 232, 255)
WHITE = (255, 255, 255, 255)
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def foreground(size):
    """Dibujo en el espacio de 108×108 de los íconos adaptativos (zona segura: 18–90)."""
    ss = 4                                    # se dibuja grande y se reduce: bordes suaves
    big = size * ss
    s = big / 108
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    def box(x0, y0, x1, y1):
        return [round(x0 * s), round(y0 * s), round(x1 * s), round(y1 * s)]
    d.rounded_rectangle(box(31, 35, 77, 79), radius=7 * s, fill=WHITE)              # hoja del calendario
    d.rounded_rectangle(box(31, 35, 77, 47), radius=7 * s, fill=TEAL_SOFT)          # franja de arriba
    d.rectangle(box(31, 42, 77, 47), fill=TEAL_SOFT)
    for x in (41, 64):                                                              # argollas
        d.rounded_rectangle(box(x, 29, x + 4, 40), radius=2 * s, fill=WHITE)
    pts = [(41, 62), (50.5, 71), (67, 53.5)]                                       # ✓
    w = round(6.2 * s)
    d.line([(round(x * s), round(y * s)) for x, y in pts], fill=TEAL, width=w, joint="curve")
    for x, y in (pts[0], pts[-1]):
        r = w / 2
        d.ellipse([x * s - r, y * s - r, x * s + r, y * s + r], fill=TEAL)
    return im.resize((size, size), Image.LANCZOS)


def legacy(size, round_shape):
    """Ícono clásico (Android 7 y anteriores): fondo + dibujo, recortado en cuadrado redondeado o círculo."""
    canvas = Image.new("RGBA", (size * 4, size * 4), TEAL)
    fg = foreground(round(size * 4 * 108 / 72))                     # la parte visible de un ícono adaptativo es 72/108
    off = (canvas.width - fg.width) // 2
    canvas.alpha_composite(fg, (off, off))
    mask = Image.new("L", canvas.size, 0)
    md = ImageDraw.Draw(mask)
    if round_shape:
        md.ellipse([0, 0, canvas.width - 1, canvas.height - 1], fill=255)
    else:
        md.rounded_rectangle([0, 0, canvas.width - 1, canvas.height - 1], radius=canvas.width * 0.18, fill=255)
    out = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    out.paste(canvas, (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)


for name, k in DENSITIES.items():
    folder = RES / f"mipmap-{name}"
    foreground(round(108 * k)).save(folder / "ic_launcher_foreground.png")
    legacy(round(48 * k), False).save(folder / "ic_launcher.png")
    legacy(round(48 * k), True).save(folder / "ic_launcher_round.png")

# Ícono pequeño de la notificación del aviso diario: silueta blanca (Android la pinta del color de la app).
def notification_icon(size):
    ss = 4
    big = size * ss
    s = big / 24
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([round(3 * s), round(5 * s), round(21 * s), round(21 * s)], radius=2.5 * s, fill=WHITE)
    for x in (7, 15.5):
        d.rounded_rectangle([round(x * s), round(2.5 * s), round((x + 1.6) * s), round(7 * s)], radius=0.8 * s, fill=WHITE)
    pts = [(7.5, 13.8), (10.8, 17), (16.8, 10.8)]                          # ✓ recortado (transparente)
    w = round(2.2 * s)
    d.line([(round(x * s), round(y * s)) for x, y in pts], fill=(0, 0, 0, 0), width=w, joint="curve")
    for x, y in (pts[0], pts[-1]):
        r = w / 2
        d.ellipse([x * s - r, y * s - r, x * s + r, y * s + r], fill=(0, 0, 0, 0))
    return im.resize((size, size), Image.LANCZOS)


for name, k in DENSITIES.items():
    folder = RES / f"drawable-{name}"
    folder.mkdir(exist_ok=True)
    notification_icon(round(24 * k)).save(folder / "ic_stat_recordatorio.png")

# Fondo del ícono adaptativo
(RES / "values" / "ic_launcher_background.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
    '    <color name="ic_launcher_background">#0F766E</color>\n</resources>\n', encoding="utf-8")

# Pantalla de carga: mismo tamaño que las de la plantilla, fondo verde azulado y el ícono al centro
n = 0
for splash in RES.glob("drawable*/splash.png"):
    w, h = Image.open(splash).size
    img = Image.new("RGBA", (w, h), TEAL)
    fg = foreground(round(min(w, h) * 0.55))
    img.alpha_composite(fg, ((w - fg.width) // 2, (h - fg.height) // 2))
    img.convert("RGB").save(splash)
    n += 1
print(f"Listo: íconos en {len(DENSITIES)} tamaños y {n} pantallas de carga")
