import os

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Huawei AppGallery / HarmonyOS / Android universal Tauri v2 build config
// Zero Google Play Services (GMS) dependencies so Pulso runs 100% natively on Huawei MatePad.
android {
    compileSdk = 35
    namespace = "com.pulsoaudio.live"

    defaultConfig {
        applicationId = "com.pulsoaudio.live"
        minSdk = 26 // Required for Oboe / AAudio low-latency USB-C multitrack output
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        ndk {
            abiFilters.addAll(listOf("arm64-v8a", "armeabi-v7a", "x86_64"))
        }

        externalNativeBuild {
            cmake {
                arguments.add("-DANDROID_STL=c++_shared")
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    // Keep native Rust/Oboe shared libraries uncompressed for low-latency startup
    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    // Note: Intentionally NO com.google.android.gms:* dependencies for HarmonyOS / AppGallery compatibility.
}
