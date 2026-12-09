import { CopyIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "./ui/button";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";

/**
 * Whether something was just copied, for a `role="status"` line, and the
 * function that says so: emptied first, so a second copy is announced again.
 */
export function useCopiedStatus(): [copied: boolean, announceCopied: () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );
  const announceCopied = () => {
    setCopied(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setCopied(true);
    }, 100);
  };
  return [copied, announceCopied];
}

/**
 * A read-only field with a copy button. Copying uses the Clipboard API; where
 * there is none (or it refuses), the field's text is selected instead, for the
 * User to copy by hand.
 */
export function CopyField({
  label,
  copyLabel,
  value,
  onCopied,
  description,
}: {
  label: string;
  copyLabel: string;
  value: string;
  onCopied: () => void;
  /** A line under the field about what the value is for. */
  description?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const select = () => {
    input.current?.focus();
    input.current?.select();
  };
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex gap-2">
        <Input
          id={id}
          ref={input}
          readOnly
          value={value}
          {...(description === undefined ? {} : { "aria-describedby": `${id}-description` })}
          className="font-mono"
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            // Missing outside a secure context, whatever the DOM types say.
            const { clipboard } = navigator as Partial<Navigator>;
            if (clipboard === undefined) {
              select();
              return;
            }
            clipboard.writeText(value).then(onCopied, select);
          }}
        >
          <CopyIcon aria-hidden="true" />
          {copyLabel}
        </Button>
      </div>
      {description !== undefined && (
        <FieldDescription id={`${id}-description`}>{description}</FieldDescription>
      )}
    </Field>
  );
}
