#!/bin/zsh
cd -- "$(dirname -- "$0")" || exit 1

poker_node="$(command -v node 2>/dev/null)"
if [[ -z "$poker_node" ]]; then
  poker_node="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
fi
if [[ ! -x "$poker_node" ]]; then
  print '没有找到 Node.js。请安装 Node.js 22 或更新版本，再重新打开这个文件。'
  read 'poker_reply?按回车关闭窗口。'
  exit 1
fi

"$poker_node" local-dev.mjs
poker_status=$?
if [[ $poker_status -ne 0 ]]; then
  read 'poker_reply?启动失败，请查看上方错误。按回车关闭窗口。'
fi
exit $poker_status
