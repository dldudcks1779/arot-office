// Writing notes down in Rust (hear/src/c_api.rs): the line of notes, the speech engine and the
// models' files. Strings that come from here go back to ieum_hear_free.
#ifndef IEUM_HEAR_H
#define IEUM_HEAR_H

#include <stdbool.h>
#include <stdint.h>

/// Whether this processor can run the engine. Where it cannot, call nothing else here.
bool ieum_hear_can(void);

/// Before anything below. `voice` is the folder `voice` in the app's data.
void ieum_hear_open(const char *_Nonnull voice);

/// Puts a note into the line (JSON, hear/src/job.rs): null, or the word that says why not.
char *_Nullable ieum_hear_add(const char *_Nonnull job);

/// Ends one note, or all when `session` is empty. `why` comes back in the line `ended`.
void ieum_hear_stop(const char *_Nonnull session, const char *_Nonnull why);

/// "pause", "let-go" to give the memory back as well, or "" to go on.
void ieum_hear_rest(const char *_Nonnull how);

/// The next line, empty when nothing happened in time.
char *_Nullable ieum_hear_next(uint64_t wait_ms);

/// What is being written down, and `models`: which files are missing and where they go.
char *_Nullable ieum_hear_now(void);

/// Checks a fetched model and takes it into use. False: it was not the right file and is gone.
/// What to do after a fetch: 0 taken, 1 ask the next place, 2 the disk would not take it, 3 the same
/// place once more from nothing, 4 it came wrong twice. `went_on`: it went on from bytes there before.
int32_t ieum_hear_accept(const char *_Nonnull file, bool went_on);

/// A download of the models begins: what came wrong before counts no more.
void ieum_hear_fetch_begins(void);

bool ieum_hear_remove_models(void);

void ieum_hear_free(char *_Nullable text);

#endif
