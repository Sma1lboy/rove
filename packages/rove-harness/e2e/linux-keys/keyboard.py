import sys
import time

from evdev import UInput, ecodes

keyboard = UInput({ecodes.EV_KEY: list(range(1, 120))}, name="walk keyboard")
time.sleep(1.5)
print("ok", flush=True)
for line in sys.stdin:
    for step in line.split():
        what, value = step[0], step[1:]
        if what == "s":
            time.sleep(float(value))
        else:
            keyboard.write(ecodes.EV_KEY, int(value), 1 if what == "d" else 0)
            keyboard.syn()
    print("ok", flush=True)
