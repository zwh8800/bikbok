plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.bikbok.tv"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.bikbok.tv"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }

    kotlinOptions {
        jvmTarget = "1.8"
    }
}

// Copy bikbok extension JS/CSS from project root into assets at build time
val copyBikbokAssets = tasks.register<Copy>("copyBikbokAssets") {
    val rootDir = rootProject.projectDir.parentFile // points to repo root (bikbok/)

    from(rootDir.resolve("modules/state.js"))
    from(rootDir.resolve("modules/extract.js"))
    from(rootDir.resolve("modules/player.js"))
    from(rootDir.resolve("modules/ui.js"))
    from(rootDir.resolve("modules/input.js"))
    from(rootDir.resolve("content.js"))
    from(rootDir.resolve("content.css"))

    into(layout.projectDirectory.dir("src/main/assets/inject"))
}

tasks.named("preBuild") {
    dependsOn(copyBikbokAssets)
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.leanback:leanback:1.0.0")
    implementation("androidx.webkit:webkit:1.9.0")
}
