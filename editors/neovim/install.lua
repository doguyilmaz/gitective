-- The distribution build supplies the release URL and verified archive hashes.
local M = {}
local uv = vim.uv
local os_name = ({ Darwin = "darwin", Linux = "linux", Windows_NT = "windows" })[uv.os_uname().sysname]
local arch = ({ x86_64 = "x64", AMD64 = "x64", arm64 = "arm64", aarch64 = "arm64" })[uv.os_uname().machine]
local target = (os_name or "") .. "-" .. (arch or "")
local windows = os_name == "windows"
local binary = windows and "gitective.exe" or "gitective"
local dir = vim.fn.stdpath("data") .. "/gitective/" .. version .. "/" .. target
local installed = dir .. "/" .. binary

local function run(args)
  local result = vim.system(args, { text = true, timeout = 120000 }):wait()
  assert(result.code == 0, args[1] .. " failed: " .. vim.trim(result.stderr or ""))
  return result.stdout
end

local function activate()
  if hashes[target] and vim.fn.executable(installed) == 1 then
    if vim.g.gitective_command == nil then vim.g.gitective_command = installed end
    return true
  end
end

function M.install()
  assert(hashes[target], "Unsupported Gitective platform. Configure gitective_command manually.")
  if activate() then return end
  vim.fn.mkdir(dir, "p")
  local temp = assert(uv.fs_mkdtemp(dir .. "/install-XXXXXX"))
  local ok, err = pcall(function()
    local zip = temp .. "/cli.zip"
    local name = "gitective-cli-" .. version .. "-" .. target .. ".zip"
    run({ "curl", "--disable", "--proto", "=https", "--proto-redir", "=https", "-fsSL",
      "--retry", "2", "--output", zip, base .. name })
    local sum
    if windows then
      sum = run({ "certutil.exe", "-hashfile", zip, "SHA256" }):match("\n([%x ]+)\n")
    elseif os_name == "darwin" then
      sum = run({ "shasum", "-a", "256", zip }):match("^%x+")
    else
      sum = run({ "sha256sum", zip }):match("^%x+")
    end
    assert(sum and sum:gsub(" ", ""):lower() == hashes[target], "Gitective checksum mismatch")
    local member = "gitective/bin/" .. binary
    if windows then
      run({ "tar.exe", "-xf", zip, "-C", temp, member })
    else
      run({ "unzip", "-q", zip, member, "-d", temp })
    end
    local exe = temp .. "/" .. member
    assert(vim.trim(run({ exe, "--version" })) == version, "Unexpected Gitective version")
    assert(uv.fs_rename(exe, installed))
  end)
  vim.fn.delete(temp, "rf")
  if not ok then error(err) end
  assert(activate(), "Could not run the installed Gitective executable")
end

activate()
vim.api.nvim_create_user_command("GitectiveInstall", M.install, { desc = "Install the verified Gitective CLI" })
return M
