#pragma once
#include <JavaScriptCore/JavaScriptCore.h>
typedef struct msg {
  char *op, *arg;
  struct msg* next;
} msg;
msg* nextMsg(void);
void answer(char* reply);
void jsStartC(void);
void jsOpenC(void);
void post(char* src);
void latOnC(void);
void call(char* fn, char* arg, int ack);
void trimC(int how);
void heapC(void);
void byeC(void);
void timerStart(double id, double ms, void (^fire)(void));
JSValueRef hostTimerCancel(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e);
void timersEnd(void);
