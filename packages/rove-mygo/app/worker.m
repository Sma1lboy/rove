#include "worker.h"

#import <Foundation/Foundation.h>
#include <dlfcn.h>
#include <JavaScriptCore/JavaScriptCore.h>
#include <pthread.h>
#include <pthread/qos.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "js_thread.h"

// Each worker is its own JavaScriptCore virtual machine on its own thread. Only
// that thread touches it; others queue work on its run loop.

// Exported by JavaScriptCore but declared only in its private headers. It is the
// only way to stop a script that never returns. Looked up when a worker starts:
// without it such a script keeps its thread, and nothing else changes.
typedef void (*timeLimit)(JSContextGroupRef, double, bool (*)(JSContextRef, void*), void*);

typedef struct worker {
  int id;
  char *dir, *name;
  CFRunLoopRef loop;
  JSGlobalContextRef ctx;
  atomic_bool stop;
  struct worker* next;
} worker;

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t started = PTHREAD_COND_INITIALIZER;
static worker* workers;
static _Thread_local worker* me;

static char* text(JSContextRef c, JSValueRef v) {
  JSStringRef s = JSValueToStringCopy(c, v, NULL);
  if (!s) return strdup("");
  size_t n = JSStringGetMaximumUTF8CStringSize(s);
  char* b = malloc(n);
  JSStringGetUTF8CString(s, b, n);
  JSStringRelease(s);
  return b;
}

static void report(JSContextRef c, JSValueRef error) {
  char* message = text(c, error);
  for (char* p = message; *p; p++)
    if (*p == '"' || *p == '\\' || (unsigned char)*p < 32) *p = ' ';
  char* json = NULL;
  asprintf(&json, "{\"id\":%d,\"error\":\"%s\"}", me->id, message);
  free(message);
  call(strdup("__worker"), json, 0);
}

static void eval(const char* path) {
  FILE* f = fopen(path, "rb");
  if (!f) {
    char* missing = NULL;
    asprintf(&missing, "{\"id\":%d,\"error\":\"missing worker script\"}", me->id);
    call(strdup("__worker"), missing, 0);
    return;
  }
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  rewind(f);
  char* src = malloc(n + 1);
  src[fread(src, 1, n, f)] = 0;
  fclose(f);
  JSStringRef script = JSStringCreateWithUTF8CString(src);
  free(src);
  JSValueRef error = NULL;
  JSEvaluateScript(me->ctx, script, NULL, NULL, 1, &error);
  JSStringRelease(script);
  if (error) report(me->ctx, error);
}

// The page's side of the worker: __post(json), __load(name), __timer_after, __now.
static JSValueRef say(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  if (n > 0 && !atomic_load(&me->stop)) {
    char *data = text(c, a[0]), *json = NULL;
    asprintf(&json, "{\"id\":%d,\"d\":%s}", me->id, data);
    free(data);
    call(strdup("__worker"), json, 0);
  }
  return JSValueMakeUndefined(c);
}
static JSValueRef load(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  char* name = text(c, a[0]);
  char* path = NULL;
  const char* slash = strrchr(name, '/');
  asprintf(&path, "%s/assets/%s", me->dir, slash ? slash + 1 : name);
  eval(path);
  free(path);
  free(name);
  return JSValueMakeUndefined(c);
}
static JSValueRef now(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  return JSValueMakeNumber(c, clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6);
}
static void run(const char* fn, const char* json) {
  if (atomic_load(&me->stop)) return;
  JSStringRef name = JSStringCreateWithUTF8CString(fn), arg = JSStringCreateWithUTF8CString(json);
  JSValueRef function = JSObjectGetProperty(me->ctx, JSContextGetGlobalObject(me->ctx), name, NULL);
  JSValueRef value = JSValueMakeFromJSONString(me->ctx, arg), error = NULL;
  JSStringRelease(name);
  JSStringRelease(arg);
  if (value && JSValueIsObject(me->ctx, function))
    JSObjectCallAsFunction(me->ctx, (JSObjectRef)function, NULL, 1, &value, &error);
  if (error) report(me->ctx, error);
}
static JSValueRef timer(JSContextRef c, JSObjectRef f, JSObjectRef t, size_t n, const JSValueRef a[], JSValueRef* e) {
  double id = JSValueToNumber(c, a[0], NULL), ms = JSValueToNumber(c, a[1], NULL);
  CFRunLoopTimerRef r = CFRunLoopTimerCreateWithHandler(NULL, CFAbsoluteTimeGetCurrent() + ms / 1000, 0, 0, 0,
                                                        ^(CFRunLoopTimerRef fired) {
                                                          char arg[32];
                                                          snprintf(arg, sizeof arg, "%.0f", id);
                                                          run("__timer", arg);
                                                        });
  CFRunLoopAddTimer(me->loop, r, kCFRunLoopCommonModes);
  CFRelease(r);
  return JSValueMakeUndefined(c);
}
static void def(const char* name, JSObjectCallAsFunctionCallback fn) {
  JSStringRef n = JSStringCreateWithUTF8CString(name);
  JSObjectSetProperty(me->ctx, JSContextGetGlobalObject(me->ctx), n,
                      JSObjectMakeFunctionWithCallback(me->ctx, n, fn), 0, NULL);
  JSStringRelease(n);
}
static bool stopping(JSContextRef c, void* w) { return atomic_load(&((worker*)w)->stop); }

// A machine is gone when its objects are finalized: the count the check reads.
static atomic_int machines;
static void gone(JSObjectRef o) {
  fprintf(stderr, "rove-worker: machine freed, %d left\n", atomic_fetch_sub(&machines, 1) - 1);
}
static void mark(JSContextRef c) {
  JSClassDefinition d = kJSClassDefinitionEmpty;
  d.finalize = gone;
  JSClassRef kind = JSClassCreate(&d);
  JSStringRef n = JSStringCreateWithUTF8CString("__machine");
  atomic_fetch_add(&machines, 1);
  JSObjectSetProperty(c, JSContextGetGlobalObject(c), n, JSObjectMake(c, kind, NULL),
                      kJSPropertyAttributeReadOnly | kJSPropertyAttributeDontDelete, NULL);
  JSStringRelease(n);
  JSClassRelease(kind);
}

static void* body(void* arg) {
  worker* w = arg;
  me = w;
  pthread_setname_np("rove-worker");
  w->ctx = JSGlobalContextCreate(NULL);
  mark(w->ctx);
  timeLimit limit = (timeLimit)dlsym(RTLD_DEFAULT, "JSContextGroupSetExecutionTimeLimit");
  if (limit) limit(JSContextGetGroup(w->ctx), 0.2, stopping, w);
  def("__post", say);
  def("__load", load);
  def("__now", now);
  def("__timer_after", timer);
  CFRunLoopSourceContext sc = {0};
  CFRunLoopSourceRef keep = CFRunLoopSourceCreate(NULL, 0, &sc);
  CFRunLoopAddSource(CFRunLoopGetCurrent(), keep, kCFRunLoopCommonModes);
  pthread_mutex_lock(&lock);
  w->loop = CFRunLoopGetCurrent();
  CFRetain(w->loop);
  pthread_cond_broadcast(&started);
  pthread_mutex_unlock(&lock);

  char* path = NULL;
  asprintf(&path, "%s/worker-%s.js", w->dir, w->name);
  if (!atomic_load(&w->stop)) eval(path);
  free(path);
  if (!atomic_load(&w->stop)) CFRunLoopRun();

  CFRunLoopRemoveSource(CFRunLoopGetCurrent(), keep, kCFRunLoopCommonModes);
  CFRelease(keep);
  JSGlobalContextRelease(w->ctx);
  CFRelease(w->loop);
  free(w->dir);
  free(w->name);
  free(w);
  return NULL;
}

static worker* find(int id) {
  worker* w = workers;
  while (w && w->id != id) w = w->next;
  return w;
}

// Called from one Go goroutine, so a worker is not stopped while it is posted to.
void wkStart(int id, const char* dir, const char* name) {
  worker* w = calloc(1, sizeof *w);
  w->id = id;
  w->dir = strdup(dir);
  w->name = strdup(name);
  pthread_attr_t a;
  pthread_attr_init(&a);
  pthread_attr_setstacksize(&a, 8 << 20);
  pthread_attr_setdetachstate(&a, PTHREAD_CREATE_DETACHED);
  pthread_attr_set_qos_class_np(&a, QOS_CLASS_USER_INITIATED, 0);
  pthread_t t;
  pthread_mutex_lock(&lock);
  w->next = workers;
  workers = w;
  pthread_create(&t, &a, body, w);
  while (!w->loop) pthread_cond_wait(&started, &lock);
  pthread_mutex_unlock(&lock);
}
void wkPost(int id, const char* json) {
  worker* w = find(id);
  if (!w) return;
  // Owned by the block, which the run loop releases even if it never runs it.
  NSData* copy = [[NSData alloc] initWithBytes:json length:strlen(json) + 1];
  CFRunLoopPerformBlock(w->loop, kCFRunLoopCommonModes, ^{
    run("__message", copy.bytes);
  });
  CFRunLoopWakeUp(w->loop);
}
void wkStop(int id) {
  worker** at = &workers;
  while (*at && (*at)->id != id) at = &(*at)->next;
  worker* w = *at;
  if (!w) return;
  *at = w->next;
  CFRunLoopRef loop = w->loop;
  CFRetain(loop);
  atomic_store(&w->stop, true);
  CFRunLoopPerformBlock(loop, kCFRunLoopCommonModes, ^{
    CFRunLoopStop(CFRunLoopGetCurrent());
  });
  CFRunLoopWakeUp(loop);
  CFRelease(loop);
}
