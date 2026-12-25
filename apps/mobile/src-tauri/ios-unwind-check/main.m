// The app's side: its own code, which links the Rust as one static library.
#import <Foundation/Foundation.h>

#import "ieum_catch.h"

void ios_unwind_check(const char *folder, const char *model);

int main(int argc, const char *argv[]) {
    if (argc != 3) return 2;
    setlinebuf(stdout);
    ios_unwind_check(argv[1], argv[2]);
    bool survived = ieum_survives(^{
        [NSException raise:NSGenericException format:@"a test asked for it"];
    });
    if (survived) return 1;
    puts("caught: an Objective-C exception");
    puts("everything was caught");
    return 0;
}
