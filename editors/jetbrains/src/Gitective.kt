package dev.gitective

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
        // IntelliJ normalizes document text to LF. Git compares the original bytes.
        val separator = if (dirty) file.detectedLineSeparator ?: manager.getLineSeparator(file, project) else "\n"
        val args = arguments(command(), file.path, if (usesLine()) line else null, dirty)
        val title = "Gitective · " + event.presentation.text

        object : Task.Backgroundable(project, title, true) {
            private var result = ""

            override fun run(indicator: ProgressIndicator) {
                if (input != null && input.length > 5 * 1024 * 1024) {
                    result = "Gitective skips unsaved buffers over 5 MiB."
                    return
                }
                val bytes = input?.toString()?.let {
                    (if (separator == "\n") it else it.replace("\n", separator)).toByteArray()
                }
                if (bytes != null && bytes.size > 5 * 1024 * 1024) {
                    result = "Gitective skips unsaved buffers over 5 MiB."
                    return
                }
                val process = try {
                    CapturingProcessHandler(GeneralCommandLine(args).withCharset(Charsets.UTF_8))
                } catch (error: ExecutionException) {
                    result = "Cannot start Gitective. Check that gitective and Node.js are on the IDE's PATH."
                    return
                }
                try {
                    process.processInput.use { if (bytes != null) it.write(bytes) }
                    val output = process.runProcessWithProgressIndicator(indicator, 35000, true)
                    result = when {
                        output.isTimeout -> "Gitective timed out."
                        output.exitCode != 0 -> output.stderr.trim().ifBlank { "Gitective could not run this query." }
                        else -> output.stdout.trimEnd()
                    }
                } catch (error: IOException) {
                    process.destroyProcess()
                    result = "Could not pass the unsaved document to Gitective."
                }
            }

            override fun onSuccess() {
                if (project.isDisposed || editor.isDisposed || !editor.component.isShowing ||
                    doc.modificationStamp != stamp || (usesLine() && editor.caretModel.logicalPosition.line + 1 != line)) return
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
