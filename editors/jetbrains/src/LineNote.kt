package dev.gitective

import com.intellij.codeInsight.hint.HintManager
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.editor.EditorCustomElementRenderer
import com.intellij.openapi.editor.Inlay
import com.intellij.openapi.editor.colors.EditorFontType
import com.intellij.openapi.editor.event.*
import com.intellij.openapi.editor.markup.TextAttributes
import com.intellij.openapi.util.Key
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBTextArea
import java.awt.Dimension
import java.awt.Graphics2D
import java.awt.geom.Rectangle2D

internal fun details(text: String) = JBTextArea(text).apply {
    isEditable = false
    isOpaque = false
    val column = getFontMetrics(font).charWidth('m')
    val width = minOf(preferredSize.width + column, 60 * column)
    lineWrap = true
    wrapStyleWord = true
    // Swing counts wrapped lines only once the width is set.
    setSize(width, Short.MAX_VALUE.toInt())
    preferredSize = Dimension(width, preferredSize.height)
}

internal class LineNote(private val text: String) : EditorCustomElementRenderer {
    companion object {
        private val current = Key.create<Inlay<*>>("gitective.note")
        fun show(editor: Editor, row: Int, result: String) {
            editor.getUserData(current)?.dispose()
            val offset = editor.document.getLineEndOffset(row)
            val note = editor.inlayModel.addAfterLineEndElement(
                offset, false, LineNote("  " + result.substringBefore('\n'))
            ) ?: return
            editor.putUserData(current, note)
            com.intellij.openapi.util.Disposer.register(note) {
                if (editor.getUserData(current) === note) editor.putUserData(current, null)
            }
            editor.caretModel.addCaretListener(object : CaretListener {
                override fun caretPositionChanged(event: CaretEvent) {
                    if (event.newPosition.line != row) note.dispose()
                }
            }, note)
            editor.document.addDocumentListener(object : DocumentListener {
                override fun documentChanged(event: DocumentEvent) { note.dispose() }
            }, note)
            editor.addEditorMouseMotionListener(object : EditorMouseMotionListener {
                private var over = false
                override fun mouseMoved(event: EditorMouseEvent) {
                    val entered = event.inlay === note
                    if (entered && !over) {
                        HintManager.getInstance().showInformationHint(editor, details(result.substringAfter('\n')))
                    }
                    over = entered
                }
            }, note)
        }
    }

    private fun font(inlay: Inlay<*>) = inlay.editor.colorsScheme.getFont(EditorFontType.PLAIN)
    override fun calcWidthInPixels(inlay: Inlay<*>) =
        inlay.editor.contentComponent.getFontMetrics(font(inlay)).stringWidth(text).coerceAtLeast(1)

    override fun paint(inlay: Inlay<*>, g: Graphics2D, target: Rectangle2D, attributes: TextAttributes) {
        g.font = font(inlay)
        g.color = JBColor.GRAY
        g.drawString(text, target.x.toFloat(), target.y.toFloat() + inlay.editor.ascent)
    }
}
