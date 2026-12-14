#!/usr/bin/env python3
# Prints one Kitty, one sixel and one iTerm image in solid red, green and blue, and saves the
# terminal's answer to a Kitty graphics query. Driven by e2e/web-term-images.ts.
import base64, os, select, struct, sys, termios, tty, zlib

E = "\x1b"
out = sys.argv[1]


def png(w, h, rgb):
    rows = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


fd = sys.stdin.fileno()
saved = termios.tcgetattr(fd)
tty.setraw(fd)
try:
    os.write(1, f"{E}_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA{E}\\".encode())
    reply = b""
    while not reply.endswith(b"\x1b\\") and select.select([fd], [], [], 3)[0]:
        reply += os.read(fd, 64)
finally:
    termios.tcsetattr(fd, termios.TCSADRAIN, saved)
open(os.path.join(out, "kitty-reply.txt"), "wb").write(reply)

red = base64.b64encode(bytes([255, 0, 0]) * (40 * 20)).decode()
sixel = f'{E}Pq"1;1;40;24#1;2;0;100;0' + ("#1!40~-" * 4) + f"{E}\\"
blue = base64.b64encode(png(8, 8, (0, 0, 255))).decode()
sys.stdout.write(f"kitty {E}_Ga=T,f=24,s=40,v=20,c=6,r=2;{red}{E}\\\r\n\r\n")
sys.stdout.write(f"sixel {sixel}\r\n")
sys.stdout.write(f"iterm {E}]1337;File=inline=1;width=6;height=2;preserveAspectRatio=0:{blue}\a\r\n\r\n")
sys.stdout.flush()
