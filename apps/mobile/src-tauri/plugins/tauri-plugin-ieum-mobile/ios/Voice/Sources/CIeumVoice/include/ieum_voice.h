// The recorder in Rust (voice/src/c_api.rs). It decides everything about a recording; Swift opens
// the microphone and shows notifications. Strings that come from here go back to ieum_voice_free.
#ifndef IEUM_VOICE_H
#define IEUM_VOICE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/// Begins a recording in the folder `dir`, or goes on in it (`resume` in `settings`, JSON). Returns
/// its number, or 0 and in `why` a word: in-use, closed, locked, disk, damaged.
int64_t ieum_voice_start(const char *_Nonnull dir, const char *_Nonnull settings,
                         char *_Nullable *_Nullable why);

/// Sound of the stream `number`: `count` values, channels interleaved. `boot_ms` is when the last
/// of them was captured, on ieum_voice_boot_ms. Copies, and never waits for the disk.
void ieum_voice_sound(int64_t id, uint64_t number, const int16_t *_Nonnull pcm, size_t count,
                      uint32_t rate, uint16_t channels, int64_t boot_ms);

/// Takes one of the core's events as JSON. False: not one of them, or the recording is gone.
bool ieum_voice_event(int64_t id, const char *_Nonnull json);

/// Waits for the next line to act on. Empty when none came in time, null when there are no more.
char *_Nullable ieum_voice_next(int64_t id, uint64_t wait_ms);

char *_Nullable ieum_voice_status(int64_t id);

/// Lets go of a recording that has ended.
void ieum_voice_forget(int64_t id);

/// Ends a folder nobody records into any more and returns its session.json; null and `why` like
/// ieum_voice_start.
char *_Nullable ieum_voice_recover(const char *_Nonnull dir, char *_Nullable *_Nullable why);

/// A recording is alive in the folder, or recovered there. Rust asks this (`src/held.rs`).
bool ieum_voice_in_use(const char *_Nonnull dir);

/// Free bytes below which the start screen should warn.
uint64_t ieum_voice_low_at_start(void);

/// Milliseconds on a clock that also runs while the phone sleeps.
int64_t ieum_voice_boot_ms(void);

void ieum_voice_free(char *_Nullable text);

#endif
