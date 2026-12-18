package dev.gitective

import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.options.Configurable
import com.intellij.ui.components.JBTextField
import com.intellij.util.ui.FormBuilder

class Preferences : Configurable {
    companion object {
        private const val KEY = "gitective.inline.format"
        private const val DEFAULT = "\${author} · \${ago} · \${message}"
        fun format(): String = PropertiesComponent.getInstance().getValue(KEY, DEFAULT)
    }

    private val field = JBTextField(40)
    override fun getDisplayName() = "Gitective"
    override fun createComponent() = FormBuilder.createFormBuilder()
        .addLabeledComponent("Inline blame format:", field)
        .addComponent(com.intellij.ui.components.JBLabel("Fields: \${author}, \${ago}, \${agoOrDate}, \${date}, \${message}, \${sha}, \${authorEmail}"))
        .addComponentFillVertically(javax.swing.JPanel(), 0).panel
    override fun isModified() = field.text != format()
    override fun reset() { field.text = format() }
    override fun apply() {
        PropertiesComponent.getInstance().setValue(KEY, field.text.ifBlank { DEFAULT }, DEFAULT)
        reset()
    }
}
