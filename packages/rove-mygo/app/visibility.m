#import <AppKit/AppKit.h>

#include "_cgo_export.h"
#include "visibility.h"

static BOOL quietRun;

static BOOL hidden(NSWindow* window) {
  if (quietRun) return !window.visible || window.miniaturized;
  return !(window.occlusionState & NSWindowOcclusionStateVisible);
}

void reportVisibility(void* window) { visibilityChanged(!hidden((__bridge NSWindow*)window)); }

void watchVisibility(void* handle, int quiet) {
  quietRun = quiet;
  [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidChangeOcclusionStateNotification
                                                  object:(__bridge NSWindow*)handle
                                                   queue:nil
                                              usingBlock:^(NSNotification* note) {
                                                reportVisibility((__bridge void*)note.object);
                                              }];
}
