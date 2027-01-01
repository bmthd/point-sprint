// Formisch fields read their signals through getters on objects that keep their identity, so
// React Compiler would memoize what they return and miss every change.
"use no memo";

import { Field as FormField, reset, useForm, validate } from "@formisch/react";
import type { Period } from "@workspaces/domain";
import { Box, Button, Card, Field, Flex, Input, isComposing, mergeRefs } from "@workspaces/ui";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { type FormEvent, type KeyboardEvent, useRef, useState } from "react";
import { bind, errorsOf } from "#/routes/-form.tsx";
import { planAtom } from "#/state/derived.ts";
import { shopsAtom } from "#/state/query-atoms.ts";
import { useSingleFlight } from "#/use-single-flight.ts";
import { AutofillStatus } from "#/routes/(plan)/-item-autofill.tsx";
import { useEnterUrl } from "#/routes/(plan)/-order-entry.tsx";
import {
  OrderFormSchema,
  type OrderFormOutput,
  draftOf,
  emptyInputForDate,
} from "#/routes/(plan)/-order-form.ts";
import { AMOUNT_PATH, NAME_PATH, useOrderAutofill } from "#/routes/(plan)/-order-form-store.ts";
import { useSaveOrderDraft } from "#/routes/(plan)/-order-shared.tsx";
import { pasteUrlTo } from "#/routes/(plan)/-plan-home/inline-text.tsx";

/** The new order that the form's output describes, with the shops saved when it is added. */
const newDraftAtom = atom(null, (get, _set, output: OrderFormOutput) =>
  draftOf(output, get(shopsAtom), undefined),
);

/** A new order starts on the first day of the plan's period. */
const startInput = (period: Period) => emptyInputForDate(period.start);

/**
 * The board's add form, always shown: the item's name or URL, the amount and 「追加する」. A URL
 * pasted into the name is looked up and fills the order in, as on the plan. The shop is not asked
 * here: the URL's shop is kept, and the order editor changes it.
 */
export function AddForm({ planId }: { planId: string }) {
  const period = useAtomValue(selectAtom(planAtom(planId), planPeriod, samePeriod));
  return period ? (
    <Form key={`${period.start}/${period.end}`} planId={planId} period={period} />
  ) : null;
}

function Form({ planId, period }: { planId: string; period: Period }) {
  const newDraft = useSetAtom(newDraftAtom);
  const [failed, setFailed] = useState(false);
  const saveDraft = useSaveOrderDraft(planId, setFailed);
  const run = useSingleFlight();
  const form = useForm({ schema: OrderFormSchema, initialInput: startInput(period) });
  const autofill = useOrderAutofill(form);
  const enterUrl = useEnterUrl(form, autofill);
  const nameRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await validate(form);
      if (!result.success) return;
      const draft = newDraft(result.output);
      // Not saved, the typed order stays in the form so it can be added again.
      if (!draft || !(await saveDraft(draft, true))) return;
      reset(form, { initialInput: startInput(period) });
      autofill.reset();
      nameRef.current?.focus();
    });
  };

  /** Enter in the name moves on to the amount, which Enter adds the order from. */
  const onNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || isComposing(event)) return;
    event.preventDefault();
    amountRef.current?.focus();
  };

  return (
    <Card.Root as="section" aria-label="注文を追加">
      <Card.Body alignItems="stretch">
        <form noValidate onSubmit={add}>
          <Flex gap="sm" align="flex-end" wrap={{ base: "nowrap", md: "wrap" }}>
            <Box flex="1 1 16rem" minW="0">
              <FormField of={form} path={NAME_PATH}>
                {(field) => (
                  <Field.Root label="商品名またはURL" {...errorsOf(field)}>
                    <Input
                      {...bind(field)}
                      ref={mergeRefs(field.props.ref, nameRef)}
                      size="lg"
                      placeholder="商品名、または楽天の商品ページのURL"
                      autoComplete="off"
                      onKeyDown={onNameKeyDown}
                      onPaste={pasteUrlTo(enterUrl)}
                    />
                  </Field.Root>
                )}
              </FormField>
            </Box>
            <Box flex={{ base: "0 0 10rem", md: "1 1 8rem" }} minW="0">
              <FormField of={form} path={AMOUNT_PATH}>
                {(field) => (
                  <Field.Root label="金額（税込）" required {...errorsOf(field)}>
                    <Input
                      {...bind(field)}
                      ref={mergeRefs(field.props.ref, amountRef)}
                      size="lg"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      textAlign="end"
                      fontVariantNumeric="tabular-nums"
                      onPaste={pasteUrlTo(enterUrl)}
                    />
                  </Field.Root>
                )}
              </FormField>
            </Box>
            <Button type="submit" colorScheme="primary" size="lg" flex="none">
              追加する
            </Button>
          </Flex>
          <AutofillStatus autofill={autofill} />
          {failed ? (
            <Box role="alert" mt="sm" fontSize="sm" color="danger.fg">
              注文を追加できませんでした。もう一度お試しください。
            </Box>
          ) : null}
        </form>
      </Card.Body>
    </Card.Root>
  );
}

const planPeriod = (plan: { period: Period } | undefined) => plan?.period;
const samePeriod = (a: Period | undefined, b: Period | undefined) =>
  a?.start === b?.start && a?.end === b?.end;
