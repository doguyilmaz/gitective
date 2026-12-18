import groovy.json.JsonSlurper
import org.jetbrains.intellij.platform.gradle.tasks.PrepareSandboxTask

plugins {
    kotlin("jvm") version "2.3.21"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

val root = projectDir.resolve("../..")
val sdk = providers.environmentVariable("IDEA_HOME").get()
val engine = root.resolve("dist/bin/" + if (System.getProperty("os.name").startsWith("Windows")) "gitective.exe" else "gitective")
version = (JsonSlurper().parse(root.resolve("package.json")) as Map<*, *>)["version"].toString()

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        local(sdk)
        pluginVerifier()
    }
}

kotlin {
    jvmToolchain(21)
    sourceSets.main { kotlin.srcDir("src") }
}

sourceSets.main { resources.srcDir("resources") }

intellijPlatform {
    pluginConfiguration {
        version = project.version.toString()
        ideaVersion { sinceBuild = "261" }
    }
    signing {
        certificateChainFile.set(layout.file(providers.environmentVariable("GITECTIVE_CERTIFICATE_CHAIN").map { file(it) }))
        privateKeyFile.set(layout.file(providers.environmentVariable("GITECTIVE_PRIVATE_KEY").map { file(it) }))
        password.set(providers.environmentVariable("GITECTIVE_PRIVATE_KEY_PASSWORD"))
    }
    pluginVerification {
        ides { local(sdk) }
    }
}

tasks.verifyPluginSignature {
    mustRunAfter(tasks.signPlugin)
}

tasks.buildPlugin {
    filesMatching("**/bin/gitective") { permissions { unix("755") } }
}

tasks.processResources {
    from(root.resolve("media/icon.svg")) {
        into("META-INF")
        rename { "pluginIcon.svg" }
    }
}

tasks.withType<PrepareSandboxTask>().configureEach {
    doFirst { check(engine.isFile) { "Run bun run build:standalone first." } }
    from(engine) {
        into("gitective/bin")
        filePermissions { unix("755") }
    }
}
