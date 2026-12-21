// Meta's Gradle plugin brings its own compiler onto the shared build classpath.
// Align it with KGP to avoid binary-incompatible compiler argument classes.
buildscript {
    configurations.named("classpath") {
        resolutionStrategy.force("org.jetbrains.kotlin:kotlin-compiler-embeddable:2.2.21")
    }
}
plugins {
    id("com.android.application") version "8.11.1"
    id("org.jetbrains.kotlin.android") version "2.2.21"
    id("com.meta.spatial.plugin") version "0.15.0"
}
android {
    namespace = "nexus.omnium.questprobe"
    compileSdk = 34
    defaultConfig {
        applicationId = "nexus.omnium.questprobe"
        minSdk = 34
        targetSdk = 34
        versionCode = 2
        versionName = "0.2"
        ndk { abiFilters += "arm64-v8a" }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { resources.excludes.add("META-INF/LICENSE") }
}
dependencies {
    implementation("com.meta.spatial:meta-spatial-sdk:0.15.0")
    implementation("com.meta.spatial:meta-spatial-sdk-toolkit:0.15.0")
    implementation("com.meta.spatial:meta-spatial-sdk-vr:0.15.0")
    implementation("com.meta.spatial:meta-spatial-sdk-isdk:0.15.0")
}
spatial { allowUsageDataCollection.set(false) }
