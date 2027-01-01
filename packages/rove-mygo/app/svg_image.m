#include "svg_image.h"

#import <AppKit/AppKit.h>

int svgDraw(const char* src, long n, int w, int h, void* out) {
  @autoreleasepool {
    NSImage* im = [[NSImage alloc] initWithData:[NSData dataWithBytes:src length:n]];
    if (!im) return 0;
    CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef c = CGBitmapContextCreate(out, w, h, 8, w * 4, cs, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
    NSGraphicsContext* g = [NSGraphicsContext graphicsContextWithCGContext:c flipped:NO];
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = g;
    g.imageInterpolation = NSImageInterpolationHigh;
    [im drawInRect:NSMakeRect(0, 0, w, h)];
    [NSGraphicsContext restoreGraphicsState];
    CGContextRelease(c);
    CGColorSpaceRelease(cs);
    return 1;
  }
}
