"""Copy the factory Anyka fonts and build PC glyph previews from the same files.

Run with Python 3 and the system liblzo2 available. No Python packages are needed.
"""
import argparse
import base64
import ctypes
import ctypes.util
import json
from pathlib import Path
import shutil

DIGITS = "0123456789"
WEEKDAYS = "SUNMOTEWDHRFIA"


def decompress_lzo(data, expected):
    lib = ctypes.CDLL(ctypes.util.find_library("lzo2") or "liblzo2.so.2")
    fn = lib.lzo1x_decompress_safe
    fn.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p,
                   ctypes.POINTER(ctypes.c_size_t), ctypes.c_void_p]
    size = ctypes.c_size_t(expected)
    out = ctypes.create_string_buffer(expected)
    if fn(data, len(data), out, ctypes.byref(size), None) != 0 or size.value != expected:
        raise ValueError("Invalid LZO font frame")
    return out.raw


def tiled_rgb(data, size):
    tiles = size // 16
    return b"".join(
        data[at:at + 48]
        for y in range(size)
        for x in range(tiles)
        for at in [(y // 16 * tiles + x) * 768 + y % 16 * 48]
    )


def frames(data):
    kind, count = data[:2]
    if kind == 9:
        return 16, [data[4 + i * 768:4 + (i + 1) * 768] for i in range(count)]
    if kind not in (18, 26):
        raise ValueError("Unknown font container")
    size = data[4] * 16
    offset = 6
    pictures = []
    for _ in range(count):
        length = int.from_bytes(data[offset:offset + 4], "big")
        frame = data[offset + 4:offset + 4 + length]
        if not length or len(frame) != length:
            raise ValueError("Truncated font frame")
        if kind == 18:
            rgb = tiled_rgb(decompress_lzo(frame, size * size * 3), size)
        elif frame[5] == 12 and size == 64:
            colors = int.from_bytes(frame[6:8], "little")
            table = [frame[8 + 3*i:11 + 3*i] for i in range(colors)]
            bits = (colors - 1).bit_length()
            pixels = int.from_bytes(frame[8 + 3 * colors:], "little")
            mask = (1 << bits) - 1
            rgb = b"".join(table[(pixels >> (i * bits)) & mask] for i in range(size * size))
            rgb = tiled_rgb(rgb, size)
        else:
            raise ValueError("Mixed 128-pixel preview codec")
        pictures.append(rgb)
        offset += 4 + length
    return size, pictures


def matrix_glyphs(raw, width, height):
    result = {}
    for char in set(DIGITS + WEEKDAYS):
        start = 256 + ord(char) * 32
        glyph = raw[start:start + 32]
        if len(glyph) != 32:
            continue
        rows = [int.from_bytes(glyph[2*i:2*i + 2], "little") for i in range(16)]
        mask = bytes((rows[y] >> x) & 1 for y in range(height) for x in range(width))
        if any(mask):
            result[char] = base64.b64encode(mask).decode("ascii")
    return result


def image_glyphs(font, raw):
    size, pictures = frames(raw)
    width, height = font["w"], font["h"]
    if size < max(width, height):
        raise ValueError("Font exceeds frame dimensions")
    result = {}
    for char, rgb in zip(font["table"], pictures):
        if char in result:
            continue
        output = bytearray()
        for y in range(height):
            for x in range(width):
                offset = 3 * (y * size + x)
                pixel = rgb[offset:offset + 3]
                if font["type"] == 3:
                    output.extend((*pixel, 255 if any(pixel) else 0))
                else:
                    output.append(1 if pixel == b"\xff\xff\xff" else 2 if pixel == b"\xff\x00\x00" else 0)
        if any(output):
            result[char] = base64.b64encode(output).decode("ascii")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("resource", type=Path, help="Anyka resource/read")
    parser.add_argument("out", type=Path, help="A new destination directory")
    args = parser.parse_args()
    args.out.mkdir()
    raw_out = args.out / "raw"
    raw_out.mkdir()
    source = json.loads((args.resource / "font_list.cfg").read_text(encoding="utf-8-sig"))
    catalog = []
    for font in source["fonts"]:
        font_id = font["id"]
        path = args.resource / "divoom" / "37" / f"{font_id}.bin"
        shutil.copyfile(path, raw_out / path.name)
        raw = path.read_bytes()
        meta = {key: font[key] for key in ("id", "type", "w", "h", "table")}
        glyphs = {}
        if font["type"] != 2:
            try:
                glyphs = matrix_glyphs(raw, font["w"], font["h"]) if font["type"] == 0 else image_glyphs(font, raw)
            except ValueError as error:
                print(f"{font_id}: {error}")
        if glyphs:
            preview = args.out / f"{font_id}.json"
            preview.write_text(json.dumps(glyphs, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        coverage = glyphs if font["type"] == 0 else font["table"]
        meta["digits"] = all(char in coverage for char in DIGITS)
        meta["weekdays"] = all(char in coverage for char in WEEKDAYS)
        meta["preview"] = bool(glyphs)
        catalog.append(meta)
    (args.out / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(catalog)} factory fonts; {sum(font['preview'] for font in catalog)} glyph previews")


if __name__ == "__main__":
    main()

