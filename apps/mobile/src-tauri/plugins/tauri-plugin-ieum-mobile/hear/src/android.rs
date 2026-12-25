//! What Kotlin's `HearCore` calls.

use std::ptr;
use std::time::Duration;

use jni::JNIEnv;
use jni::objects::{JClass, JString};
use jni::sys::{jboolean, jint, jlong, jstring};

use crate::door;

fn text(env: &mut JNIEnv, s: &JString) -> String {
    env.get_string(s).map(Into::into).unwrap_or_default()
}

fn give(env: &JNIEnv, s: &str) -> jstring {
    env.new_string(s).map_or(ptr::null_mut(), |s| s.into_raw())
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_open(
    mut env: JNIEnv,
    _: JClass,
    voice: JString,
) {
    door::open(&text(&mut env, &voice));
}

/// Null when the note is in the line, or the word that says why not.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_hear(
    mut env: JNIEnv,
    _: JClass,
    job: JString,
) -> jstring {
    let job = text(&mut env, &job);
    door::hear(&job).map_or(ptr::null_mut(), |why| give(&env, why))
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_stop(
    mut env: JNIEnv,
    _: JClass,
    session: JString,
    why: JString,
) {
    let (session, why) = (text(&mut env, &session), text(&mut env, &why));
    door::stop(&session, &why);
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_rest(
    mut env: JNIEnv,
    _: JClass,
    how: JString,
) {
    door::rest(&text(&mut env, &how));
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_next(
    env: JNIEnv,
    _: JClass,
    wait_ms: jlong,
) -> jstring {
    give(
        &env,
        &door::next(Duration::from_millis(wait_ms.unsigned_abs())),
    )
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_now(
    env: JNIEnv,
    _: JClass,
) -> jstring {
    give(&env, &door::now())
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_accept(
    mut env: JNIEnv,
    _: JClass,
    file: JString,
    went_on: jboolean,
) -> jint {
    door::accept(&text(&mut env, &file), went_on != 0) as jint
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_fetchBegins(
    _: JNIEnv,
    _: JClass,
) {
    door::fetch_begins();
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_removeModels(
    _: JNIEnv,
    _: JClass,
) -> jboolean {
    door::remove_models().into()
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_HearCore_canHear(
    _: JNIEnv,
    _: JClass,
) -> jboolean {
    door::can_hear().into()
}
