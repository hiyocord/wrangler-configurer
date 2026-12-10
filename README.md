# wrangler-configurer

`wrangler.config.ts` を読み込み、環境変数とマージして Wrangler または Cloudflare CLI (`cf`) 用の設定を生成する CLI です。
[hiyocord](https://github.com/hiyocord) の利用者が、環境ごとの ID をソースに書かずにデプロイできるように開発されました。

## インストール

```bash
npm install -D @hiyocord/wrangler-configurer
```

## 共通の入力

Worker のプロジェクトルートに `wrangler.config.ts` を配置し、そのディレクトリで実行します。

```ts
import type { WranglerConfigurerOptions } from '@hiyocord/wrangler-configurer'

export default {
  params: {
    name: "my-worker",
    main: "./src/index.ts",
    compatibility_date: "2025-10-08",
  }
} satisfies WranglerConfigurerOptions
```

`VITE_WRANGLER_ARGS` に JSON オブジェクトを渡すと、どの出力形式でも同じルールで `params` に上書きします。オブジェクトは再帰的にマージ、配列は置き換え、`null` は無視します。
CI で上書き後の Worker 名だけが必要なら、ファイルを生成せずに取得できます。

```bash
npx wrangler-configurer --worker-name
```

## 出力形式の自動判定

`--format` を省略すると、実行ディレクトリから解決できる `cf` パッケージを確認します。`cf/config` が使える場合は `cloudflare.config.ts`、使えない場合は従来の `wrangler.jsonc` を生成します。
ワークスペースでは、近い `package.json` の依存関係を優先します。`wrangler` だけを宣言しているパッケージは、上位に `cf` があっても JSONC になります。同じ `package.json` に両方ある場合は `cf` を優先します。
`--format cf` / `--format wrangler` でいつでも上書きできます。

## Wrangler

```bash
npx wrangler-configurer --format wrangler
npx wrangler deploy
```

従来どおり `wrangler.jsonc` を生成します。

## Cloudflare CLI (`cf` + Cloudflare Vite plugin v2)

プロジェクト側に `cf` 1.x と Cloudflare Vite plugin v2 を設定してから実行します。`cf` は optional peer dependency なので、Wrangler のみを使う場合はインストールされません。

```bash
npx wrangler-configurer --format cf
npx cf build
```

`cloudflare.config.ts` を生成します。手書きの同名ファイルは上書きしません。
`cf build` / `cf deploy` を直接呼ぶと npm の `prebuild` は実行されないため、先に生成するか、npm スクリプト内で順に実行してください。
生成ファイルには環境変数の値が含まれるため、`wrangler.jsonc` と同様に Git の管理対象から除外してください。

cf 形式は Worker 名、エントリーポイント、互換性設定、アカウント ID、workers.dev、プレビュー URL、observability、`vars`、KV、ルート・カスタムドメインを変換します。
未対応の設定は黙って捨てずにエラーにします。`upload_source_maps` は Vite 側の設定なので、引き継ぐ場合は Worker 環境（既定は `ssr`）の `build.sourcemap` を設定してください。
KV などの既存リソースは ID を渡し、リソースの自動作成を避けたい場合は `cf deploy --no-provision` を使ってください。
[Cloudflare の設定対応表](https://developers.cloudflare.com/cf/wrangler/reference/#configuration-fields)

## テスト

```bash
npm run build
npm test
npm run test:integration
```

結合テストはビルド済みパッケージを `npm pack` し、別々の一時プロジェクトへインストールします。Wrangler は `deploy --dry-run`、cf は `build` までを実行し、Cloudflare へのデプロイは行いません。

## リリース

変更には `npx changeset` で変更ノートを追加します。`master` の CI が通ると Changesets がバージョン更新PRを作成・更新します。GitHub Actions によるPR作成がリポジトリの Actions 設定で許可されている必要があります。

バージョン更新PRをマージして `master` のCIが通ると、Changesets が GitHub Packages と npmjs に自動公開します。両方にそのバージョンが揃った後で Git タグを作成します。npmjs の公開にはリポジトリの `NPMJS_TOKEN` が必要です。片方だけ公開できた場合は失敗したジョブを再実行すると、公開済みのレジストリをスキップして続きから処理します。

## ライセンス

[MIT ライセンス](./LICENSE)
