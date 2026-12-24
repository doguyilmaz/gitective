import groovy.json.JsonSlurper
import org.jetbrains.intellij.platform.gradle.IntelliJPlatformType
import org.jetbrains.intellij.platform.gradle.tasks.BuildPluginTask
import org.jetbrains.intellij.platform.gradle.tasks.PrepareSandboxTask
import org.jetbrains.intellij.platform.gradle.tasks.VerifyPluginTask

plugins {
    kotlin("jvm") version "2.3.21"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

val root = projectDir.resolve("../..")
val sdk = providers.environmentVariable("IDEA_HOME").orNull?.takeIf { it.isNotBlank() }
val ideaVersion = "2026.1.3"
val nativeDir = providers.gradleProperty("nativeDir").orNull?.let { file(it) }
val engine = root.resolve("dist/bin/" + if (System.getProperty("os.name").startsWith("Windows")) "gitective.exe" else "gitective")
val manifest = JsonSlurper().parse(root.resolve("package.json")) as Map<*, *>
version = manifest["version"].toString()
val publisher = manifest["publisher"].toString()
val vendorName = providers.environmentVariable("GITECTIVE_VENDOR_NAME").orNull
    ?.trim()?.takeIf { it.isNotEmpty() } ?: publisher

val changes = root.resolve("CHANGELOG.md").readLines()
    .dropWhile { it != "## $version" }.drop(1).takeWhile { !it.startsWith("## ") }
    .joinToString("\n").trim().removePrefix("- ").split("\n- ")
    .map { it.replace("&", "&amp;").replace("<", "&lt;").replace(Regex("`([^`]+)`"), "<code>$1</code>") }
    .joinToString("", "<ul>", "</ul>") { "<li>$it</li>" }

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        if (sdk != null) local(sdk) else intellijIdea(ideaVersion)
        pluginVerifier()
    }
}

kotlin {
    jvmToolchain(21)
    sourceSets.main { kotlin.srcDir("src") }
}

sourceSets.main { resources.srcDir("resources") }

intellijPlatform {
    if (nativeDir != null) {
        nativeVariants {
            enabled.set(true)
            mac.arm64.from(nativeDir.resolve("darwin-arm64"))
            mac.x86_64.from(nativeDir.resolve("darwin-x64"))
            linux.arm64.from(nativeDir.resolve("linux-arm64"))
            linux.x86_64.from(nativeDir.resolve("linux-x64"))
            windows.x86_64.from(nativeDir.resolve("windows-x64"))
        }
    }
    pluginConfiguration {
        version = project.version.toString()
        id = "com.$publisher.gitective"
        changeNotes = changes
        vendor {
            name = vendorName
            url = "https://$publisher.com"
        }
        ideaVersion { sinceBuild = "261" }
    }
    signing {
        certificateChainFile.set(layout.file(providers.environmentVariable("GITECTIVE_CERTIFICATE_CHAIN").map { file(it) }))
        privateKeyFile.set(layout.file(providers.environmentVariable("GITECTIVE_PRIVATE_KEY").map { file(it) }))
        password.set(providers.environmentVariable("GITECTIVE_PRIVATE_KEY_PASSWORD"))
    }
    pluginVerification {
        failureLevel.set(listOf(
            VerifyPluginTask.FailureLevel.COMPATIBILITY_PROBLEMS,
            VerifyPluginTask.FailureLevel.INTERNAL_API_USAGES,
            VerifyPluginTask.FailureLevel.OVERRIDE_ONLY_API_USAGES,
            VerifyPluginTask.FailureLevel.MISSING_DEPENDENCIES,
        ))
        ides {
            if (sdk != null) local(sdk) else create(IntelliJPlatformType.IntellijIdea, ideaVersion)
        }
    }
}

// An upload must verify the exact ZIP selected for that Marketplace update.
providers.gradleProperty("verifyArchive").orNull?.let { path ->
    val archive = file(path)
    val validateTarget by tasks.registering(Exec::class) {
        val python = if (System.getProperty("os.name").startsWith("Windows")) "python" else "python3"
        commandLine(python, "-B", root.resolve("scripts/release.py"), "verify-plugin", archive)
    }
    tasks.verifyPlugin {
        dependsOn(validateTarget)
        archiveFile.set(archive)
        // The verifier IDE can be on another platform. Check these constraints against the binary instead.
        freeArgs.add("-ignore-os-arch")
    }
}

tasks.verifyPluginSignature {
    mustRunAfter(tasks.signPlugin)
}

// The Gradle plugin also registers an empty ZIP for unconfigured platforms.
tasks.named("buildPluginVariants_windows_arm64") { enabled = false }

tasks.withType<BuildPluginTask>().configureEach {
    filesMatching("**/bin/gitective") { permissions { unix("755") } }
}

tasks.processResources {
    from(root.resolve("media/icon.svg")) {
        into("META-INF")
        rename { "pluginIcon.svg" }
    }
}

tasks.withType<PrepareSandboxTask>().configureEach {
    if (nativeDir != null) return@configureEach
    doFirst { check(engine.isFile) { "Run bun run build:standalone first." } }
    from(engine) {
        into("gitective/bin")
        filePermissions { unix("755") }
    }
}
