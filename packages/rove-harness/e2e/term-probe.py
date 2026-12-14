#!/usr/bin/env python3
"""Runs inside the terminal under test and writes what it answered to a JSON file.

  term-probe.py caps <out.json>   query replies and character widths
  term-probe.py bench <out.json>  write -> DSR -> reply time for three payloads, and DSR round trips
  term-probe.py card              one line of ligatures and graphemes to screenshot, then waits
"""
import json, os, random, select, sys, termios, time, tty

mode = sys.argv[1]
if mode == "card":
    sys.stdout.write("\x1b[2J\x1b[H")
    sys.stdout.write("4 glyphs    ├─┼─┤ ╭─╮ ▁▂▃▄▅▆▇█ ⣿⡇   => != -> <= === ligature-test\r\n")
    sys.stdout.write("5 unicode   中文|👍|☺️|👨‍👩‍👧|🇺🇸|é|👋🏽|\r\n")
    sys.stdout.flush()
    time.sleep(3600)
    sys.exit(0)

out_path = sys.argv[2]
fd = os.open("/dev/tty", os.O_RDWR)
old = termios.tcgetattr(fd)
tty.setraw(fd)


def w(s):
    os.write(fd, s.encode() if isinstance(s, str) else s)


def read_until(pred, timeout):
    buf, end = b"", time.time() + timeout
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], max(0, end - time.time()))
        if not r:
            break
        buf += os.read(fd, 65536)
        if pred(buf):
            break
    return buf


def query(seq):
    read_until(lambda b: False, 0.2)
    w(seq + "\x1b[6n")
    raw = read_until(lambda b: b.rstrip().endswith(b"R"), 3)
    return raw[: raw.rfind(b"\x1b[")].decode("latin1") if raw.rstrip().endswith(b"R") else raw.decode("latin1")


def column():
    read_until(lambda b: False, 0.05)
    w("\x1b[6n")
    raw = read_until(lambda b: b"R" in b, 3).decode("latin1")
    try:
        return int(raw.split("[")[-1].rstrip("R").split(";")[1])
    except Exception:
        return None


out = {}
try:
    # The terminal answers DSR only once a client has attached.
    while column() is None:
        pass
    if mode == "caps":
        q = {"DA1": query("\x1b[c"), "cellPx_16t": query("\x1b[16t"), "winPx_14t": query("\x1b[14t")}
        for m in (2026, 2004, 1004, 1006, 2027, 2031, 1049, 2048):
            q[f"DECRQM_{m}"] = query(f"\x1b[?{m}$p")
        out["queries"] = q
        out["size"] = list(os.get_terminal_size(fd))
        widths = {}
        w("\x1b[2J\x1b[H")
        for label, s in [("ascii", "abc"), ("cjk", "中文"), ("emoji", "👍"), ("vs16", "☺️"), ("zwj_family", "👨‍👩‍👧"),
                         ("flag", "🇺🇸"), ("combining", "é"), ("skin_tone", "👋🏽")]:
            w("\r\x1b[2K" + s)
            c = column()
            widths[label] = c - 1 if c else None
        out["widths"] = widths
    else:
        lat = []
        for _ in range(100):
            t = time.perf_counter()
            w("\x1b[6n")
            read_until(lambda b: b"R" in b, 2)
            lat.append((time.perf_counter() - t) * 1000)
        lat.sort()
        out["dsr_roundtrip_ms"] = {"p50": round(lat[50], 2), "p90": round(lat[90], 2), "p99": round(lat[98], 2)}

        def e2e(payload, reps=3):
            times = []
            for _ in range(reps):
                w("\x1b[2J\x1b[H")
                read_until(lambda b: False, 0.3)
                t0 = time.perf_counter()
                for i in range(0, len(payload), 65536):
                    w(payload[i:i + 65536])
                t_write = time.perf_counter()
                w("\x1b[6n")
                read_until(lambda b: b"R" in b, 120)
                times.append((round((t_write - t0) * 1000), round((time.perf_counter() - t0) * 1000)))
            times.sort(key=lambda x: x[1])
            return {"write_ms": times[len(times) // 2][0], "e2e_ms": times[len(times) // 2][1], "bytes": len(payload)}

        random.seed(1)
        lines = [("".join(random.choice("abcdefghijklmnopqrstuvwxyz0123456789 ") for _ in range(100)) + "\r\n") for _ in range(2000)]
        plain = ("".join(lines) * 25).encode()
        color = "".join(f"\x1b[38;2;{i*7%256};{i*13%256};{i*29%256}m{l[:-2]}\x1b[0m\r\n" for i, l in enumerate(lines)).encode() * 10
        cjk = ("".join(("中文终端测试汉字渲染性能👍🏽" * 4 + "\r\n") for _ in range(2000))).encode() * 5
        code = ("".join(f"if (a => b != c -> d) {{ x === y <= z }} // {l[:40]}\r\n" for l in lines)).encode() * 10
        out["throughput"] = {"plain_ascii": e2e(plain), "truecolor_sgr": e2e(color), "cjk_emoji": e2e(cjk), "ligature_code": e2e(code)}
finally:
    termios.tcsetattr(fd, termios.TCSADRAIN, old)

with open(out_path + ".tmp", "w") as f:
    json.dump(out, f, indent=1, ensure_ascii=False)
os.replace(out_path + ".tmp", out_path)
time.sleep(3600)
