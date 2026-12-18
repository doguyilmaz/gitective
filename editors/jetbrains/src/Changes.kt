package dev.gitective

import com.google.gson.JsonParser
import com.intellij.diff.DiffContentFactory
import com.intellij.diff.requests.SimpleDiffRequest
import com.intellij.openapi.editor.Document
import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.util.text.StringUtil

class Changes : Query() {
    override fun command() = "changes"

    fun request(project: Project, file: VirtualFile, document: Document, result: String): SimpleDiffRequest {
        val data = JsonParser.parseString(result).asJsonObject
        val before = data.getAsJsonObject("before")
        val after = data.get("after").takeUnless { it.isJsonNull }?.asJsonObject
        val factory = DiffContentFactory.getInstance()
        fun content(text: String) = factory.create(project, StringUtil.convertLineSeparators(text), file.fileType)
        return SimpleDiffRequest(
            "Gitective · " + file.name,
            content(before.get("text").asString),
            after?.let { content(it.get("text").asString) } ?: factory.create(project, document),
            before.get("label").asString,
            after?.get("label")?.asString ?: "Working tree"
        )
    }
}
