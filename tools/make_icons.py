"""畫 Daybook 的圖示（一頁筆記本：紅色邊線、第一列打了勾）。只有要改圖示時才需要跑，要 Pillow：

    python tools/make_icons.py

產生 docs/icons/（手機主畫面、網頁）和 assets/（Windows 捷徑的 .ico、Yeep Hub 卡片的 .png）。
圖是這支程式自己畫的，沒有用別人的圖。平常執行 Daybook 不需要 Pillow。
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARMINE = (216, 69, 95, 255)
PAPER = (255, 255, 255, 255)
RULE = (197, 208, 213, 255)
GREEN = (18, 128, 92, 255)
S = 1024                    # 先畫大張再縮小，邊緣才平滑


def draw(full_bleed):
    from PIL import Image, ImageDraw
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if full_bleed:
        d.rectangle([0, 0, S, S], fill=CARMINE)
    else:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.225), fill=CARMINE)
    left, top, right, bottom = 236, 172, 788, 852                 # 紙（在 maskable 的安全範圍裡）
    d.rounded_rectangle([left, top, right, bottom], radius=46, fill=PAPER)
    mx = 392
    d.rectangle([mx - 8, top, mx + 8, bottom], fill=CARMINE)       # 邊線
    for i, y in enumerate((356, 512, 668)):
        d.rounded_rectangle([mx + 52, y - 13, right - 60 - (90 if i == 2 else 0), y + 13], radius=13, fill=RULE)
        if i:
            d.rounded_rectangle([left + 44, y - 34, left + 112, y + 34], radius=14, outline=RULE, width=12)
    d.line([(left + 36, 356), (left + 74, 396), (left + 132, 312)], fill=GREEN, width=30, joint="curve")   # 第一列的勾
    for x, y in ((left + 36, 356), (left + 132, 312)):
        d.ellipse([x - 15, y - 15, x + 15, y + 15], fill=GREEN)
    return img


def main():
    try:
        from PIL import Image
    except ImportError:
        print("要先安裝 Pillow：python -m pip install pillow")
        return 1
    icons = os.path.join(ROOT, "docs", "icons")
    assets = os.path.join(ROOT, "assets")
    os.makedirs(icons, exist_ok=True)
    os.makedirs(assets, exist_ok=True)
    rounded, bleed = draw(False), draw(True)

    def save(img, size, path, opaque=False):
        out = img.resize((size, size), Image.LANCZOS)
        if opaque:
            out = out.convert("RGB")
        out.save(path, optimize=False)

    save(rounded, 64, os.path.join(icons, "favicon.png"))
    save(rounded, 192, os.path.join(icons, "icon-192.png"))
    save(rounded, 512, os.path.join(icons, "icon-512.png"))
    save(bleed, 512, os.path.join(icons, "icon-maskable-512.png"), opaque=True)
    save(bleed, 180, os.path.join(icons, "apple-touch-icon.png"), opaque=True)
    save(rounded, 256, os.path.join(assets, "daybook.png"))
    rounded.resize((256, 256), Image.LANCZOS).save(os.path.join(assets, "daybook.ico"),
                                                    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("圖示已產生：docs/icons、assets")
    return 0


if __name__ == "__main__":
    sys.exit(main())
