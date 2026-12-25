//! What Kotlin's `RecorderCore` and `SoundsCore` call.

use std::ptr;
use std::time::Duration;

use ieum_voice_core::machine::LOW_AT_START;
use jni::JNIEnv;
use jni::objects::{JClass, JShortArray, JString};
use jni::sys::{jboolean, jint, jlong, jstring};

use crate::driver::Next;
use crate::registry::{self, DAMAGED, driver, safely};
use crate::sounds::{self, door};

fn text(env: &mut JNIEnv, s: &JString) -> Option<String> {
    env.get_string(s).ok().map(Into::into)
}

fn give(env: &JNIEnv, s: &str) -> jstring {
    env.new_string(s).map_or(ptr::null_mut(), |s| s.into_raw())
}

/// Returns the number of the recording, or throws with the word that says why.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_start(
    mut env: JNIEnv,
    _: JClass,
    dir: JString,
    settings: JString,
) -> jlong {
    let begun = match (text(&mut env, &dir), text(&mut env, &settings)) {
        (Some(dir), Some(settings)) => registry::start(&dir, &settings),
        _ => Err(DAMAGED),
    };
    begun.unwrap_or_else(|why| {
        let _ = env.throw_new("java/lang/IllegalStateException", why);
        0
    })
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_sound(
    env: JNIEnv,
    _: JClass,
    id: jlong,
    number: jlong,
    pcm: JShortArray,
    count: jint,
    rate: jint,
    channels: jint,
    boot_ms: jlong,
) {
    safely((), || {
        let (Some(driver), Ok(count)) = (driver(id), usize::try_from(count)) else {
            return;
        };
        let mut samples = vec![0i16; count];
        if env.get_short_array_region(&pcm, 0, &mut samples).is_err() {
            // Leaves no exception behind for the microphone's thread.
            let _ = env.exception_clear();
            return;
        }
        let channels = u16::try_from(channels).unwrap_or(1);
        driver.sound(
            number.unsigned_abs(),
            samples,
            rate.unsigned_abs(),
            channels,
            boot_ms,
        );
    });
}

/// Takes one of the core's `Event`s as JSON. `false`: not one of them, or the
/// recording is gone.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_event(
    mut env: JNIEnv,
    _: JClass,
    id: jlong,
    json: JString,
) -> jboolean {
    text(&mut env, &json)
        .is_some_and(|json| registry::event(id, &json))
        .into()
}

/// The next line from [`Driver::next`], an empty one when nothing came up in
/// time, or `null` when there will be no more.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_next(
    env: JNIEnv,
    _: JClass,
    id: jlong,
    wait_ms: jlong,
) -> jstring {
    safely(ptr::null_mut(), || {
        let Some(driver) = driver(id) else {
            return ptr::null_mut();
        };
        match driver.next(Duration::from_millis(wait_ms.unsigned_abs())) {
            Next::Line(line) => give(&env, &line),
            Next::Nothing => give(&env, ""),
            Next::Ended => ptr::null_mut(),
        }
    })
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_status(
    env: JNIEnv,
    _: JClass,
    id: jlong,
) -> jstring {
    safely(ptr::null_mut(), || {
        let status = driver(id).and_then(|d| d.status());
        status.map_or(ptr::null_mut(), |s| give(&env, &s))
    })
}

/// Lets go of a recording that has ended.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_forget(
    _: JNIEnv,
    _: JClass,
    id: jlong,
) {
    registry::forget(id);
}

/// Ends a folder that no recorder writes any more and returns its
/// `session.json`, or throws like `start`.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_recover(
    mut env: JNIEnv,
    _: JClass,
    dir: JString,
) -> jstring {
    let done = text(&mut env, &dir).map_or(Err(DAMAGED), |dir| registry::recover(&dir));
    match done {
        Ok(json) => give(&env, &json),
        Err(why) => {
            let _ = env.throw_new("java/lang/IllegalStateException", why);
            ptr::null_mut()
        }
    }
}

/// Free bytes below which the start screen should warn.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_lowAtStart(
    _: JNIEnv,
    _: JClass,
) -> jlong {
    jlong::try_from(LOW_AT_START).unwrap_or(jlong::MAX)
}

// ---- `SoundsCore`: called in the process that opens sound files ------------

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_SoundsCore_prepare(
    mut env: JNIEnv,
    _: JClass,
    folder: JString,
) -> jstring {
    let folder = text(&mut env, &folder).unwrap_or_default();
    give(&env, &door::prepare(&folder))
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_SoundsCore_progress(
    env: JNIEnv,
    _: JClass,
) -> jstring {
    give(&env, &door::progress())
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_SoundsCore_stop(
    mut env: JNIEnv,
    _: JClass,
    folder: JString,
) {
    door::stop(&text(&mut env, &folder).unwrap_or_default());
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_SoundsCore_play(
    mut env: JNIEnv,
    _: JClass,
    data: JString,
    what: JString,
    to: JString,
) -> jstring {
    let mut read = |s: &JString| text(&mut env, s).unwrap_or_default();
    let (data, what, to) = (read(&data), read(&what), read(&to));
    give(&env, &door::play(&data, &what, &to))
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_SoundsCore_close(_: JNIEnv, _: JClass) {
    sounds::close();
}
