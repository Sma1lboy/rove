#include "media.h"

#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>

extern void mediaEvent(int id, char* kind, double a, double b, double c);

@interface MygoMedia : NSObject
@property(nonatomic) int ident;
@property(nonatomic) BOOL mute;
@property(nonatomic) BOOL asked;
@property(nonatomic, strong) AVPlayer* player;
@property(nonatomic, strong) id tick;
@property(nonatomic, strong) CALayer* box;
@property(nonatomic, strong) AVPlayerLayer* picture;
@end

static NSMutableDictionary<NSNumber*, MygoMedia*>* all;

@implementation MygoMedia
- (void)tell:(const char*)kind a:(double)a b:(double)b c:(double)c {
  mediaEvent(self.ident, (char*)kind, a, b, c);
}
- (void)observeValueForKeyPath:(NSString*)path ofObject:(id)o change:(NSDictionary*)change context:(void*)context {
  AVPlayerItem* item = o;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (all[@(self.ident)] != self) return;
    if (item.status == AVPlayerItemStatusReadyToPlay) {
      double d = CMTimeGetSeconds(item.duration);
      CGSize z = item.presentationSize;
      [self tell:"meta" a:isfinite(d) ? d : 0 b:z.width c:z.height];
      if (self.asked) [self playing];
    } else if (item.status == AVPlayerItemStatusFailed)
      [self tell:"error" a:item.error.code b:0 c:0];
  });
}
- (void)playing {
  self.asked = NO;
  [self tell:"playing" a:self.player.volume b:self.player.muted c:0];
}
- (void)ended:(NSNotification*)n {
  [self tell:"ended" a:CMTimeGetSeconds(self.player.currentTime) b:0 c:0];
}
- (void)close {
  [self.player pause];
  [self.player removeTimeObserver:self.tick];
  [self.player.currentItem removeObserver:self forKeyPath:@"status"];
  [NSNotificationCenter.defaultCenter removeObserver:self];
  [self.box removeFromSuperlayer];
}
@end

static void onMain(void (^work)(void)) { dispatch_async(dispatch_get_main_queue(), work); }

void medLoad(int ident, const char* src, int mute) {
  // Called on a Go thread, which has no pool of its own.
  @autoreleasepool {
    NSString* at = @(src);
    onMain(^{
      if (!all) all = [NSMutableDictionary new];
      [all[@(ident)] close];
      NSURL* url = [at hasPrefix:@"/"] ? [NSURL fileURLWithPath:at] : [NSURL URLWithString:at];
      MygoMedia* m = [MygoMedia new];
      m.ident = ident;
      m.mute = mute;
      AVPlayerItem* item = [AVPlayerItem playerItemWithURL:url];
      m.player = [AVPlayer playerWithPlayerItem:item];
      m.player.muted = mute;
      m.player.actionAtItemEnd = AVPlayerActionAtItemEndPause;
      all[@(ident)] = m;
      [item addObserver:m forKeyPath:@"status" options:0 context:NULL];
      [NSNotificationCenter.defaultCenter addObserver:m
                                             selector:@selector(ended:)
                                                 name:AVPlayerItemDidPlayToEndTimeNotification
                                               object:item];
      __weak MygoMedia* weak = m;
      // Fires only while time moves, so a paused player draws no frames.
      m.tick = [m.player addPeriodicTimeObserverForInterval:CMTimeMake(1, 4)
                                                      queue:dispatch_get_main_queue()
                                                 usingBlock:^(CMTime t) {
                                                   [weak tell:"time" a:CMTimeGetSeconds(t) b:weak.player.rate c:0];
                                                 }];
    });
  }
}
void medPlay(int ident) {
  onMain(^{
    MygoMedia* m = all[@(ident)];
    [m.player play];
    if (m.player.currentItem.status == AVPlayerItemStatusReadyToPlay)
      [m playing];
    else
      m.asked = YES;
  });
}
void medPause(int ident) {
  onMain(^{
    [all[@(ident)].player pause];
  });
}
void medSeek(int ident, double to) {
  onMain(^{
    [all[@(ident)].player seekToTime:CMTimeMakeWithSeconds(to, 1000) toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero];
  });
}
void medVolume(int ident, double volume, int muted) {
  onMain(^{
    MygoMedia* m = all[@(ident)];
    m.player.volume = volume;
    m.player.muted = muted || m.mute;
  });
}
void medFree(int ident) {
  onMain(^{
    [all[@(ident)] close];
    [all removeObjectForKey:@(ident)];
  });
}

static CALayer* hostLayer(NSView* v) {
  for (CALayer* l in v.layer.sublayers)
    if ([l isKindOfClass:[CAMetalLayer class]]) return v.layer;
  for (NSView* s in v.subviews) {
    CALayer* l = hostLayer(s);
    if (l) return l;
  }
  return nil;
}

// On the main thread, from a frame. An empty clip takes the picture off the screen.
void medPlace(int ident, void* win, double x, double y, double w, double h, double cx, double cy, double cw, double ch) {
  MygoMedia* m = all[@(ident)];
  if (!m) return;
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  if (cw <= 0 || ch <= 0)
    m.box.hidden = YES;
  else {
    if (!m.box) {
      m.box = [CALayer layer];
      m.box.masksToBounds = YES;
      m.box.zPosition = 1;
      m.picture = [AVPlayerLayer playerLayerWithPlayer:m.player];
      [m.box addSublayer:m.picture];
      [hostLayer(((__bridge NSWindow*)win).contentView) addSublayer:m.box];
      [m tell:"shown" a:w b:h c:0];
    }
    m.box.hidden = NO;
    m.box.frame = CGRectMake(cx, cy, cw, ch);
    m.picture.frame = CGRectMake(x - cx, y - cy, w, h);
  }
  [CATransaction commit];
}
