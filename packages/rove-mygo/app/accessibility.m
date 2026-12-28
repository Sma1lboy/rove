#import <AppKit/AppKit.h>
#include "accessibility.h"

bool screenReaderRuns(void) { return NSWorkspace.sharedWorkspace.voiceOverEnabled; }
