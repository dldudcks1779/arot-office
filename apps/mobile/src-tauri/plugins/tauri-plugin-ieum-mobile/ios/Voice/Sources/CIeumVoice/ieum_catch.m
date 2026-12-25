#import "ieum_catch.h"

bool ieum_survives(void (^_Nonnull __attribute__((noescape)) work)(void)) {
    @try {
        work();
        return true;
    } @catch (...) {
        return false;
    }
}
