package dev.gitective

internal fun arguments(command: String, file: String, line: Int?, dirty: Boolean) = buildList {
    add("gitective")
    add(command)
    if (dirty && line != null) add("--stdin")
    add("--")
    add(file)
    if (line != null) add(line.toString())
}
