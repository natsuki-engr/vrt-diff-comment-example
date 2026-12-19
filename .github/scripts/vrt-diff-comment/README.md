# vrt-diff-comment

スナップショット画像（Vitest / Playwright）を変更したPRに、before / after / diff の画像つきのコメントと、全件のレポートを出す。ワークフローは [`.github/workflows/vrt-diff-comment.yml`](../../workflows/vrt-diff-comment.yml)。

- **before / after**: リポジトリのコミットにあるファイルを直接参照する（before は merge-base、after は PR の HEAD）。画像をコピーしない。
- **diff**: CI で reg-cli が作り、PR artifacts（public preview）に **添付**（`gh pr-artifact publish --attach`）して、そのURLをコメントとレポートで使う。
- **レポート**: PRの Artifacts タブに、50件ごとの Markdown（`vrt-report-<ページ>`）として公開する。PRをクローズしても残す。
- **コメント**: 先頭4件の画像と、レポートへのリンク。

## PR artifacts の制約と、実装への影響

PR artifacts は public preview。制約は 2026-12 時点の実測で、GA したら下の手順で再確認し、変わっていれば実装を簡素化する。

| 制約 | 実装への影響 | GA 後に確認すること |
| --- | --- | --- |
| `--attach` が書き換えるのは Markdown の画像記法 `![](ファイル)` だけ。HTML の `<img src>` は書き換わらない。参照されない添付は、本文の末尾に追記される | 幅を指定する `<img>` を使うため、**2段階で公開**する（①画像記法で添付してURLを得る → ②そのURLを `<img>` に入れた本文で同じ名前を更新）。`sync.ts` の `publishReports` | `<img src>` も書き換わるか。そうなれば1回の公開にできる |
| 画像の幅を指定できるのは `<img width>` だけ。`style` 属性・`<style>`・`{width=60}` は効かない | 表示幅は `width` 属性で指定する | 画像記法で幅を指定できるようになったか |
| 添付は1枚10MBまで、1回の publish で50個まで（`gh pr-artifact` が拒否する） | 1ページ50件。10MBを超える diff は添付せず、コメントとレポートに「大きすぎて添付できません」と出す | 上限が変わったか |
| 1つのHTML artifact は約16MBまで（16,000,001バイトは可、16,777,216バイトは不可）。ページを開くたびに本文を全部読むため、大きい artifact が多いPRは開けない | HTML は使わず、画像をURLで参照する Markdown にする | 上限・読み込みが改善したか |
| HTML artifact のプレビューは、`img-src data: blob:`・`connect-src 'none'`・インライン `<script>` 不可（`onclick` などのインラインハンドラは動く）。リポジトリの画像URLも外部URLも読めない | reg-cli の HTML レポートは置けない | 画像URL・`<script>` を許すようになったか（そうなれば reg-cli の HTML を置ける） |
| Artifacts タブを見るには、各ユーザーが Feature preview で「Pull Request Artifacts」を有効にする | コメントのフッターで案内する | 有効化なしで見えるようになったか（案内を消せる） |
| 添付に `contents: write` が要る（`read` だと `attaching files requires write access to the repository`） | ワークフローの `permissions` | 権限が変わったか |
| `gh pr-artifact` は gh の拡張（preview）。`list` は既定で、現在のHEADに紐づく版だけを返す | `v0.5.1` に固定してインストールする。`list --commit all` と、公開時の `--commit <比較したHEAD>` | gh 本体に入ったか。ヘルプの仕様が変わったか |

## 再確認の手順

使い捨てのリポジトリ（本番と同じ private）で、PR を1本作り、`gh pr-artifact` で確認する。確認後はリポジトリごと削除する（artifact が増えると、PR の Artifacts タブが開けなくなる）。事前に自分のアカウントで Feature preview を有効にする。

```bash
PR=https://github.com/<owner>/<repo>/pull/1
body() { gh api repos/<owner>/<repo>/pulls/1/artifacts/"$1" --jq .artifact.body; }   # artifact の本文（番号は publish の出力の2列目）
```

1. **`<img src>` の書き換え**: `<img src="a.png">` と `![](b.png)` を含む `t.md` を、`gh pr-artifact publish $PR t.md#t --attach a.png#a --attach b.png#b` で公開し、`body <番号>` で、どちらが URL（`https://github.com/user-attachments/assets/...`）になったかを見る。
2. **添付の上限**: 10MBを超える PNG を `--attach` する。51個の `--attach` を渡す。エラーメッセージを見る。
3. **幅の指定**: 添付済みのURLを、`![](URL)`、`![](URL){width=60}`、`<span style="width:60px">![](URL)</span>`、`<img src="URL" width="60">`、`<img src="URL" style="width:60px">` で並べて公開し、ブラウザで描画後の幅を測る（`getBoundingClientRect().width`）。
4. **HTML artifact**: `<img src="https://github.com/<owner>/<repo>/blob/<sha>/x.png?raw=true">`、`<script>`、`onclick` を含む HTML を公開し、プレビューのコンソールに出る CSP エラーを見る。約16MBの HTML を公開して、上限を見る。
5. **見える人**: Feature preview を有効にしていない、リポジトリの read 権限だけのアカウントで、Artifacts タブとコメントの画像が見えるかを確認する。
6. **Actions**: `contents: write` / `contents: read` のそれぞれで、`gh pr-artifact publish --attach` が成功・失敗するかを見る（`gh extension install github/gh-pr-artifact` が先に必要）。
7. **PRをクローズしたあと**: クローズしたPRの Artifacts タブと、添付画像が見えるか。
