import com.intellij.openapi.actionSystem.ActionManager;
import com.intellij.openapi.command.WriteCommandAction;
import com.intellij.openapi.ui.popup.JBPopupFactory;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.openapi.vfs.newvfs.impl.VfsRootAccess;
import com.intellij.testFramework.PlatformTestUtil;
import com.intellij.testFramework.fixtures.BasePlatformTestCase;
import com.intellij.util.ui.UIUtil;
import java.nio.file.Path;
import javax.swing.JFrame;
import javax.swing.JTextArea;

public class PopupTest extends BasePlatformTestCase {
    public void testEditorActions() throws Exception {
        var file = Path.of(System.getProperty("test.fixture"));
        VfsRootAccess.allowRootAccess(getTestRootDisposable(), file.getParent().toString());
        var virtualFile = LocalFileSystem.getInstance().refreshAndFindFileByNioFile(file);
        assertNotNull(virtualFile);
        myFixture.openFileInEditor(virtualFile);
        var editor = myFixture.getEditor();
        var frame = new JFrame("Gitective integration test");
        try {
            frame.add(editor.getComponent());
            frame.setSize(720, 420);
            frame.setVisible(true);
            assertNotNull(ActionManager.getInstance().getAction("Gitective.Menu"));
            var changes = ActionManager.getInstance().getAction("Gitective.Changes");
            assertNotNull(changes);
            var request = changes.getClass().getMethod("request", com.intellij.openapi.project.Project.class,
                com.intellij.openapi.vfs.VirtualFile.class, com.intellij.openapi.editor.Document.class, String.class);
            var diff = (com.intellij.diff.requests.SimpleDiffRequest) request.invoke(changes,
                getProject(), virtualFile, editor.getDocument(),
                "{\"before\":{\"label\":\"previous\",\"text\":\"old\\r\\n\"},\"after\":null}");
            assertEquals("old\n", ((com.intellij.diff.contents.DocumentContent)diff.getContents().get(0)).getDocument().getText());
            assertSame(editor.getDocument(), ((com.intellij.diff.contents.DocumentContent)diff.getContents().get(1)).getDocument());
            var inline = ActionManager.getInstance().getAction("Gitective.Inline");
            assertNotNull(inline);
            assertTrue(myFixture.testAction(inline).isEnabledAndVisible());
            var inlays = editor.getInlayModel();
            for (int i = 0; i < 120 && inlays.getAfterLineEndElementsForLogicalLine(0).isEmpty(); i++) {
                PlatformTestUtil.waitForAlarm(50);
            }
            assertEquals(1, inlays.getAfterLineEndElementsForLogicalLine(0).size());
            editor.getCaretModel().moveToOffset(editor.getDocument().getLineStartOffset(1));
            assertTrue(inlays.getAfterLineEndElementsForLogicalLine(0).isEmpty());
            var details = inline.getClass().getClassLoader().loadClass("dev.gitective.LineNoteKt")
                .getDeclaredMethod("details", String.class);
            details.setAccessible(true);
            var header = "0123456 · Sample Author · Dec 22, 2026 at 5:43 AM\n";
            checkFits((JTextArea) details.invoke(null, header + "Short subject"));
            checkFits((JTextArea) details.invoke(null, header + "A long subject that wraps ".repeat(8)));
            editor.getCaretModel().moveToOffset(0);
            checkPopup(frame, "Blame", "crlf");
            checkPopup(frame, "Inspect", "crlf");
            checkPopup(frame, "History", "initial");
            checkPopup(frame, "FileHistory", "crlf");

            WriteCommandAction.runWriteCommandAction(getProject(),
                () -> editor.getDocument().insertString(0, "unsaved\n"));
            editor.getCaretModel().moveToOffset(0);
            checkPopup(frame, "Blame", "Uncommitted changes");
            editor.getCaretModel().moveToOffset(editor.getDocument().getLineStartOffset(1));
            checkPopup(frame, "Inspect", "crlf");
        } finally {
            frame.dispose();
        }
    }

    private void checkFits(JTextArea text) {
        var size = text.getPreferredSize();
        text.setSize(size.width, Short.MAX_VALUE);
        var needed = text.getUI().getPreferredSize(text).height;
        assertTrue("Hover card is " + size.height + " px high and needs " + needed, size.height >= needed);
    }

    private void checkPopup(JFrame frame, String id, String expected) {
        var action = ActionManager.getInstance().getAction("Gitective." + id);
        assertNotNull(id, action);
        assertTrue(id, myFixture.testAction(action).isEnabledAndVisible());
        var factory = JBPopupFactory.getInstance();
        for (int i = 0; i < 100; i++) {
            PlatformTestUtil.waitForAlarm(50);
            for (var popup : factory.getChildPopups(frame)) {
                var text = UIUtil.findComponentOfType(popup.getContent(), JTextArea.class);
                if (text == null || !text.isShowing()) continue;
                try {
                    assertFalse(id, text.isEditable());
                    assertTrue(id + " expected " + expected, text.getText().contains(expected));
                } finally {
                    popup.cancel();
                }
                return;
            }
        }
        fail("No popup for " + id);
    }
}
