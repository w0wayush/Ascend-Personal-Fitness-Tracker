import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as Radix from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
export type Option = string | { value: string; label: string };
// Radix reserves the empty string for "nothing chosen".
const EMPTY = "__none";
const seal = (v: string) => v || EMPTY,
  unseal = (v: string) => (v === EMPTY ? "" : v);
/** One dropdown for the whole app. Its list is sized to the space on screen, so it is never cut off. */
export function Select({
  label,
  options,
  value,
  initial,
  onChange,
  name,
}: {
  label: string;
  options: Option[];
  value?: string;
  initial?: string;
  onChange?: (v: string) => void;
  name?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null),
    [own, setOwn] = useState(initial ?? ""),
    [open, setOpen] = useState(false),
    [box, setBox] = useState<HTMLElement | null>(null),
    list = options.map((o) =>
      typeof o === "string" ? { value: o, label: o } : o,
    ),
    first = list[0]?.value ?? "",
    // Like a plain dropdown, an unknown value shows the first choice.
    wanted = value ?? own,
    now = list.some((o) => o.value === wanted) ? wanted : first;
  return (
    <>
      {name && <input type="hidden" name={name} value={now} />}
      <Radix.Root
        value={seal(now)}
        onValueChange={(v) => {
          setOwn(unseal(v));
          onChange?.(unseal(v));
        }}
        open={open}
        onOpenChange={(on) => {
          // An open form sits above the page, so its list has to live inside it.
          if (on) setBox(trigger.current?.closest("dialog") ?? null);
          setOpen(on);
        }}
      >
        <Radix.Trigger
          ref={trigger}
          type="button"
          className="select"
          aria-label={label}
          data-value={now}
        >
          <span>
            <Radix.Value />
          </span>
          <ChevronDown size={18} />
        </Radix.Trigger>
        {/* Safari sends no click from the blocked page, so a tap beside the list needs somewhere to land. */}
        {open &&
          createPortal(
            <div
              className="select-cover"
              aria-hidden="true"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }}
            />,
            box ?? document.body,
          )}
        <Radix.Portal container={box}>
          <Radix.Content
            className="select-list"
            position="popper"
            sideOffset={6}
            collisionPadding={12}
          >
            <Radix.ScrollUpButton className="select-more">
              <ChevronUp size={16} />
            </Radix.ScrollUpButton>
            <Radix.Viewport>
              {list.map((o) => (
                <Radix.Item
                  className="select-item"
                  key={o.value}
                  value={seal(o.value)}
                >
                  <Radix.ItemText>{o.label}</Radix.ItemText>
                  <Radix.ItemIndicator>
                    <Check size={16} />
                  </Radix.ItemIndicator>
                </Radix.Item>
              ))}
            </Radix.Viewport>
            <Radix.ScrollDownButton className="select-more">
              <ChevronDown size={16} />
            </Radix.ScrollDownButton>
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </>
  );
}
