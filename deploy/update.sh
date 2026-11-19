#!/usr/bin/env bash
# 一键部署更新（在服务器项目目录执行：bash deploy/update.sh）
# 流程：检查工作区 -> 拉取 GitHub 更新 -> 合并进当前分支 -> 安装依赖 -> 构建前端
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> 当前目录: $PWD"
BRANCH=$(git rev-parse --abbrev-ref HEAD)
echo "==> 当前分支: $BRANCH"

if [ -n "$(git status --porcelain)" ]; then
  echo "!! 工作区存在未提交改动，请先处理后再更新："
  git status --short
  exit 1
fi

echo "==> 拉取远端更新"
git fetch origin

if [ "$BRANCH" = "master" ]; then
  git merge --ff-only origin/master
else
  echo "==> 非 master 分支，合并开源更新（自定义分支场景）"
  if ! git merge --no-edit origin/master; then
    echo "!! 合并冲突：请手工解决后执行 git commit，然后重跑本脚本"
    exit 1
  fi
fi

echo "==> 安装依赖"
npm install

echo "==> 构建前端"
npm run build

echo "==> 更新完成，请在宝塔面板重启该 Node 项目以加载新代码。"
