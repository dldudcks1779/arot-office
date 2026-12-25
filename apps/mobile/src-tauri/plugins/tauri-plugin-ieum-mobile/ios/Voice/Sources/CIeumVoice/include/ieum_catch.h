#ifndef IEUM_CATCH_H
#define IEUM_CATCH_H

#include <stdbool.h>

/// Runs `work` and returns false when it threw. AVAudioEngine throws Objective-C exceptions when
/// the microphone changes at the wrong moment. Swift cannot catch them, and the app would end.
bool ieum_survives(void (^_Nonnull __attribute__((noescape)) work)(void));

#endif
