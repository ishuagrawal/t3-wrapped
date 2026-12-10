import { ProviderDriverKind } from "@t3tools/contracts";

import { cn } from "~/lib/utils";
import { AntigravityIcon, ClaudeAI, type Icon, OpenAI } from "../Icons";
import { PROVIDER_ICONS } from "../providerIcons";
import { ProviderPackageIcon } from "./ProviderPackageIcon";

const ICONS: Partial<Record<ProviderDriverKind, Icon>> = {
  [ProviderDriverKind.make("codex")]: OpenAI,
  [ProviderDriverKind.make("claudeAgent")]: ClaudeAI,
  [ProviderDriverKind.make("antigravity")]: AntigravityIcon,
};

/** A provider's logo, or its initial where it has none. */
export function ProviderInstanceIcon({
  driverKind,
  displayName,
  className,
  iconClassName,
}: {
  readonly driverKind: ProviderDriverKind;
  readonly displayName: string;
  readonly className?: string;
  readonly iconClassName?: string;
}) {
  const packageIcon = PROVIDER_ICONS[driverKind];
  const Logo = ICONS[driverKind];
  return (
    <span
      className={cn(
        "relative isolate z-30 inline-flex shrink-0 items-center justify-center overflow-visible",
        className,
      )}
    >
      {packageIcon ? (
        <ProviderPackageIcon
          icon={packageIcon}
          className={cn("size-5 shrink-0", iconClassName)}
          aria-hidden
        />
      ) : Logo ? (
        <Logo className={cn("size-5 shrink-0", iconClassName)} aria-hidden />
      ) : (
        <span className={cn("text-3xs leading-none font-semibold", iconClassName)}>
          {displayName.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}
