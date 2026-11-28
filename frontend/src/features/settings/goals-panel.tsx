import { Drawer } from "@base-ui/react/drawer";
import { Popover } from "@base-ui/react/popover";
import { Fragment, useState, type ReactElement, type ReactNode } from "react";

import { useIsDesktop } from "../../lib/use-is-desktop.ts";

import overlayMotion from "../../ui/overlay-motion.module.css";

export function GoalsPanel(props: {
  title: string;
  isPending: boolean;
  onOpen: () => void;
  trigger: ReactElement;
  children: (onClose: () => void) => ReactNode;
}) {
  const isDesktop = useIsDesktop();
  const [isOpen, setIsOpen] = useState(false);
  const [isDesktopWhenOpened, setIsDesktopWhenOpened] = useState(isDesktop);
  const isPopover = isOpen ? isDesktopWhenOpened : isDesktop;
  const [formKey, setFormKey] = useState(0);
  const content = (
    <Fragment key={formKey}>{props.children(() => setIsOpen(false))}</Fragment>
  );
  const closeIcon = (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );

  function changeOpen(isOpen: boolean, eventDetails: { cancel: () => void }) {
    if (props.isPending && !isOpen) {
      eventDetails.cancel();
      return;
    }
    if (isOpen) {
      props.onOpen();
      setIsDesktopWhenOpened(isDesktop);
      setFormKey((key) => key + 1);
    }
    setIsOpen(isOpen);
  }

  return isPopover ? (
    <Popover.Root open={isOpen} onOpenChange={changeOpen} modal>
      <Popover.Trigger render={props.trigger} />
      <Popover.Portal>
        <Popover.Backdrop
          className={`${overlayMotion.backdrop} fixed inset-0 z-[100000] bg-black/10`}
        />
        <Popover.Positioner
          side="right"
          align="start"
          sideOffset={12}
          positionMethod="fixed"
          collisionPadding={16}
          collisionAvoidance={{
            side: "shift",
            align: "shift",
            fallbackAxisSide: "none",
          }}
          className="z-[100001] w-[min(28rem,calc(100vw-2rem))]"
        >
          <Popover.Popup
            className={`${overlayMotion.popup} flex h-[min(48rem,calc(100dvh-2rem))] w-full flex-col overflow-hidden rounded-3xl border border-gray-200 bg-canvas shadow-2xl outline-none`}
          >
            <header className="flex shrink-0 items-center justify-between gap-3 px-6 pt-5 pb-3">
              <Popover.Title className="text-lg font-semibold text-gray-950">
                {props.title}
              </Popover.Title>
              <Popover.Close
                disabled={props.isPending}
                aria-label="Close goals"
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-gray-700 outline-2 outline-transparent outline-offset-2 hover:bg-gray-150 focus-visible:outline-gray-500"
              >
                {closeIcon}
              </Popover.Close>
            </header>
            <div className="flex min-h-0 flex-1 flex-col">{content}</div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  ) : (
    <Drawer.Root open={isOpen} onOpenChange={changeOpen} swipeDirection="right">
      <Drawer.Trigger render={props.trigger} />
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-[100000] bg-black/10 opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[swiping]:duration-0 motion-reduce:transition-none" />
        <Drawer.Viewport className="pointer-events-none fixed inset-0 z-[100001] flex justify-end">
          <Drawer.Popup className="pointer-events-auto h-full w-full max-w-md translate-x-[var(--drawer-swipe-movement-x)] overflow-hidden bg-canvas shadow-2xl outline-none transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full data-[swiping]:select-none motion-reduce:transition-none">
            <Drawer.Content className="flex h-full min-h-0 flex-col pt-[max(1rem,env(safe-area-inset-top))] pb-[env(safe-area-inset-bottom)]">
              <header className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3">
                <Drawer.Title className="text-lg font-semibold text-gray-950">
                  {props.title}
                </Drawer.Title>
                <Drawer.Close
                  disabled={props.isPending}
                  aria-label="Close goals"
                  className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-gray-700 outline-2 outline-transparent outline-offset-2 hover:bg-gray-150 focus-visible:outline-gray-500"
                >
                  {closeIcon}
                </Drawer.Close>
              </header>
              <div className="flex min-h-0 flex-1 flex-col">{content}</div>
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
