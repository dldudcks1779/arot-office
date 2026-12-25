plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

// Whether store builds have voice notes yet. Debug builds always do. The same file decides in
// ../build.rs whether the two libraries are built.
val voiceReleased = Regex("\"released\"\\s*:\\s*true")
    .containsMatchIn(file("../../../../voice-release.json").readText())

android {
    namespace = "com.ieumoffice.mobile.plugin"
    compileSdk = 36

    defaultConfig {
        minSdk = 26
        consumerProguardFiles("consumer-rules.pro")
    }

    buildFeatures {
        // The app and the recorder in its own process talk through it.
        aidl = true
    }

    sourceSets {
        // The recorder's library and the one that writes down, built by ../build.rs.
        getByName("main").jniLibs.directories.add("../voice/jniLibs")
        getByName("main").jniLibs.directories.add("../hear/jniLibs")
        // The microphone permission and the two services exist only in builds with voice notes.
        getByName("debug").manifest.srcFile("src/voice/AndroidManifest.xml")
        if (voiceReleased) {
            getByName("release").manifest.srcFile("src/voice/AndroidManifest.xml")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    val cameraxVersion = "1.4.2"
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.camera:camera-core:$cameraxVersion")
    implementation("androidx.camera:camera-camera2:$cameraxVersion")
    implementation("androidx.camera:camera-lifecycle:$cameraxVersion")
    implementation("androidx.camera:camera-view:$cameraxVersion")
    implementation("com.google.android.play:app-update:2.1.0")
    implementation("com.google.android.gms:play-services-mlkit-document-scanner:16.0.0")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition-korean:16.0.2")
    implementation(project(":tauri-android"))
}
