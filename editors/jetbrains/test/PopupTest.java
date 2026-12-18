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
    public void testEditorActions() {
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
