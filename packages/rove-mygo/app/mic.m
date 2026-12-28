#include "mic.h"

#import <AVFoundation/AVFoundation.h>
#include <math.h>

extern void micReply(int ask, char* kind, char* text);
extern void micBlock(int id, void* samples, int bytes);

enum { BLOCK = 2048, RATE = 48000 };

@interface MygoMic : NSObject <AVCaptureAudioDataOutputSampleBufferDelegate>
@property(nonatomic) int ident;
@property(nonatomic, strong) AVCaptureSession* session;
@property(nonatomic, strong) dispatch_source_t tone;
@property(nonatomic, strong) NSMutableData* held;
@end

@implementation MygoMic
- (void)add:(const void*)bytes length:(NSUInteger)n {
  [self.held appendBytes:bytes length:n];
  if (self.held.length < BLOCK * sizeof(float)) return;
  micBlock(self.ident, self.held.mutableBytes, (int)self.held.length);
  self.held.length = 0;
}
- (void)captureOutput:(AVCaptureOutput*)output
    didOutputSampleBuffer:(CMSampleBufferRef)buffer
           fromConnection:(AVCaptureConnection*)connection {
  CMBlockBufferRef block = CMSampleBufferGetDataBuffer(buffer);
  size_t n = 0;
  char* data = NULL;
  if (block && CMBlockBufferGetDataPointer(block, 0, NULL, &n, &data) == kCMBlockBufferNoErr) [self add:data length:n];
}
@end

// Everything about the microphones happens on this queue.
static dispatch_queue_t queue(void) {
  static dispatch_queue_t q;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    q = dispatch_queue_create("rove.mic", DISPATCH_QUEUE_SERIAL);
  });
  return q;
}
static NSMutableDictionary<NSNumber*, MygoMic*>* opened;

static NSArray<AVCaptureDevice*>* devices(void) {
  return [AVCaptureDeviceDiscoverySession discoverySessionWithDeviceTypes:@[ AVCaptureDeviceTypeMicrophone ]
                                                                mediaType:AVMediaTypeAudio
                                                                 position:AVCaptureDevicePositionUnspecified]
      .devices;
}

static void reply(int ask, const char* kind, NSString* text) { micReply(ask, (char*)kind, (char*)text.UTF8String); }

void micList(int ask, int fake) {
  dispatch_async(queue(), ^{
    NSMutableArray* all = [NSMutableArray new];
    if (fake)
      [all addObject:@{@"deviceId" : @"fake", @"label" : @"Fake microphone", @"kind" : @"audioinput"}];
    else
      for (AVCaptureDevice* d in devices())
        [all addObject:@{@"deviceId" : d.uniqueID, @"label" : d.localizedName, @"kind" : @"audioinput"}];
    NSData* json = [NSJSONSerialization dataWithJSONObject:all options:0 error:NULL];
    reply(ask, "devices", [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding]);
  });
}

static void begin(int ask, NSString* wanted, int fake) {
  MygoMic* m = [MygoMic new];
  m.ident = ask;
  m.held = [NSMutableData new];
  if (fake) {
    if (wanted.length && ![wanted isEqualToString:@"fake"]) return reply(ask, "error", @"OverconstrainedError");
    m.tone = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, queue());
    dispatch_source_set_timer(m.tone, DISPATCH_TIME_NOW, NSEC_PER_SEC * BLOCK / RATE, NSEC_PER_MSEC);
    __weak MygoMic* weak = m;
    dispatch_source_set_event_handler(m.tone, ^{
      float block[BLOCK];
      for (int i = 0; i < BLOCK; i++) block[i] = 0.2f * sinf(2 * (float)M_PI * 375 * i / RATE);
      [weak add:block length:sizeof block];
    });
    dispatch_resume(m.tone);
  } else {
    AVCaptureDevice* device = wanted.length ? [AVCaptureDevice deviceWithUniqueID:wanted]
                                            : [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeAudio];
    if (!device) return reply(ask, "error", wanted.length ? @"OverconstrainedError" : @"NotFoundError");
    AVCaptureDeviceInput* input = [AVCaptureDeviceInput deviceInputWithDevice:device error:NULL];
    AVCaptureAudioDataOutput* output = [AVCaptureAudioDataOutput new];
    output.audioSettings = @{
      AVFormatIDKey : @(kAudioFormatLinearPCM),
      AVSampleRateKey : @(RATE),
      AVNumberOfChannelsKey : @1,
      AVLinearPCMBitDepthKey : @32,
      AVLinearPCMIsFloatKey : @YES,
      AVLinearPCMIsNonInterleaved : @NO,
    };
    [output setSampleBufferDelegate:m queue:queue()];
    m.session = [AVCaptureSession new];
    if (!input || ![m.session canAddInput:input] || ![m.session canAddOutput:output])
      return reply(ask, "error", @"NotReadableError");
    [m.session addInput:input];
    [m.session addOutput:output];
    [m.session startRunning];
  }
  if (!opened) opened = [NSMutableDictionary new];
  opened[@(ask)] = m;
  reply(ask, "open", @"");
}

void micStart(int ask, const char* device, int fake) {
  // Called on a Go thread, which has no pool of its own.
  @autoreleasepool {
    NSString* wanted = @(device);
    if (fake) {
      dispatch_async(queue(), ^{
        begin(ask, wanted, 1);
      });
      return;
    }
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio
                             completionHandler:^(BOOL allowed) {
                               dispatch_async(queue(), ^{
                                 if (allowed)
                                   begin(ask, wanted, 0);
                                 else
                                   reply(ask, "error", @"NotAllowedError");
                               });
                             }];
  }
}

void micStop(int ident) {
  dispatch_async(queue(), ^{
    MygoMic* m = opened[@(ident)];
    if (!m) return;
    [m.session stopRunning];
    if (m.tone) dispatch_source_cancel(m.tone);
    [opened removeObjectForKey:@(ident)];
  });
}
