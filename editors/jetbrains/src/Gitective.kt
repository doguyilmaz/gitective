package dev.gitective

import com.intellij.ide.plugins.cl.PluginAwareClassLoader
import com.intellij.diff.DiffManager
import com.intellij.diff.requests.SimpleDiffRequest
import com.intellij.openapi.util.SystemInfo
import java.nio.file.Files
import com.intellij.execution.ExecutionException
import com.intellij.execution.configurations.GeneralCommandLine
import com.intellij.execution.process.CapturingProcessHandler
import com.intellij.ide.trustedProjects.TrustedProjects
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.components.JBTextArea
import java.io.IOException

class Blame : Query() { override fun command() = "blame" }
class Inspect : Query() { override fun command() = "inspect" }
class History : Query() { override fun command() = "history" }
class FileHistory : Query() { override fun command() = "history"; override fun usesLine() = false }

internal fun sendInput(process: CapturingProcessHandler, bytes: ByteArray?): Boolean = try {
    process.processInput.use { if (bytes != null) it.write(bytes) }
    true
} catch (_: IOException) {
    // The CLI may reject the query before reading stdin. Collect its diagnostic first.
    false
}

abstract class Query : DumbAwareAction() {
    abstract fun command(): String
    open fun usesLine() = true

    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(event: AnActionEvent) {
        val project = event.project
        event.presentation.isEnabledAndVisible = project != null &&
            event.getData(CommonDataKeys.EDITOR) != null &&
            event.getData(CommonDataKeys.VIRTUAL_FILE)?.isInLocalFileSystem == true &&
            TrustedProjects.isProjectTrusted(project)
    }

    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        if (!TrustedProjects.isProjectTrusted(project)) return
        val editor = event.getData(CommonDataKeys.EDITOR) ?: return
        val doc = editor.document
        val manager = FileDocumentManager.getInstance()
        val file = manager.getFile(doc) ?: return
        if (!file.isInLocalFileSystem) return
        val stamp = doc.modificationStamp
        val line = editor.caretModel.logicalPosition.line + 1
        val dirty = usesLine() && manager.isDocumentUnsaved(doc)
        val input = if (dirty) doc.immutableCharSequence else null
        val charset = if (dirty) file.charset else Charsets.UTF_8
        // IntelliJ normalizes document text to LF. Git compares the original bytes.
        val separator = if (dirty) file.detectedLineSeparator ?: manager.getLineSeparator(file, project) else "\n"
        val args = arguments(command(), file.path, if (usesLine()) line else null, dirty).toMutableList()
        if (this is Inline) {
            val template = Preferences.format() + "\n\${sha} · \${author} · \${date}\n\${message}"
            args.add(2, "--format=$template")
        }
        val plugin = (javaClass.classLoader as? PluginAwareClassLoader)?.pluginDescriptor ?: return
        val engine = plugin.pluginPath.resolve("bin").resolve(if (SystemInfo.isWindows) "gitective.exe" else "gitective")
        val title = "Gitective · " + event.presentation.text

        object : Task.Backgroundable(project, title, true) {
            private var result = ""
            private var success = false
            private var diff: SimpleDiffRequest? = null

            override fun run(indicator: ProgressIndicator) {
                if (input != null && input.length > 5 * 1024 * 1024) {
                    result = "Gitective skips unsaved buffers over 5 MiB."
                    return
                }
                val bytes = input?.toString()?.let {
                    (if (separator == "\n") it else it.replace("\n", separator)).toByteArray(charset)
                }
                if (bytes != null && bytes.size > 5 * 1024 * 1024) {
                    result = "Gitective skips unsaved buffers over 5 MiB."
                    return
                }
                if (Files.isDirectory(plugin.pluginPath)) {
                    if (!Files.isRegularFile(engine) || !Files.isExecutable(engine)) {
                        result = "The packaged Gitective executable is missing or cannot run."
                        return
                    }
                    args[0] = engine.toString()
                }
                val process = try {
                    CapturingProcessHandler(GeneralCommandLine(args).withCharset(Charsets.UTF_8))
                } catch (error: ExecutionException) {
                    result = "Cannot start Gitective. Check the CLI installation and platform."
                    return
                }
                try {
                    val sent = sendInput(process, bytes)
                    val output = process.runProcessWithProgressIndicator(indicator, 35000, true)
                    success = sent && !output.isTimeout && output.exitCode == 0
                    result = when {
                        output.isTimeout -> "Gitective timed out."
                        output.exitCode != 0 && output.stderr.isNotBlank() -> output.stderr.trim()
                        !sent -> "Could not pass the unsaved document to Gitective."
                        output.exitCode != 0 -> "Gitective could not run this query."
                        else -> output.stdout.trimEnd()
                    }
                    if (success && this@Query is Changes && !indicator.isCanceled && !project.isDisposed) {
                        diff = request(project, file, doc, result)
                    }
                } catch (error: com.google.gson.JsonParseException) {
                    result = "Gitective could not read the diff. Check the CLI version."
                }
            }

            override fun onSuccess() {
                if (project.isDisposed || !TrustedProjects.isProjectTrusted(project) || editor.isDisposed || !editor.component.isShowing ||
                    doc.modificationStamp != stamp || (usesLine() && editor.caretModel.logicalPosition.line + 1 != line)) return
                if (success) {
                    if (this@Query is Inline) return LineNote.show(editor, line - 1, result)
                    diff?.let { return DiffManager.getInstance().showDiff(project, it) }
                }
                val text = JBTextArea(result).apply {
                    isEditable = false
                    lineWrap = true
                    wrapStyleWord = true
                    rows = result.lines().size.coerceIn(3, 20)
                    columns = 64
                    caretPosition = 0
                }
                JBPopupFactory.getInstance().createComponentPopupBuilder(JBScrollPane(text), text)
                    .setTitle(title).setResizable(true).setMovable(true).setRequestFocus(true)
                    .createPopup().showInBestPositionFor(editor)
            }
        }.queue()
    }
}
