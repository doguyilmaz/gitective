-- Run with nvim --headless -u NONE -l editors/neovim/test.lua after building the CLI.
local api = vim.api
local dir = vim.fn.tempname()
vim.fn.mkdir(dir, "p")
local function git(...)
  local result = vim.system(vim.list_extend({ "git", "-C", dir }, { ... }), {
    env = { GIT_CONFIG_GLOBAL = "/dev/null", GIT_CONFIG_SYSTEM = "/dev/null" },
  }):wait()
  assert(result.code == 0, result.stderr)
end

local function check()
  vim.opt.runtimepath:prepend(vim.env.GITECTIVE_NVIM_DIR or vim.fn.getcwd() .. "/editors/neovim")
  vim.cmd("runtime plugin/gitective.lua")
  if not vim.env.GITECTIVE_NVIM_DIR then
    vim.g.gitective_command = { "node", vim.fn.getcwd() .. "/dist/gitective" }
  end
  local plugin = require("gitective")
  assert(not pcall(plugin.setup, { command = {} }))
  assert(not pcall(plugin.setup, { border = "wrong" }))
  vim.g.gitective_inline_format = "owner ${author} ${message}"
  git("init", "-q", "-b", "main")
  git("config", "user.name", "Test Author")
  git("config", "user.email", "test@example.com")
  local file = dir .. "/example file.txt"
  vim.fn.writefile({ "first", "second" }, file)
  git("add", ".")
  git("commit", "-qm", "sample")
  vim.cmd.edit(vim.fn.fnameescape(file))
  local original = api.nvim_get_current_win()
  local function marks()
    local ns = api.nvim_get_namespaces().gitective
    return api.nvim_buf_get_extmarks(0, ns, 0, -1, { details = true })
  end
  vim.cmd.GitectiveInline()
  assert(vim.wait(5000, function() return #marks() == 1 end))
  assert(marks()[1][4].virt_text[1][1]:find("owner You sample", 1, true))
  api.nvim_win_set_cursor(0, { 2, 0 })
  vim.cmd("doautocmd CursorMoved")
  assert(#marks() == 0)
  plugin.setup({ inline_format = "by ${author}", highlight = "Identifier", border = "single" })
  vim.cmd.GitectiveInline()
  assert(vim.wait(5000, function() return #marks() == 1 end))
  local part = marks()[1][4].virt_text[1]
  assert(part[1] == "  by You" and part[2] == "Identifier")
  local function popup(name, expected)
    vim.cmd("Gitective" .. name)
    assert(vim.wait(5000, function() return api.nvim_get_current_win() ~= original end), name)
    local lines = table.concat(api.nvim_buf_get_lines(0, 0, -1, false), "\n")
    assert(lines:find(expected, 1, true), lines)
    api.nvim_win_close(0, true)
  end
  popup("Blame", "sample")
  popup("Inspect", "sample")
  popup("FileHistory", "sample")
  api.nvim_buf_set_lines(0, 0, 0, false, { "unsaved" })
  api.nvim_win_set_cursor(0, { 1, 0 })
  popup("Blame", "Uncommitted changes")
  api.nvim_win_set_cursor(0, { 3, 0 })
  popup("History", "sample")
  vim.cmd.GitectiveInline()
  api.nvim_win_set_cursor(0, { 2, 0 })
  vim.cmd("doautocmd CursorMoved")
  vim.wait(300)
  assert(#marks() == 0)
  assert(vim.fn.readfile(file)[1] == "first")

  local latin = dir .. "/latin1.txt"
  vim.fn.writefile({ "caf\233", "same" }, latin)
  git("add", "latin1.txt")
  git("commit", "-qm", "latin1")
  vim.cmd("edit! ++enc=latin1 " .. vim.fn.fnameescape(latin))
  assert(api.nvim_get_current_line() == "café")
  api.nvim_buf_set_lines(0, 1, 2, false, { "edited" })
  api.nvim_win_set_cursor(0, { 1, 0 })
  popup("Blame", "latin1")
end

local ok, err = pcall(check)
vim.fn.delete(dir, "rf")
assert(ok, err)
print("Gitective Neovim checks passed")
