#pragma once
#include <stdlib.h>
void medLoad(int id, const char* src, int mute);
void medPlay(int id);
void medPause(int id);
void medSeek(int id, double at);
void medVolume(int id, double volume, int muted);
void medFree(int id);
void medPlace(int id, void* win, double x, double y, double w, double h, double cx, double cy, double cw, double ch);
