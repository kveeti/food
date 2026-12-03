import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { BarcodeDetector } from "barcode-detector/ponyfill";
import { AnimatePresence, motion } from "framer-motion";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import barcodeWasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";

import { ApiError } from "../../api/api.ts";
import { type Food, useFoodBarcodeLookup } from "../../api/food.ts";
import { useIsDesktop } from "../../lib/use-is-desktop.ts";
import { useIsReducedMotion } from "../../lib/use-is-reduced-motion.ts";
import { Button } from "../../ui/button/button.tsx";

import styles from "./barcode-scanner.module.css";

const temporaryNoticeMs = 2_400;

type Camera = { stream?: MediaStream; error?: unknown };

type ScannerStatus = {
  message: string;
  isError: boolean;
  isTemporary?: boolean;
  onRetry?: () => void;
};

type Torch = { torch?: boolean };

export function BarcodeScanner({
  onSelect,
}: {
  onSelect: (food: Food) => void;
}) {
  const isDesktop = useIsDesktop();
  const [isOpen, setIsOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);

  function select(food: Food) {
    setIsOpen(false);
    onSelect(food);
  }

  const trigger = {
    "aria-label": "Scan barcode",
    className:
      "grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl bg-gray-150 text-gray-800 outline-2 outline-transparent outline-offset-2 hover:bg-gray-250 focus-visible:outline-gray-500",
    children: <BarcodeIcon />,
  };

  const session = (
    <ScannerSession
      key={attempt}
      isOpen={isOpen}
      onSelect={select}
      onClose={() => setIsOpen(false)}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );

  return isDesktop ? (
    <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
      <Dialog.Trigger {...trigger} />
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup className={`${styles.popup} shadow-2xl`}>
            <Dialog.Title className="sr-only">Scan barcode</Dialog.Title>
            {session}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  ) : (
    <Drawer.Root open={isOpen} onOpenChange={setIsOpen} swipeDirection="right">
      <Drawer.Trigger {...trigger} />
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-[100000] bg-black/10 opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-[ending-style]:opacity-0 data-[ending-style]:[transition-duration:calc(var(--drawer-swipe-strength)*400ms)] data-[starting-style]:opacity-0 data-[swiping]:duration-0 motion-reduce:transition-none" />
        <Drawer.Viewport className="pointer-events-none fixed inset-0 z-[100001] flex justify-end">
          <Drawer.Popup className="pointer-events-auto h-full w-full max-w-md translate-x-[var(--drawer-swipe-movement-x)] overflow-hidden bg-black shadow-2xl outline-none transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform data-[ending-style]:translate-x-full data-[ending-style]:[transition-duration:calc(var(--drawer-swipe-strength)*400ms)] data-[starting-style]:translate-x-full data-[swiping]:select-none motion-reduce:transition-none">
            <Drawer.Title className="sr-only">Scan barcode</Drawer.Title>
            {session}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function ScannerSession(props: {
  isOpen: boolean;
  onSelect: (food: Food) => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const camera = useCamera();
  const detector = useBarcodeDetectorQuery();
  const startError = camera.error ?? detector.error;

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = camera.stream ?? null;
  }, [camera.stream]);

  return (
    <div className="relative size-full overflow-hidden bg-black">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className="absolute inset-0 size-full max-w-none object-cover"
      />
      {!camera.stream && !camera.error && (
        <div className="absolute inset-0 grid place-items-center p-4 text-center text-sm font-medium text-white">
          Starting camera…
        </div>
      )}
      <div className="absolute inset-x-6 bottom-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-wrap items-end gap-4">
        <button
          type="button"
          aria-label="Close barcode scanner"
          onClick={props.onClose}
          className={`${overlayButtonClassName} bg-gray-150/50 text-gray-900`}
        >
          <CloseIcon />
        </button>
        {props.isOpen && detector.data && !camera.error ? (
          <BarcodeReader
            videoRef={videoRef}
            detector={detector.data}
            onSelect={props.onSelect}
          />
        ) : (
          <ScannerNotice
            status={
              startError
                ? {
                    message: cameraErrorMessage(startError),
                    isError: true,
                    onRetry: props.onRetry,
                  }
                : undefined
            }
          />
        )}
        {camera.stream && (
          <TorchButton track={camera.stream.getVideoTracks()[0]} />
        )}
      </div>
    </div>
  );
}

function BarcodeReader(props: {
  videoRef: RefObject<HTMLVideoElement | null>;
  detector: BarcodeDetector;
  onSelect: (food: Food) => void;
}) {
  const { videoRef, detector } = props;
  const lookup = useFoodBarcodeLookup();
  const failedBarcode = lookup.isError ? lookup.variables : undefined;
  const failedAt = lookup.submittedAt;

  function lookUp(barcode: string) {
    lookup.mutate(barcode, { onSuccess: props.onSelect });
  }

  const onDetect = useEffectEvent(lookUp);

  useEffect(() => {
    if (lookup.isPending) return;

    let isStopped = false;
    let timer: number | undefined;

    const scan = async () => {
      const video = videoRef.current;
      if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const barcodes = await detector.detect(video).catch(() => []);
        if (isStopped) return;

        const barcode = barcodes.find(
          (barcode) =>
            barcode.rawValue !== failedBarcode ||
            Date.now() - failedAt > temporaryNoticeMs,
        );
        if (barcode) {
          onDetect(barcode.rawValue);
          return;
        }
      }
      timer = window.setTimeout(() => void scan(), 100);
    };

    void scan();
    return () => {
      isStopped = true;
      window.clearTimeout(timer);
    };
  }, [videoRef, detector, lookup.isPending, failedBarcode, failedAt]);

  const status: ScannerStatus | undefined = lookup.isPending
    ? { message: `Looking up ${lookup.variables}…`, isError: false }
    : lookup.isError
      ? lookup.error instanceof ApiError && lookup.error.status === 404
        ? {
            message: `No food with barcode ${lookup.variables}`,
            isError: false,
            isTemporary: true,
          }
        : {
            message: `Error looking up ${lookup.variables}.`,
            isError: true,
            onRetry: () => lookUp(lookup.variables),
          }
      : undefined;

  return <ScannerNotice status={status} />;
}

const overlayButtonClassName =
  "grid size-14 shrink-0 cursor-pointer place-items-center rounded-2xl border border-gray-500/30 shadow-float outline-2 outline-transparent outline-offset-2 backdrop-blur-md focus-visible:outline-gray-500";

function useCamera() {
  const [camera, setCamera] = useState<Camera>({});

  useEffect(() => {
    let isStopped = false;
    let stream: MediaStream | undefined;

    async function start() {
      try {
        const startedStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        if (isStopped) {
          stopStream(startedStream);
          return;
        }
        stream = startedStream;
        setCamera({ stream });
      } catch (error) {
        if (!isStopped) setCamera({ error });
      }
    }

    void start();
    return () => {
      isStopped = true;
      stopStream(stream);
    };
  }, []);

  return camera;
}

function useBarcodeDetectorQuery() {
  return useQuery({
    queryKey: ["barcode-detector"],
    queryFn: async () => {
      const { BarcodeDetector, prepareZXingModule } =
        await import("barcode-detector/ponyfill");
      await prepareZXingModule({
        overrides: {
          locateFile: (path: string) =>
            path.endsWith(".wasm") ? barcodeWasmUrl : path,
        },
        fireImmediately: true,
      });
      return new BarcodeDetector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e"],
      });
    },
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
}

function TorchButton({ track }: { track: MediaStreamTrack }) {
  const torch = useMutation({
    mutationFn: (isOn: boolean) =>
      track.applyConstraints({
        advanced: [{ torch: isOn } as MediaTrackConstraintSet],
      }),
  });
  const capabilities = track.getCapabilities() as Torch;
  const isOn = (track.getSettings() as Torch).torch === true;

  if (!capabilities.torch) return null;

  return (
    <button
      type="button"
      aria-label="Flash"
      aria-pressed={isOn}
      onClick={() => torch.mutate(!isOn)}
      className={`${overlayButtonClassName} ml-auto ${isOn ? "bg-gray-900/90 text-gray-150" : "bg-gray-150/50 text-gray-900"}`}
    >
      <FlashIcon />
    </button>
  );
}

function ScannerNotice({ status }: { status: ScannerStatus | undefined }) {
  const isReducedMotion = useIsReducedMotion();
  const hidden = {
    opacity: 0,
    scale: isReducedMotion ? 1 : 0.96,
    filter: isReducedMotion ? "blur(0px)" : "blur(3px)",
  };

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`grid min-w-0 items-end ${status?.isError || status?.isTemporary ? "order-first basis-full" : "flex-1"}`}
    >
      <AnimatePresence initial={false}>
        {status && (
          <motion.div
            key={status.message}
            className={`col-start-1 row-start-1 flex min-h-14 items-center justify-between gap-4 rounded-2xl border py-2 pr-2 pl-4 shadow-float backdrop-blur-md ${status.isError ? "border-danger-border bg-danger-surface/80" : "border-gray-500/30 bg-gray-150/50"}`}
            initial={hidden}
            animate={{
              opacity: status.isTemporary ? [0, 1, 1, 0] : 1,
              scale: 1,
              filter: "blur(0px)",
            }}
            exit={hidden}
            transition={{
              duration: isReducedMotion ? 0 : 0.2,
              ease: [0.16, 1, 0.3, 1],
              opacity: status.isTemporary
                ? {
                    duration: temporaryNoticeMs / 1000,
                    times: [0, 0.1, 0.9, 1],
                  }
                : undefined,
            }}
          >
            <p
              className={`text-sm ${status.isError ? "text-danger-fg" : "text-gray-900"}`}
            >
              {status.message}
            </p>
            {status.onRetry && (
              <Button type="button" variant="outline" onClick={status.onRetry}>
                Try again
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function stopStream(stream: MediaStream | undefined) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

function cameraErrorMessage(error: unknown) {
  if (!window.isSecureContext) {
    return "Camera scanning is not available. Check that this page uses HTTPS.";
  }
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Camera access was blocked. Allow it in your browser and try again.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No camera was found.";
  }
  return "Could not start the barcode scanner.";
}

function BarcodeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 5v14M7 5v14M11 5v14M14 5v14M17 5v14M20 5v14" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function FlashIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M13 2 5 14h7l-1 8 8-12h-7l1-8Z" />
    </svg>
  );
}
