#include "layers.h"

#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
static CALayer* hostLayer(NSView* v) {
  for (CALayer* l in v.layer.sublayers)
    if ([l isKindOfClass:[CAMetalLayer class]]) return v.layer;
  for (NSView* s in v.subviews) {
    CALayer* l = hostLayer(s);
    if (l) return l;
  }
  return nil;
}

void* layNew(void* win, double x, double y, double w, double h, double r, double red, double green, double blue,
             double alpha, double op, double blink, double cx, double cy, double cw, double ch, int n,
             const float* vals, const float* at, double turn, double phase) {
  CALayer* on = hostLayer(((__bridge NSWindow*)win).contentView);
  if (!on) return NULL;
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  CALayer* l = [CALayer layer];
  l.frame = CGRectMake(x, y, w, h);
  l.cornerRadius = r;
  l.zPosition = 1;
  l.opacity = op;
  l.backgroundColor = [NSColor colorWithSRGBRed:red green:green blue:blue alpha:alpha].CGColor;
  if (blink > 0) {
    CAKeyframeAnimation* a = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
    a.values = @[ @1, @0 ];
    a.keyTimes = @[ @0, @0.5, @1 ];
    a.calculationMode = kCAAnimationDiscrete;
    a.duration = blink * 2;
    a.repeatCount = HUGE_VALF;
    [l addAnimation:a forKey:@"blink"];
  }
  if (n > 0) {
    NSMutableArray *v = [NSMutableArray array], *k = [NSMutableArray array];
    for (int i = 0; i < n; i++) {
      [v addObject:@(vals[i])];
      [k addObject:@(at[i])];
    }
    [k addObject:@1];
    CAKeyframeAnimation* a = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
    a.values = v;
    a.keyTimes = k;
    a.calculationMode = kCAAnimationDiscrete;
    a.duration = turn;
    a.timeOffset = phase;
    a.repeatCount = HUGE_VALF;
    [l addAnimation:a forKey:@"loop"];
  }
  if (cw > 0) {
    CALayer* box = [CALayer layer];
    box.frame = CGRectMake(cx, cy, cw, ch);
    box.masksToBounds = YES;
    box.zPosition = 1;
    l.frame = CGRectMake(x - cx, y - cy, w, h);
    [box addSublayer:l];
    [on addSublayer:box];
  } else
    [on addSublayer:l];
  [CATransaction commit];
  return (void*)CFBridgingRetain(l);
}
void layOp(void* l, double op) {
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  ((__bridge CALayer*)l).opacity = op;
  [CATransaction commit];
}

void layDump(void* win, const char* path) {
  CALayer* on = hostLayer(((__bridge NSWindow*)win).contentView);
  int w = on.bounds.size.width * 2, h = on.bounds.size.height * 2;
  CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef c = CGBitmapContextCreate(NULL, w, h, 8, 0, cs, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
  CGContextScaleCTM(c, 2, 2);
  CGContextTranslateCTM(c, 0, on.bounds.size.height);
  CGContextScaleCTM(c, 1, -1);
  for (CALayer* l in on.sublayers)
    if (![l isKindOfClass:[CAMetalLayer class]] && !l.hidden) {
      CGContextSaveGState(c);
      CGContextTranslateCTM(c, l.frame.origin.x, l.frame.origin.y);
      float was = l.opacity;
      if ([l animationForKey:@"blink"]) l.opacity = 1;
      [l renderInContext:c];
      l.opacity = was;
      CGContextRestoreGState(c);
    }
  CGImageRef i = CGBitmapContextCreateImage(c);
  [[[[NSBitmapImageRep alloc] initWithCGImage:i] representationUsingType:NSBitmapImageFileTypePNG
                                                              properties:@{}] writeToFile:@(path) atomically:YES];
  CGImageRelease(i);
  CGContextRelease(c);
  CGColorSpaceRelease(cs);
}
void layFree(void* p) {
  CALayer* l = CFBridgingRelease(p);
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  CALayer* up = l.superlayer;
  [l removeFromSuperlayer];
  if (up.masksToBounds && !up.sublayers.count) [up removeFromSuperlayer];
  [CATransaction commit];
}
