#pragma once
#include <stdlib.h>
// fake: a tone from a timer. No device is opened and no permission is asked.
void micList(int ask, int fake);
void micStart(int ask, const char* device, int fake);
void micStop(int id);
