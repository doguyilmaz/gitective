local api = vim.api
local M = {}
local ns = api.nvim_create_namespace("gitective")
local pending, popup, marked_buf
local root = vim.fn.fnamemodify(debug.getinfo(1, "S").source:sub(2), ":p:h:h")
local bundled = root .. "/bin/gitective" .. (vim.fn.has("win32") == 1 and ".exe" or "")
local options = {}
local actions = { Inline = true, Blame = true, Inspect = true, History = true, FileHistory = true }

function M.setup(opts)
  opts = opts or {}
  assert(type(opts) == "table", "Expected a table of Gitective options")
  for key, value in pairs(opts) do
    if key == "command" then
      local args = type(value) == "string" and { value } or value
      assert(vim.islist(args) and #args > 0, "Expected a command or argument list")
      for _, arg in ipairs(args) do assert(type(arg) == "string" and arg ~= "", "Invalid command argument") end
    elseif key == "inline_format" or key == "highlight" or key == "border" then
      assert(type(value) == "string", "Expected a string for " .. key)
      if key == "border" then
        assert(vim.tbl_contains({ "none", "single", "double", "rounded", "solid", "shadow" }, value), "Invalid border")
      end
    else
      error("Unknown Gitective option: " .. key)
    end
  end
  options = vim.deepcopy(opts)
end

local function clear()
  if pending then
    pending:kill(15)
    pending = nil
  end
  if popup and api.nvim_win_is_valid(popup) then api.nvim_win_close(popup, true) end
  popup = nil
  if marked_buf and api.nvim_buf_is_valid(marked_buf) then
    api.nvim_buf_clear_namespace(marked_buf, ns, 0, -1)
  end
  marked_buf = nil
end

api.nvim_create_autocmd({ "BufLeave", "CursorMoved", "CursorMovedI", "TextChanged", "TextChangedI", "InsertEnter" }, {
  group = api.nvim_create_augroup("Gitective", { clear = true }),
  callback = function()
    if (pending or popup or marked_buf) and api.nvim_get_current_win() ~= popup then clear() end
  end,
})

local function display(text)
  local lines = vim.split(text, "\n", { plain = true })
  local width = 1
  for _, line in ipairs(lines) do width = math.max(width, vim.fn.strdisplaywidth(line)) end
  local buf = api.nvim_create_buf(false, true)
  api.nvim_buf_set_lines(buf, 0, -1, false, lines)
  vim.bo[buf].modifiable = false
  vim.bo[buf].bufhidden = "wipe"
  popup = api.nvim_open_win(buf, true, {
    relative = "cursor", row = 1, col = 0, style = "minimal", border = options.border or "rounded",
    width = math.max(1, math.min(width, vim.o.columns - 4, 100)),
    height = math.max(1, math.min(#lines, math.floor(vim.o.lines / 2))),
    title = options.border ~= "none" and " Gitective " or nil,
  })
  vim.wo[popup].wrap = true
  for _, key in ipairs({ "q", "<Esc>" }) do
    vim.keymap.set("n", key, function() api.nvim_win_close(0, true) end, { buffer = buf })
  end
  api.nvim_create_autocmd("BufLeave", {
    buffer = buf, once = true,
    callback = function()
      local old = popup
      vim.schedule(function()
        if old and api.nvim_win_is_valid(old) then api.nvim_win_close(old, true) end
      end)
    end,
  })
end

function M.run(name)
  assert(actions[name], "Unknown Gitective action")
  clear()
  local buf, win = api.nvim_get_current_buf(), api.nvim_get_current_win()
  local file = api.nvim_buf_get_name(buf)
  if vim.bo[buf].buftype ~= "" or file == "" then
    return vim.notify("Gitective needs a local file", vim.log.levels.WARN)
  end
  local row = api.nvim_win_get_cursor(win)[1]
  local tick = api.nvim_buf_get_changedtick(buf)
  local cmd = options.command or vim.g.gitective_command
    or (vim.fn.executable(bundled) == 1 and bundled or "gitective")
  local args = type(cmd) == "table" and vim.deepcopy(cmd) or { cmd }
  local inline = name == "Inline"
  local file_history = name == "FileHistory"
  table.insert(args, inline and "blame" or file_history and "history" or name:lower())
  if inline then
    table.insert(args, "--format")
    table.insert(args, options.inline_format or vim.g.gitective_inline_format or "${author} · ${ago} · ${message}")
  end
  local input
  if vim.bo[buf].modified and not file_history then
    if api.nvim_buf_get_offset(buf, api.nvim_buf_line_count(buf)) > 5 * 1024 * 1024 then
      return vim.notify("Gitective skips buffers over 5 MiB", vim.log.levels.WARN)
    end
    local eol = vim.bo[buf].fileformat == "dos" and "\r\n" or "\n"
    input = table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), eol)
    if vim.bo[buf].endofline then input = input .. eol end
    local encoding = vim.bo[buf].fileencoding
    if encoding ~= "" and encoding ~= "utf-8" then
      local bytes = vim.iconv(input, "utf-8", encoding)
      if not bytes or vim.iconv(bytes, encoding, "utf-8") ~= input then
        return vim.notify("Gitective cannot encode this buffer as " .. encoding, vim.log.levels.WARN)
      end
      input = bytes
    end
    table.insert(args, "--stdin")
  end
  vim.list_extend(args, { "--", file })
  if not file_history then table.insert(args, tostring(row)) end

  local job
  local ok, err = pcall(function()
    job = vim.system(args, { stdin = input, timeout = 35000 }, vim.schedule_wrap(function(result)
      if pending ~= job then return end
      pending = nil
      if win ~= api.nvim_get_current_win() or buf ~= api.nvim_get_current_buf()
        or tick ~= api.nvim_buf_get_changedtick(buf) or row ~= api.nvim_win_get_cursor(win)[1] then return end
      if result.code ~= 0 then
        local message = vim.trim(result.stderr or "")
        return vim.notify(message ~= "" and message or "Gitective query failed", vim.log.levels.WARN)
      end
      local text = vim.trim(result.stdout)
      if inline then
        marked_buf = buf
        api.nvim_buf_set_extmark(buf, ns, row - 1, 0, {
          virt_text = { { "  " .. text:gsub("\n", " "), options.highlight or "Comment" } }, virt_text_pos = "eol",
        })
      else
        display(text)
      end
    end))
  end)
  if not ok then return vim.notify("Cannot start Gitective: " .. tostring(err), vim.log.levels.ERROR) end
  pending = job
end

return M
