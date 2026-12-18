-- Test a generated checkout using the local archive instead of the network.
local api = vim.api
local system = vim.system
local archive = assert(vim.env.GITECTIVE_TEST_ARCHIVE)
local corrupt = true
local downloads = 0
vim.system = function(args, opts, callback)
  if args[1] ~= "curl" then return system(args, opts, callback) end
  downloads = downloads + 1
  assert(vim.endswith(args[#args], "/" .. vim.fn.fnamemodify(archive, ":t")))
  local path = args[#args - 1]
  if corrupt then vim.fn.writefile({ "broken" }, path)
  else assert(vim.uv.fs_copyfile(archive, path)) end
  return { wait = function() return { code = 0, stdout = "" } end }
end
assert(vim.env.XDG_DATA_HOME, "Use an isolated data directory")
vim.opt.runtimepath:prepend(assert(vim.env.GITECTIVE_NVIM_DIR))
vim.cmd("runtime plugin/gitective.lua")
assert(downloads == 0 and vim.g.gitective_command == nil)
local ok, err = pcall(api.nvim_command, "GitectiveInstall")
assert(not ok and tostring(err):find("checksum mismatch"), tostring(err))
assert(vim.g.gitective_command == nil)
corrupt = false
vim.cmd.GitectiveInstall()
assert(vim.fn.executable(vim.g.gitective_command) == 1)
vim.cmd.GitectiveInstall()
assert(downloads == 2)
print("Gitective verified install checks passed")
