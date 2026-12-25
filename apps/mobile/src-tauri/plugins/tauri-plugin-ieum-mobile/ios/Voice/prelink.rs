//! For test.sh: links a library as the app's build does.
//! usage: prelink <static library> <name> <folder for the result> <target> <function>...

#[path = "../../../../apple_prelink.rs"]
mod apple_prelink;

use std::path::Path;

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    let [library, name, out, target, functions @ ..] = &words[..] else {
        panic!("four words and the functions");
    };
    apple_prelink::prelink(Path::new(library), name, functions, Path::new(out), target);
}
