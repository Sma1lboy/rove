#pragma once
#include <stdlib.h>
int thumbnail(const char* path, const void* bytes, long n, int shortest, int* w, int* h, void** png, long* size);
