// Formisch fields read their signals through getters on objects that keep their identity, so
// React Compiler would memoize what they return and miss every change.
"use no memo";

import { type FormStore, getInput, setInput, useField } from "@formisch/react";
import { isComposing } from "@workspaces/ui";
import { useAtomValue } from "jotai";
import type { ChangeEvent, FocusEvent, KeyboardEvent } from "react";
import * as queries from "#/state/query-atoms.ts";
import { type ItemAutofill, useItemAutofill } from "./-item-autofill.tsx";
import { NEW_SHOP, type ShopFromUrl, fieldsFromItem, shopFromItem } from "./-order-fields.tsx";
import type { OrderFormSchema } from "./-order-form.ts";

// What the order editor and the desktop list's add form do with the same order form.

export type OrderForm = FormStore<typeof OrderFormSchema>;

export const NAME_PATH = ["items", 0, "name"] as const;
export const AMOUNT_PATH = ["items", 0, "unitPrice"] as const;
/** The name or the amount of an item, the fields edited on the desktop table's lines. */
export type ItemTextPath = readonly ["items", number, "name" | "unitPrice"];

export function urlFromPastedText(text: string) {
  return text.match(/https?:\/\/\S+/i)?.[0] ?? text;
}

/** The form's input, re-read whenever a field changes (`useField` subscribes this component). */
export function useFormInput(form: OrderForm) {
  useField(form, { path: ["shop"] });
  return getInput(form);
}

/** Selects the shop of a URL or a found item: a registry shop, or a new one with its code. */
export function applyShop(form: OrderForm, found: ShopFromUrl) {
  if (found.kind === "registered") {
    setInput(form, { path: ["shop"], input: found.shop.id });
    setInput(form, { path: ["is39"], input: found.shop.tags.includes("39shop") });
    return;
  }
  setInput(form, { path: ["shop"], input: NEW_SHOP });
  setInput(form, { path: ["channel"], input: found.channel });
  setInput(form, { path: ["shopCode"], input: found.shopCode });
  setInput(form, { path: ["newShopName"], input: found.name });
  setInput(form, { path: ["is39"], input: false });
}

/**
 * Puts a found item's name, price, shop and shop rate in the fields, where they can be edited.
 * `onFilled` runs once they are in.
 */
export function useOrderAutofill(form: OrderForm, onFilled?: () => void) {
  const shops = useAtomValue(queries.shops);
  return useItemAutofill((item) => {
    applyShop(form, shopFromItem(item, shops));
    const fields = fieldsFromItem(item);
    setInput(form, { path: NAME_PATH, input: fields.name });
    if (fields.unitPrice !== undefined)
      setInput(form, { path: AMOUNT_PATH, input: fields.unitPrice });
    setInput(form, { path: ["items", 0, "shopPointRate"], input: fields.shopPointRate });
    onFilled?.();
  });
}

/**
 * The URL input's handlers for the autofill: a pasted URL is looked up at once, a typed one when
 * the field is left or Enter is pressed. `onUrl` gets every change of the text, and `onBlur` is the
 * field's own.
 */
export function autofillUrlHandlers(
  autofill: ItemAutofill,
  onUrl: (text: string) => void,
  onBlur: () => void,
) {
  return {
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { inputType } = event.nativeEvent as InputEvent;
      const pasted = inputType === "insertFromPaste";
      const text = pasted
        ? urlFromPastedText(event.currentTarget.value)
        : event.currentTarget.value;
      onUrl(text);
      autofill.onUrlChange(text, pasted);
    },
    onBlur: (event: FocusEvent<HTMLInputElement>) => {
      onBlur();
      autofill.onUrlCommit(event.currentTarget.value);
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Enter" || isComposing(event.nativeEvent)) return;
      // An Enter that starts a lookup does only that: the form is sent by the next one.
      if (autofill.onUrlCommit(event.currentTarget.value)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}
