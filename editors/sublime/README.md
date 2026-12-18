# Gitective for Sublime Text

Select a line in a tracked file. Open the command palette, type **Gitective**, then choose inline blame, a commit popup or a history panel. Moving the caret clears the annotation. Line queries include unsaved edits.

Requires Sublime Text 4 and Git on PATH. Extract the matching platform package into the Packages directory, preserving the Gitective folder. The bundled executable must stay unpacked.

Set `inline_format` in `Packages/User/Gitective.sublime-settings` to customize the annotation. Use `command` to select an existing Gitective executable. No default shortcuts or telemetry.
