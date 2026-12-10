import { cloneElement, lazy, Suspense, type ReactElement, type ReactNode } from "react";

export interface HintProps {
  /** The element hovered or focused; it works without its tooltip while that loads. */
  readonly trigger: ReactElement<{ children?: ReactNode }>;
  readonly text: ReactNode;
  readonly children: ReactNode;
}

const HintTooltip = lazy(() => import("./tooltip"));

/** A tooltip whose code loads after the page has, since nothing on it waits for one. */
export function Hint(props: HintProps) {
  return (
    <Suspense fallback={cloneElement(props.trigger, undefined, props.children)}>
      <HintTooltip {...props} />
    </Suspense>
  );
}
