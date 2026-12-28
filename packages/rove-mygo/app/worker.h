#pragma once
#include <stdlib.h>
void wkStart(int id, const char* dir, const char* name);
void wkPost(int id, const char* json);
void wkStop(int id);
