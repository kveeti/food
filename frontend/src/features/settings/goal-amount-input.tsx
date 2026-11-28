import { forwardRef, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & {
  unit: string;
  error?: boolean;
};

export const GoalAmountInput = forwardRef<HTMLInputElement, Props>(
  function GoalAmountInput({ unit, error, className, ...props }, ref) {
    return (
      <span
        className={`flex min-w-0 items-center gap-2 rounded-xl bg-[var(--input-bg)] px-3 outline-2 outline-transparent outline-offset-[-1px] hover:bg-[var(--input-bg-alt)] has-[input:focus-visible]:outline-[var(--input-ring-active)] has-[input[aria-invalid=true]]:outline-[var(--input-invalid-ring)] ${className ?? ""}`}
      >
        <input
          {...props}
          ref={ref}
          aria-invalid={error || undefined}
          className="h-10 w-full min-w-0 flex-1 border-0 bg-transparent p-0 font-[inherit] text-right text-gray-1000 tabular-nums outline-none placeholder:text-[var(--input-placeholder)]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none shrink-0 text-xs text-gray-600"
        >
          {unit}
        </span>
      </span>
    );
  },
);
