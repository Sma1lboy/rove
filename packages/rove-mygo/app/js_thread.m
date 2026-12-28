#include "js_thread.h"

#include <CoreFoundation/CoreFoundation.h>
#import <Foundation/Foundation.h>
#include <JavaScriptCore/JavaScriptCore.h>
#include <dlfcn.h>
#include <malloc/malloc.h>
#include <objc/message.h>
#include <objc/runtime.h>
#include <pthread.h>
#include <pthread/qos.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t cv = PTHREAD_COND_INITIALIZER;
static msg *head, *tail;
static CFRunLoopRef loop;
static JSGlobalContextRef ctx;
static NSMutableArray *early, *held;
static int opened;
static void queue(dispatch_block_t block) {
  CFRunLoopPerformBlock(loop, kCFRunLoopCommonModes, block);
  CFRunLoopWakeUp(loop);
}
static void perform(dispatch_block_t block, int forPage) {
  pthread_mutex_lock(&mu);
  if (forPage && !opened) {
    if (!held) held = [NSMutableArray new];
    [held addObject:[block copy]];
  } else if (!loop) {
    if (!early) early = [NSMutableArray new];
    [early addObject:[block copy]];
  } else {
    queue(block);
  }
  pthread_mutex_unlock(&mu);
}
void jsOpenC() {
  pthread_mutex_lock(&mu);
  opened = 1;
  for (dispatch_block_t block in held) queue(block);
  held = nil;
  pthread_mutex_unlock(&mu);
}
static void out(char* op, char* arg) {
  msg* m = calloc(1, sizeof *m);
  m->op = op;
  m->arg = arg;
  pthread_mutex_lock(&mu);
  if (tail)
    tail->next = m;
  else
    head = m;
  tail = m;
  pthread_cond_signal(&cv);
  pthread_mutex_unlock(&mu);
}
msg* nextMsg() {
  pthread_mutex_lock(&mu);
  while (!head) pthread_cond_wait(&cv, &mu);
  msg* m = head;
  head = m->next;
  if (!head) tail = NULL;
  pthread_mutex_unlock(&mu);
  return m;
}
static char* str(JSContextRef c, JSValueRef v) {
  JSStringRef s = JSValueToStringCopy(c, v, NULL);
  if (!s) return strdup("");
  size_t n = JSStringGetMaximumUTF8CStringSize(s);
  char* b = malloc(n);
  JSStringGetUTF8CString(s, b, n);
  JSStringRelease(s);
  return b;
}
static JSValueRef host(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  out(n > 0 ? str(c, a[0]) : strdup(""), n > 1 ? str(c, a[1]) : strdup(""));
  return JSValueMakeUndefined(c);
}

static pthread_cond_t rcv = PTHREAD_COND_INITIALIZER;
static char* reply;
static int synced;
static JSValueRef hostSync(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[],
                           JSValueRef* e) {
  synced = 1;
  out(strdup("sync"), str(c, a[0]));
  pthread_mutex_lock(&mu);
  while (!reply) pthread_cond_wait(&rcv, &mu);
  char* r = reply;
  reply = NULL;
  pthread_mutex_unlock(&mu);
  JSStringRef s = JSStringCreateWithUTF8CString(r);
  free(r);
  JSValueRef v = JSValueMakeString(c, s);
  JSStringRelease(s);
  return v;
}
void answer(char* r) {
  pthread_mutex_lock(&mu);
  reply = r;
  pthread_cond_signal(&rcv);
  pthread_mutex_unlock(&mu);
}
static char* describe(JSValueRef error);
static JSValueRef hostTimer(JSContextRef, JSObjectRef, JSObjectRef, size_t, const JSValueRef[], JSValueRef*);
static JSValueRef hostRandom(JSContextRef, JSObjectRef, JSObjectRef, size_t, const JSValueRef[], JSValueRef*);
static JSValueRef hostNow(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  return JSValueMakeNumber(c, clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6);
}
static void def(const char* name, JSObjectCallAsFunctionCallback fn) {
  JSStringRef n = JSStringCreateWithUTF8CString(name);
  JSObjectSetProperty(ctx, JSContextGetGlobalObject(ctx), n, JSObjectMakeFunctionWithCallback(ctx, n, fn), 0, NULL);
  JSStringRelease(n);
}
static void* body(void* sem) {
  CFRunLoopRef mine = CFRunLoopGetCurrent();
  ctx = JSGlobalContextCreate(NULL);
  def("__host", host);
  def("__sync", hostSync);
  def("__now", hostNow);
  def("__timer_after", hostTimer);
  def("__timer_cancel", hostTimerCancel);
  def("__random", hostRandom);
  CFRunLoopSourceContext sc = {0};
  CFRunLoopAddSource(mine, CFRunLoopSourceCreate(NULL, 0, &sc), kCFRunLoopCommonModes);
  pthread_mutex_lock(&mu);
  loop = mine;
  for (dispatch_block_t block in early) queue(block);
  early = nil;
  pthread_mutex_unlock(&mu);
  out(strdup("ready"), strdup(""));
  CFRunLoopRun();
  return NULL;
}
void jsStartC() {
  pthread_attr_t a;
  pthread_attr_init(&a);
  pthread_attr_setstacksize(&a, 8 << 20);
  pthread_attr_set_qos_class_np(&a, QOS_CLASS_USER_INTERACTIVE, 0);
  pthread_t t;
  pthread_create(&t, &a, body, NULL);
}
void post(char* src) {
  perform(^{
    JSStringRef script = JSStringCreateWithUTF8CString(src);
    JSValueRef error = NULL;
    JSEvaluateScript(ctx, script, NULL, NULL, 1, &error);
    JSStringRelease(script);
    if (error) out(strdup("error"), describe(error));
    free(src);
  }, 0);
}

static int latC;
void latOnC() { latC = 1; }
static double upNow() { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6; }
static char* describe(JSValueRef error) {
  static JSStringRef stack;
  if (!stack) stack = JSStringCreateWithUTF8CString("stack");
  char* message = str(ctx, error);
  JSValueRef at = JSValueIsObject(ctx, error) ? JSObjectGetProperty(ctx, (JSObjectRef)error, stack, NULL) : NULL;
  char* where = at ? str(ctx, at) : strdup("");
  char* all = malloc(strlen(message) + strlen(where) + 2);
  sprintf(all, "%s\n%s", message, where);
  free(message);
  free(where);
  return all;
}

static void run(char* fn, char* arg, int ack, double posted) {
  double began = latC ? upNow() : 0;
  char* note = NULL;
  if (latC) asprintf(&note, "%s %.30s", fn, arg);
  JSStringRef name = JSStringCreateWithUTF8CString(fn), json = JSStringCreateWithUTF8CString(arg);
  JSValueRef error = NULL, value = JSValueMakeFromJSONString(ctx, json);
  JSValueRef function = JSObjectGetProperty(ctx, JSContextGetGlobalObject(ctx), name, NULL);
  JSStringRelease(name);
  JSStringRelease(json);
  free(fn);
  free(arg);
  if (value && JSValueIsObject(ctx, function))
    JSObjectCallAsFunction(ctx, (JSObjectRef)function, NULL, 1, &value, &error);
  if (error) out(strdup("error"), describe(error));
  if (synced) {
    synced = 0;
    out(strdup("synced"), strdup(""));
  }
  if (ack) out(strdup("ack"), strdup(""));
  if (!note) return;
  for (char* c = note; *c; c++)
    if (*c == '\t' || *c == '\n') *c = ' ';
  char* line = NULL;
  asprintf(&line, "task\n%.3f\t%.3f\t%.3f %s", began, upNow(), posted, note);
  free(note);
  out(strdup("lat"), line);
}

void call(char* fn, char* arg, int ack) {
  double posted = latC ? upNow() : 0;
  perform(^{
    run(fn, arg, ack, posted);
  }, 1);
}

// The timers still to fire, by id. Each thread that runs a page's or a worker's
// script has its own, and only that thread touches them.
static _Thread_local CFMutableDictionaryRef timers;

void timerStart(double id, double ms, void (^fire)(void)) {
  const void* key = (const void*)(intptr_t)id;
  if (!timers) timers = CFDictionaryCreateMutable(NULL, 0, NULL, &kCFTypeDictionaryValueCallBacks);
  CFRunLoopTimerRef timer =
      CFRunLoopTimerCreateWithHandler(NULL, CFAbsoluteTimeGetCurrent() + ms / 1000, 0, 0, 0, ^(CFRunLoopTimerRef fired) {
        CFDictionaryRemoveValue(timers, key);
        fire();
      });
  CFDictionarySetValue(timers, key, timer);
  CFRunLoopAddTimer(CFRunLoopGetCurrent(), timer, kCFRunLoopCommonModes);
  CFRelease(timer);
}

// Answers whether the timer was still to fire.
JSValueRef hostTimerCancel(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  const void* key = (const void*)(intptr_t)JSValueToNumber(c, a[0], NULL);
  CFRunLoopTimerRef timer = timers ? (CFRunLoopTimerRef)CFDictionaryGetValue(timers, key) : NULL;
  if (!timer) return JSValueMakeBoolean(c, false);
  CFRunLoopTimerInvalidate(timer);
  CFDictionaryRemoveValue(timers, key);
  return JSValueMakeBoolean(c, true);
}

void timersEnd(void) {
  if (timers) CFRelease(timers);
  timers = NULL;
}

static JSValueRef hostTimer(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[],
                            JSValueRef* e) {
  double id = JSValueToNumber(c, a[0], NULL), ms = JSValueToNumber(c, a[1], NULL);
  char* (^arg)(void) = ^{
    char* text = NULL;
    asprintf(&text, "%.0f", id);
    return text;
  };
  if (ms <= 0)
    call(strdup("__timer"), arg(), 0);
  else
    timerStart(id, ms, ^{
      run(strdup("__timer"), arg(), 0, latC ? upNow() : 0);
    });
  return JSValueMakeUndefined(c);
}

static JSValueRef hostRandom(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[],
                             JSValueRef* e) {
  size_t count = (size_t)JSValueToNumber(c, a[0], NULL);
  if (count > 65536) count = 65536;
  unsigned char* bytes = malloc(count);
  arc4random_buf(bytes, count);
  JSValueRef* values = malloc(count * sizeof *values);
  for (size_t i = 0; i < count; i++) values[i] = JSValueMakeNumber(c, bytes[i]);
  JSObjectRef array = JSObjectMakeArray(c, count, values, e);
  free(values);
  free(bytes);
  return array;
}

void trimC(int how) {
  perform(^{
    if (how == 2) {
      id vm = ((id (*)(id, SEL))objc_msgSend)(
          ((id (*)(id, SEL, JSGlobalContextRef))objc_msgSend)((id)objc_getClass("JSContext"),
                                                              sel_registerName("contextWithJSGlobalContextRef:"), ctx),
          sel_registerName("virtualMachine"));
      SEL s = sel_registerName("shrinkFootprintWhenIdle");
      if (vm && class_respondsToSelector(object_getClass(vm), s)) ((void (*)(id, SEL))objc_msgSend)(vm, s);
    } else {
      void (*gc)(JSContextRef) = dlsym(RTLD_DEFAULT, "JSSynchronousGarbageCollectForDebugging");
      if (gc)
        gc(ctx);
      else
        JSGarbageCollect(ctx);
    }
    void (*give)(void) = dlsym(RTLD_DEFAULT, "_ZN7bmalloc3api8scavengeEv");
    if (give) give();
    malloc_zone_pressure_relief(NULL, 0);
  }, 0);
}
void heapC() {
  perform(^{
    JSObjectRef (*get)(JSContextRef) = dlsym(RTLD_DEFAULT, "JSGetMemoryUsageStatistics");
    if (!get) return;
    out(strdup("log"), ({
          JSStringRef j = JSValueCreateJSONString(ctx, get(ctx), 0, NULL);
          size_t n = JSStringGetMaximumUTF8CStringSize(j);
          char* b = malloc(n);
          JSStringGetUTF8CString(j, b, n);
          JSStringRelease(j);
          b;
        }));
  }, 0);
}

void byeC() {
  perform(^{
    JSGlobalContextRelease(ctx);
    _exit(0);
  }, 0);
}
static void gcC() {
  CFRunLoopPerformBlock(loop, kCFRunLoopCommonModes, ^{
    JSGarbageCollect(ctx);
  });
  CFRunLoopWakeUp(loop);
}
