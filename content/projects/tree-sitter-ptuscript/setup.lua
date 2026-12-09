-- 1. .ptu files are PTU scripts
vim.filetype.add({ extension = { ptu = "ptuscript" } })

-- 2. tell nvim-treesitter (main branch) where the grammar is
vim.api.nvim_create_autocmd("User", {
  pattern = "TSUpdate",
  callback = function()
    require("nvim-treesitter.parsers").ptuscript = {
      install_info = {
        url = "https://github.com/Pierre-Mollard/tree-sitter-ptuscript",
        queries = "queries/ptuscript",
      },
    }
  end,
})

-- 3. turn highlighting on (LazyVim already does it)
vim.api.nvim_create_autocmd("FileType", {
  pattern = "ptuscript",
  callback = function() vim.treesitter.start() end,
})
