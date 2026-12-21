"use client";

import { startTransition, useActionState, type FormEvent } from "react";

/** fields: an error message per form field, where the action reports them. */
export type FormState = { error?: string; message?: string; fields?: Record<string, string> };
type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/**
 * Runs a server action from a form without React's automatic form reset,
 * so what was typed stays in place when the server returns an error.
 * After a success the page is refreshed with the saved values.
 */
export function useFormAction(action: Action) {
  const [state, run, pending] = useActionState<FormState, FormData>(action, {});
  const submit = (confirmText?: string | ((form: FormData) => string | null)) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    // Include the pressed button's name/value, so one form can have several buttons.
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement ? submitter : null);
    const question = typeof confirmText === "function" ? confirmText(data) : confirmText;
    if (question && !window.confirm(question)) return;
    startTransition(() => run(data));
  };
  return { state, pending, submit };
}
