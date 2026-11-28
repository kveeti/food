import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useRef } from "react";

import { type GoalChange, type GoalPeriod } from "../../api/goals.ts";
import { Button } from "../../ui/button/button.tsx";
import { useGoalDates } from "./use-goal-dates.ts";

import overlayMotion from "../../ui/overlay-motion.module.css";

export function GoalConfirmation(props: {
  change: GoalChange | null;
  previous: GoalPeriod | undefined;
  isOpen: boolean;
  isPending: boolean;
  isError: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dates = useGoalDates();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const change = props.change;
  const isDeleting = change?.kind === "delete";
  const isCrossYear =
    change?.kind === "save" &&
    change.period.startsOn.slice(0, 4) !==
      (
        change.until ??
        change.replacements.at(-1) ??
        change.period.startsOn
      ).slice(0, 4);

  return (
    <AlertDialog.Root
      open={props.isOpen}
      onOpenChange={(isOpen, eventDetails) => {
        if (isOpen) return;
        if (props.isPending) eventDetails.cancel();
        else props.onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop
          className={`${overlayMotion.backdrop} fixed inset-0 z-[100003] bg-black/20`}
        />
        <AlertDialog.Viewport className="fixed inset-0 z-[100004] flex items-center justify-center p-4">
          <AlertDialog.Popup
            initialFocus={cancelRef}
            className={`${overlayMotion.dialog} max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-2xl border border-gray-250 bg-canvas p-6 shadow-2xl outline-none`}
          >
            <AlertDialog.Title className="text-lg font-semibold text-gray-950">
              {isDeleting ? "Delete this period?" : "Replace saved goals?"}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-3 text-md text-gray-700">
              {isDeleting
                ? `The ${dates.date(change.period.startsOn)} start will be removed. ${props.previous ? `Goals from ${dates.date(props.previous.startsOn)} will continue until the next saved start.` : "No goals will apply until the next saved start, if any."}`
                : "These saved periods will be removed:"}
            </AlertDialog.Description>
            {change?.kind === "save" && (
              <ul className="mt-3 space-y-1 text-md font-medium text-gray-950">
                {change.replacements.map((start) => (
                  <li key={start}>{dates.date(start, isCrossYear)}</li>
                ))}
              </ul>
            )}
            {props.isError && (
              <p role="alert" className="mt-3 text-md text-danger-fg">
                {isDeleting
                  ? "Could not delete this period. Try again."
                  : "Could not save goals. Try again."}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <AlertDialog.Close
                disabled={props.isPending}
                render={
                  <Button ref={cancelRef} type="button" variant="ghost" />
                }
              >
                Cancel
              </AlertDialog.Close>
              <Button
                type="button"
                variant="destructive"
                disabled={props.isPending}
                onClick={props.onConfirm}
              >
                {props.isPending
                  ? isDeleting
                    ? "Deleting…"
                    : "Saving…"
                  : isDeleting
                    ? "Delete period"
                    : "Replace and save"}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
