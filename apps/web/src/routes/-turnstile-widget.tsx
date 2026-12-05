import { Box, Text, useCallbackRef } from "@workspaces/ui";
import { type Ref, useCallback, useImperativeHandle, useRef, useState } from "react";

// Cloudflare Turnstile's widget, rendered by its script once the page is in the browser.

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type RenderOptions = {
  sitekey: string;
  language?: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
};

type Turnstile = {
  render: (container: HTMLElement, options: RenderOptions) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | undefined;

/** Loads the script once for the page. A failed load is tried again by the next widget. */
function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("no turnstile"));
    script.onerror = () => {
      script.remove();
      loading = undefined;
      reject(new Error("turnstile did not load"));
    };
    document.head.append(script);
  });
  return loading;
}

export type TurnstileWidgetProps = {
  siteKey: string;
  /** A token once the check passes, and `undefined` when it expires or fails. */
  onToken: (token: string | undefined) => void;
  ref?: Ref<TurnstileWidgetHandle>;
};

export type TurnstileWidgetHandle = { reset: () => void };

export function TurnstileWidget({ siteKey, onToken, ref }: TurnstileWidgetProps) {
  const widgetId = useRef<string | undefined>(undefined);
  const latestOnToken = useCallbackRef(onToken);
  const [failed, setFailed] = useState(false);

  const container = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      let cancelled = false;
      loadTurnstile().then(
        (turnstile) => {
          if (cancelled) return;
          widgetId.current = turnstile.render(element, {
            sitekey: siteKey,
            language: "ja",
            callback: (token) => latestOnToken(token),
            "expired-callback": () => latestOnToken(undefined),
            "error-callback": () => latestOnToken(undefined),
          });
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
      return () => {
        cancelled = true;
        if (widgetId.current !== undefined) window.turnstile?.remove(widgetId.current);
        widgetId.current = undefined;
      };
    },
    [siteKey, latestOnToken],
  );

  useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        if (widgetId.current !== undefined) window.turnstile?.reset(widgetId.current);
      },
    }),
    [],
  );

  return (
    <Box>
      {/* The managed widget is 65px tall: kept so the button does not move when it appears. */}
      <Box ref={container} minH="65px" />
      {failed ? (
        <Text role="alert" fontSize="sm" color="danger.fg">
          確認のための部品を読み込めませんでした。ページを読み込み直してください。
        </Text>
      ) : null}
    </Box>
  );
}
