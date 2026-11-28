import { Combobox } from "@base-ui/react/combobox";
import { useRef, useState } from "react";

import { type GoalNutrient } from "../../api/goals.ts";
import { Button } from "../../ui/button/button.tsx";

import overlayMotion from "../../ui/overlay-motion.module.css";
import styles from "./goal-picker.module.css";

export function GoalNutrientPicker(props: {
  nutrients: GoalNutrient[];
  onSelect: (code: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedCodeRef = useRef<string | null>(null);

  return (
    <Combobox.Root<GoalNutrient>
      items={props.nutrients}
      itemToStringLabel={(nutrient) => nutrient.name}
      value={null}
      open={isOpen}
      onOpenChange={(isOpen) => {
        if (isOpen) selectedCodeRef.current = null;
        setIsOpen(isOpen);
      }}
      autoHighlight
      onValueChange={(nutrient) => {
        if (nutrient) {
          selectedCodeRef.current = nutrient.code;
          props.onSelect(nutrient.code);
        }
      }}
    >
      <Combobox.Trigger
        ref={triggerRef}
        aria-label="Add nutrient"
        render={<Button type="button" variant="ghost" className="-ml-4" />}
      >
        <span aria-hidden="true">+</span> Add nutrient
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner
          sideOffset={4}
          align="start"
          collisionPadding={12}
          className="z-[100002]"
        >
          <Combobox.Popup
            aria-label="Add nutrient"
            initialFocus={inputRef}
            finalFocus={() => {
              const code = selectedCodeRef.current;
              const field = code
                ? triggerRef.current?.form?.elements.namedItem(code)
                : null;
              if (!(field instanceof HTMLInputElement)) return true;
              field.scrollIntoView({ block: "nearest" });
              return field;
            }}
            className={`${overlayMotion.popup} w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-popover-border bg-popover shadow-float outline-none`}
          >
            <div className="flex items-center border-b border-popover-border/50 px-4 focus-within:border-popover-border">
              <Combobox.Input
                ref={inputRef}
                aria-label="Search nutrients"
                placeholder="Search nutrients…"
                className="h-10 min-w-0 flex-1 border-0 bg-transparent text-md text-gray-950 outline-none placeholder:text-gray-600"
              />
            </div>
            <Combobox.Empty className="px-4 py-3 text-sm text-gray-600 empty:hidden">
              No nutrients found.
            </Combobox.Empty>
            <Combobox.List
              aria-label="Nutrients"
              className={`${styles.list} overflow-y-auto overscroll-contain p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
            >
              {(nutrient: GoalNutrient) => (
                <Combobox.Item
                  key={nutrient.code}
                  value={nutrient}
                  className="flex h-[var(--item-height)] cursor-default items-center justify-between gap-4 rounded-xl px-3 py-1.5 text-sm whitespace-nowrap text-gray-900 outline-none select-none data-[highlighted]:bg-popover-item-selected data-[highlighted]:text-gray-1000"
                >
                  <span>{nutrient.name}</span>
                  <span className="text-xs text-gray-600">{nutrient.unit}</span>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
