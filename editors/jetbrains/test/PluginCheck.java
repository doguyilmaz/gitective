import com.intellij.execution.configurations.GeneralCommandLine;
import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.util.SVGLoader;
import dev.gitective.ArgumentsKt;
import dev.gitective.GitectiveKt;
import dev.gitective.Query;
import java.nio.charset.StandardCharsets;
import java.util.jar.JarFile;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;

class PluginCheck {
    public static void main(String[] args) {
        // The IDE process handler keeps its executor alive after a standalone test.
        try (var jar = new JarFile(args[0])) {
            var rejected = new CapturingProcessHandler(
                new GeneralCommandLine("gitective", "blame", "--stdin", "--", args[1], "0"));
            boolean sent = GitectiveKt.sendInput(rejected, new byte[3 * 1024 * 1024]);
            var failure = rejected.runProcess(35000);
            if (sent || failure.getExitCode() != 1 || !failure.getStderr().contains("positive line number"))
                throw new AssertionError("Lost early CLI diagnostic: " + failure.getStderr());
            var logo = jar.getJarEntry("META-INF/pluginIcon.svg");
            if (logo == null) throw new AssertionError("Missing plugin logo");
            for (int scale : new int[]{1, 2}) {
                try (var stream = jar.getInputStream(logo)) {
                    var icon = SVGLoader.load(stream, (float) scale);
                    if (icon.getWidth(null) != 40 * scale || icon.getHeight(null) != 40 * scale)
                        throw new AssertionError("Incorrect plugin logo size at scale " + scale);
                }
            }
            var xml = jar.getInputStream(jar.getJarEntry("META-INF/plugin.xml"));
            var descriptor = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(xml);
            var actions = descriptor.getElementsByTagName("action");
            if (actions.getLength() != 6) throw new AssertionError("Missing plugin actions");
            for (int i = 0; i < actions.getLength(); i++) {
                var action = (Element) actions.item(i);
                var type = Class.forName(action.getAttribute("class")).asSubclass(Query.class);
                var query = type.getConstructor().newInstance();
                check(query, args[1], false);
                check(query, args[1], true);
                System.out.println(action.getAttribute("id") + " passed with saved and edited text");
            }
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.exit(0);
    }

    private static void check(Query query, String file, boolean dirty) throws Exception {
        Integer line = query.usesLine() ? (dirty ? 3 : 2) : null;
        var args = ArgumentsKt.arguments(query.command(), file, line, dirty);
        var command = new GeneralCommandLine(args).withCharset(StandardCharsets.UTF_8);
        var handler = new CapturingProcessHandler(command);
        var input = dirty && query.usesLine()
            ? "inserted\nfirst\nsecond\nthird\n".getBytes(StandardCharsets.UTF_8) : null;
        if (!GitectiveKt.sendInput(handler, input)) throw new AssertionError("Could not send input");
        var result = handler.runProcess(35000);
        if (query.command().equals("changes")) {
            if (result.getExitCode() != 0 || !result.getStdout().contains("\"before\"")
                || !result.getStdout().contains("old\\nsecond")) throw new AssertionError(result.getStdout());
            return;
        }
        if (result.getExitCode() != 0 || !result.getStdout().contains("initial") ||
            result.getStdout().contains("latest") == query.usesLine()) {
            throw new AssertionError(result.getStderr() + result.getStdout());
        }
    }
}
