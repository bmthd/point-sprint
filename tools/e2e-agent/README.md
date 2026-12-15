# e2e-agent

ACP 経由のエージェントで E2E テストを行う道具。探索（`explore`）と
スクリプト化したテスト（`tests/*.e2e.ts`）の両方に使える。

```sh
cd tools/e2e-agent
npm install
npm run doctor
npm run explore -- '目標を書く'
npm test
```

対象は既定で本番。`E2E_TARGET_URL` で変えられる。

エージェントは環境変数で差し替える。

- `E2E_AGENT`: `codex`（既定）/ `claude-code` / `acp`
- `E2E_AGENT_MODEL`: モデル名。未指定ならエージェント側の既定
- `E2E_AGENT_COMMAND` / `E2E_AGENT_ARGS`: `acp` のときの起動コマンドと引数（JSON 配列）

エージェントへの制約は `e2e.config.ts` の `context` を参照。
プロンプトによる制約であり、完全な保証ではない。
