# vrt-diff-comment-example

スナップショット画像（VRT）を変更したPRに、**before / after / diff の画像つきのコメント**と、**全件のレポート**を出すGitHub Actionsのサンプルです。

- コメントには、先頭4件の画像と、レポートへのリンクを載せます。
- 全件のレポートは、PRの **Artifacts タブ**（[PR artifacts](https://github.blog/changelog/2026-12-15-pull-request-artifacts-public-preview/)、public preview）に、50件ごとのページで公開します。
- before / after は、リポジトリのコミットにあるファイルを直接参照します（画像をコピーしません）。
- diff は、[reg-cli](https://github.com/reg-viz/reg-cli) で作り、`gh pr-artifact publish --attach` で添付します。

画像は `resources/__screenshots__/` にあるダミーです。変更のあるPR（[Pull requests](../../pulls)）で、動作を見られます。

## 自分のリポジトリで使う

1. [`.github/scripts/vrt-diff-comment/`](.github/scripts/vrt-diff-comment/) と [`.github/workflows/vrt-diff-comment.yml`](.github/workflows/vrt-diff-comment.yml) をコピーする。
2. `reg-cli` を `devDependencies` に入れる（`package.json` と `package-lock.json`）。
3. ワークフローの対象のbaseブランチ（`github.event.pull_request.base.ref == 'main'`）と、画像のパスの判定（[`changes.ts`](.github/scripts/vrt-diff-comment/changes.ts) の `SNAPSHOT_PATH_PATTERNS`）を、自分のリポジトリに合わせる。
4. PRを見るユーザーは、Feature preview で「Pull Request Artifacts」を有効にする（Artifacts タブを見るため）。

`gh pr-artifact`（gh の拡張）は、確認したバージョン（`v0.5.1`）に固定してインストールします。ワークフローの権限は、画像の添付に `contents: write` が要ります。

## 仕組みと制約

仕組みと、PR artifacts の制約（添付の上限、HTMLの `<img>` が書き換わらないため2段階で公開すること、など）は、[`.github/scripts/vrt-diff-comment/README.md`](.github/scripts/vrt-diff-comment/README.md) にあります。

このリポジトリのスクリプトは、実際のプロジェクトで使っているもののコピー（テストを除く）で、PR artifacts が GA したときの再確認の手順も、そのREADMEにあります。
