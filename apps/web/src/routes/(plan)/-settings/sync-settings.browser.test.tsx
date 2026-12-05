import { useImperativeHandle } from "react";
import { useHydrateAtoms } from "jotai/utils";
import { syncServerAtom } from "#/routes/-sync-server.ts";
import { expect, test, vi } from "vite-plus/test";
import { cleanup, render } from "vitest-browser-react";
import { createMemoryRepository } from "#/storage/memory-repository.ts";
import { deriveKeys, generateMasterSecret } from "#/storage/sync-crypto.ts";
import type { Repository } from "#/storage/repository.ts";
import type { Passkeys, SyncServer } from "#/storage/sync-passkey.ts";
import type { TurnstileWidgetProps } from "#/routes/-turnstile-widget.tsx";
import { Providers } from "#/routes/(plan)/-test-fixtures.tsx";
import { SyncSettings } from "./sync-settings.tsx";

// The passkeys, Turnstile and the server are stood in for: what is tested is what the section
// asks of the user.

const resetWidget = vi.fn();

function FakeWidget({ onToken, ref }: TurnstileWidgetProps) {
  useImperativeHandle(ref, () => ({ reset: resetWidget }), []);
  return (
    <button type="button" onClick={() => onToken("token")}>
      確認を済ませる
    </button>
  );
}

const passkeys: Passkeys = {
  create: async (options) => ({
    response: {
      id: "credential-1",
      rawId: "credential-1",
      type: "public-key",
      response: { clientDataJSON: options.challenge, attestationObject: "" },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    } as never,
    prfEnabled: false,
    prf: undefined,
  }),
  get: async (options) => ({
    response: {
      id: "credential-1",
      rawId: "credential-1",
      type: "public-key",
      response: { clientDataJSON: options.challenge, authenticatorData: "", signature: "" },
      clientExtensionResults: {},
    } as never,
    prf: undefined,
  }),
};

const creation = {
  challenge: "challenge",
  rp: { name: "ポイントスプリント", id: "localhost" },
  user: { id: "user", name: "ポイントスプリント", displayName: "ポイントスプリント" },
  pubKeyCredParams: [],
};

const fakeServer = (overrides: Partial<SyncServer> = {}): SyncServer => ({
  startOptions: async () => ({ challengeId: "c", options: creation }),
  register: async () => ({ accountId: "account", credentialId: "credential-1" }),
  loginOptions: async () => ({ challengeId: "c", options: { challenge: "challenge" } }),
  login: async () => ({
    accountId: "account",
    credentialId: "credential-1",
    prfWrap: null,
    recoveryWrap: "not-a-wrap",
  }),
  reissueRecovery: async () => false,
  recoveryLogin: async () => undefined,
  setPrfWrap: async () => true,
  stop: async () => ({ ok: true }),
  push: async () => ({ ok: true }),
  pull: async () => ({ ok: true, records: [], seq: 0, more: false }),
  ...overrides,
});

function HydrateServer({ server }: { server: SyncServer }) {
  useHydrateAtoms([[syncServerAtom, server]]);
  return <SyncSettings siteKey="site-key" passkeys={passkeys} widget={FakeWidget} />;
}

async function renderSettings(
  server: SyncServer,
  repository: Repository = createMemoryRepository(),
) {
  await cleanup();
  return render(
    <Providers repository={repository}>
      <HydrateServer server={server} />
    </Providers>,
  );
}

test("the recovery code cannot be closed before the user says they kept it", async () => {
  const screen = await renderSettings(fakeServer());
  await screen.getByRole("button", { name: "パスキーで同期を始める" }).click();
  await screen.getByRole("button", { name: "確認を済ませる" }).click();
  await screen.getByRole("button", { name: "パスキーを作って始める" }).click();

  const dialog = screen.getByRole("dialog", { name: "復元用のコードを控えてください" });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText(/^([0-9A-Z]{4}-){6}[0-9A-Z]{2}$/)).toBeVisible();
  await expect.element(dialog.getByText(/このコードも入れてください/)).toBeVisible();
  const close = dialog.getByRole("button", { name: "閉じる" });
  await expect.element(close).toBeDisabled();
  await dialog.getByText("控えました").click();
  await close.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "同期をやめる" })).toBeVisible();
});

test("a device the passkey does not open asks for the code, and says when it is wrong", async () => {
  const screen = await renderSettings(fakeServer());
  await screen.getByRole("button", { name: "ほかの端末で始めた同期にログイン" }).click();

  const dialog = screen.getByRole("dialog", { name: "復元用のコードを入れてください" });
  await expect.element(dialog).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "復元用のコード" })
    .fill("AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA");
  await dialog.getByRole("button", { name: "開く" }).click();
  await expect.element(dialog.getByText(/コードが違います/)).toBeVisible();
});

test("a refused passkey says so", async () => {
  const screen = await renderSettings(fakeServer({ login: async () => undefined }));
  await screen.getByRole("button", { name: "ほかの端末で始めた同期にログイン" }).click();
  await expect
    .element(screen.getByRole("alert").getByText(/パスキーでログインできませんでした/))
    .toBeVisible();
});

test("stopping asks first, then removes the data on the server", async () => {
  const stop = vi.fn<SyncServer["stop"]>(async () => ({ ok: true }));
  const repository = createMemoryRepository();
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  await repository.sync.meta.put({ accountId: "a", cursor: 0, encryptionKey: key, idKey: key });
  const screen = await renderSettings(fakeServer({ stop }), repository);

  await screen.getByRole("button", { name: "同期をやめる" }).click();
  const dialog = screen.getByRole("dialog", { name: "同期をやめますか？" });
  await dialog.getByRole("button", { name: "同期をやめる" }).click();
  await expect.poll(() => stop.mock.calls.length).toBe(1);
  await expect
    .element(screen.getByRole("button", { name: "パスキーで同期を始める" }))
    .toBeVisible();
  expect(await repository.sync.meta.get()).toBeUndefined();
});

test("reissue warns first and asks to keep every new code", async () => {
  const reissueRecovery = vi.fn<SyncServer["reissueRecovery"]>(async () => true);
  const screen = await renderSettings(fakeServer({ reissueRecovery }));
  await screen.getByRole("button", { name: "パスキーで同期を始める" }).click();
  await screen.getByRole("button", { name: "確認を済ませる" }).click();
  await screen.getByRole("button", { name: "パスキーを作って始める" }).click();
  const saving = screen.getByRole("dialog", { name: "復元用のコードを控えてください" });
  await saving.getByText("控えました").click();
  await saving.getByRole("button", { name: "閉じる" }).click();
  await screen.getByRole("button", { name: "復元用のコードを再発行" }).click();
  const confirm = screen.getByRole("dialog", { name: "復元用のコードを再発行しますか？" });
  await expect.element(confirm.getByText(/以前のコードは使えなくなります/)).toBeVisible();
  expect(reissueRecovery).not.toHaveBeenCalled();
  await confirm.getByRole("button", { name: "再発行する" }).click();
  await expect.element(saving).toBeVisible();
  await expect.element(saving.getByRole("button", { name: "閉じる" })).toBeDisabled();
  expect(reissueRecovery).toHaveBeenCalledTimes(1);
});

test("a legacy device without the root explains why reissue is unavailable", async () => {
  const repository = createMemoryRepository();
  await repository.sync.meta.put({
    accountId: "account",
    cursor: 0,
    ...(await deriveKeys(generateMasterSecret())),
  });
  const update = vi.fn<SyncServer["reissueRecovery"]>(async () => true);
  const screen = await renderSettings(fakeServer({ reissueRecovery: update }), repository);
  await screen.getByRole("button", { name: "復元用のコードを再発行" }).click();
  await screen
    .getByRole("dialog", { name: "復元用のコードを再発行しますか？" })
    .getByRole("button", { name: "再発行する" })
    .click();
  await expect
    .element(screen.getByRole("alert").getByText(/この端末には再発行に必要な鍵が残っていません/))
    .toBeVisible();
  expect(update).not.toHaveBeenCalled();
});
