import java.security.KeyStore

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
    buildFeatures { buildConfig = true }
    defaultConfig {
        applicationId = "nexus.omnium.quest"
        minSdk = 34
        targetSdk = 34
        versionCode = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()?.plus(1000) ?: 39
        versionName = "0.39"
        val siteUrl = System.getenv("QUEST_SITE_URL") ?: "https://omnium.nexus/"
        val updateUrl = System.getenv("QUEST_UPDATE_URL") ?: "https://quest.omnia-web-bae.pages.dev/"
        require(siteUrl == "https://omnium.nexus/" || Regex("https://pr-[1-9][0-9]*[.]omnia-web-bae[.]pages[.]dev/").matches(siteUrl))
        require(updateUrl == "https://quest.omnia-web-bae.pages.dev/" || Regex("https://quest-pr-[1-9][0-9]*[.]omnia-web-bae[.]pages[.]dev/").matches(updateUrl))
        buildConfigField("String", "OMNIUM_SITE_URL", "\"$siteUrl\"")
        buildConfigField("String", "OMNIUM_UPDATE_URL", "\"$updateUrl\"")
        ndk { abiFilters += "arm64-v8a" }
    }
    // A user-held PKCS12 key (in CI secrets) allows Android to install updates in place.
    val permanentKey = System.getenv("QUEST_KEYSTORE")?.takeIf { it.isNotBlank() }
    // Never let a locally generated debug certificate claim the permanent package ID.
    if (permanentKey.isNullOrBlank()) {
        buildTypes.getByName("debug") { applicationIdSuffix = ".local" }
    }
    permanentKey?.let { keyPath ->
        val password = requireNotNull(System.getenv("QUEST_SIGNING_PASSWORD"))
        val signingFile = file(keyPath)
        val store = KeyStore.getInstance("PKCS12")
        signingFile.inputStream().use { store.load(it, password.toCharArray()) }
        val alias = store.aliases().toList().single { store.isKeyEntry(it) }
        signingConfigs.getByName("debug") {
            storeType = "PKCS12"
            storeFile = signingFile
            storePassword = password
            keyAlias = alias
            keyPassword = password
        }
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
