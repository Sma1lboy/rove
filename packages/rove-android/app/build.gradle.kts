import java.net.URI
import java.security.MessageDigest

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("app.cash.paparazzi")
}
// Release signing comes from the environment or Gradle properties, never from the checkout (docs/ANDROID.md).
fun signingValue(name: String): String? =
    (findProperty(name) as String?)?.takeIf { it.isNotBlank() } ?: System.getenv(name)?.takeIf { it.isNotBlank() }
val releaseKeystore = signingValue("ROVE_ANDROID_KEYSTORE")

android {
    namespace = "run.rove.mobile"
    compileSdk = 36
    defaultConfig {
        applicationId = "run.rove.mobile"
        minSdk = 26
        targetSdk = 36
        versionCode = property("rove.versionCode").toString().toInt()
        versionName = property("rove.versionName").toString()
    }
    signingConfigs {
        if (releaseKeystore != null) create("release") {
            storeFile = file(releaseKeystore)
            storePassword = signingValue("ROVE_ANDROID_KEYSTORE_PASSWORD")
            keyAlias = signingValue("ROVE_ANDROID_KEY_ALIAS")
            keyPassword = signingValue("ROVE_ANDROID_KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            if (releaseKeystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/demo"))
    sourceSets["test"].resources.srcDir("../../rove-ios/Sources/RoveMobile/Demo")
    testOptions.unitTests.isIncludeAndroidResources = true
}
val copyDemo by tasks.registering(Copy::class) {
    from("../../rove-ios/Sources/RoveMobile/Demo/demo-fixture.json")
    into(layout.buildDirectory.dir("generated/demo"))
}
tasks.named("preBuild") { dependsOn(copyDemo) }
// Settings → about shows the same policy Play Console links to; bundled so it reads offline and in demo mode.
val copyPrivacy by tasks.registering(Copy::class) {
    from("../../../docs/PRIVACY.md")
    into(layout.buildDirectory.dir("generated/privacy/docs"))
}
android.sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/privacy"))
tasks.named("preBuild") { dependsOn(copyPrivacy) }
dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.glance:glance-appwidget:1.1.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}
val copyTerminal by tasks.registering(Copy::class) {
    from("../web/node_modules/@xterm/xterm/lib/xterm.js")
    from("../web/node_modules/@xterm/xterm/css/xterm.css")
    from("../web/node_modules/@xterm/addon-fit/lib/addon-fit.js")
    into(layout.buildDirectory.dir("generated/terminal/terminal"))
    doFirst {
        check(file("../web/node_modules/@xterm/xterm/lib/xterm.js").exists()) { "Run npm ci --prefix web first" }
    }
}
android.sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/terminal"))
tasks.named("preBuild") { dependsOn(copyTerminal) }

val copyTerminalLicenses by tasks.registering(Copy::class) {
    from("../web/node_modules/@xterm/xterm/LICENSE") { rename { "xterm.txt" } }
    from("../web/node_modules/@xterm/addon-fit/LICENSE") { rename { "addon-fit.txt" } }
    into(layout.buildDirectory.dir("generated/terminal/terminal/licenses"))
}
tasks.named("preBuild") { dependsOn(copyTerminalLicenses) }

val prepareSearchSnapshot by tasks.registering {
    val baseline = layout.projectDirectory.file("src/test/snapshots/images/run.rove.mobile_ScreenshotsTest_searchHits.png")
    val checksum = "9edddbb8f1a4cc47072d1c58c8f84ea1c925b1a86d3ee7d6b467692460f05e83"
    inputs.property("sha256", checksum)
    outputs.file(baseline)
    doLast {
        val bytes = URI("https://raw.githubusercontent.com/Sma1lboy/rove/7d5e833912636ffe08d0b95ef4098d6957d6aa90/packages/rove-android/app/src/test/snapshots/images/run.rove.mobile_ScreenshotsTest_searchHits.png").toURL().openConnection().apply {
            connectTimeout = 30_000
            readTimeout = 30_000
        }.getInputStream().use { it.readBytes() }
        val actual = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        check(actual == checksum) { "Search screenshot checksum mismatch: $actual" }
        baseline.asFile.apply { parentFile.mkdirs(); writeBytes(bytes) }
    }
}
tasks.withType<Test>().configureEach { dependsOn(prepareSearchSnapshot) }
