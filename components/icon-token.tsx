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
  className
}: {
  color?: string;
  name: string;
  className?: string;
}) {
  const Component = iconMap[name] ?? Sparkles;

  return (
    <span
      className={cn(
        "inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-container-low",
        className
      )}
      style={color ? { color } : undefined}
    >
      <Component className="h-5 w-5" strokeWidth={2.2} />
    </span>
  );
}
