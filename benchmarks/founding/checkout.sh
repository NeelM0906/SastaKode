#!/bin/bash
set -eu
dest=".build/founding/sources/$1"
test ! -e "$dest"
mkdir "$dest"
cp -R .build/founding/next/{src,test,package.json,package-lock.json} node_modules "$dest/"
cd "$dest"
printf 'node_modules/\n' >.gitignore
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
git init --template= -q
git add src test package*.json .gitignore
git -c core.hooksPath=/dev/null -c user.name=Local -c user.email=local@example.invalid commit -qm "$1"
