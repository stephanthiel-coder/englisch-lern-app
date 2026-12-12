#!/bin/sh
# Builds the app and publishes dist/ to the gh-pages branch (GitHub Pages source).
# Usage: npm run deploy
set -e
npm test
npm run build
touch dist/.nojekyll
rm -rf dist/.git
git init -q -b gh-pages dist
git -C dist add -A
git -C dist -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" commit -q -m "Deploy $(date '+%Y-%m-%d %H:%M')"
# push from the main repository, so its own GitHub account settings apply
git fetch -q ./dist gh-pages
git push -f origin FETCH_HEAD:refs/heads/gh-pages
rm -rf dist/.git
echo "Deployed to gh-pages"
