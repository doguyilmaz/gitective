if vim.g.loaded_gitective then return end
vim.g.loaded_gitective = true

for _, name in ipairs({ "Blame", "Inline", "Inspect", "History", "FileHistory" }) do
  vim.api.nvim_create_user_command("Gitective" .. name, function()
    require("gitective").run(name)
  end, { desc = "Gitective " .. name })
end
