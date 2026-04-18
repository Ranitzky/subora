import type { LucideIcon } from "lucide-react";
import {
  BellRing,
  CircleDollarSign,
  Code2,
  Dumbbell,
  Film,
  Music4,
  ReceiptText,
  Sparkles,
  Tv,
  WalletCards,
  Wrench,
  Zap
} from "lucide-react";

import { getServiceIcon } from "@/lib/service-icons";
import { cn } from "@/lib/utils";

const iconMap: Record<string, LucideIcon> = {
  BellRing,
  CircleDollarSign,
  Code2,
  Dumbbell,
  Film,
  Music4,
  ReceiptText,
  Sparkles,
  Tv,
  WalletCards,
  Wrench,
  Zap
};

export function IconToken({
  color,
  name,
  serviceName,
  className
}: {
  color?: string;
  name: string;
  serviceName?: string | null;
  className?: string;
}) {
  const brandIcon = getServiceIcon(serviceName);
  const Component = iconMap[name] ?? Sparkles;
  const iconColor = brandIcon?.hex ? `#${brandIcon.hex}` : color;

  return (
    <span
      className={cn(
        "inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-container-low",
        className
      )}
      style={iconColor ? { color: iconColor } : undefined}
    >
      {brandIcon ? (
        <svg aria-hidden="true" className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
          <path d={brandIcon.path} />
        </svg>
      ) : (
        <Component className="h-5 w-5" strokeWidth={2.2} />
      )}
    </span>
  );
}
