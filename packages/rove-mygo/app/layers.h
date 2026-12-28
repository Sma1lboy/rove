#pragma once
#include <stdlib.h>
void* layNew(void* win, double x, double y, double w, double h, double r, double red, double green, double blue,
             double alpha, double op, double blink, double cx, double cy, double cw, double ch, int n,
             const float* vals, const float* at, double turn, double phase);
void layOp(void* l, double op);
void layDump(void* win, const char* path);
void layFree(void* p);
