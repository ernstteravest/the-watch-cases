import { statusLabels } from "@/lib/orders/admin-rules";
import type { OrderStatus } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";

const tones: Record<OrderStatus, string> = {
  pending_payment: "bg-sand text-muted",
  paid: "bg-[#fdf3dc] text-[#7a5200]",
  in_production: "bg-[#e8eef7] text-[#24406b]",
  shipped: "bg-[#e7f0ea] text-[#1f5a35]",
  delivered: "bg-[#e7f0ea] text-[#1f5a35]",
  cancelled: "bg-sand text-muted",
  refunded: "bg-[#fbeee8] text-accent-strong",
};

export function OrderStatusBadge({ status, className }: { status: OrderStatus; className?: string }) {
  return (
    <span className={cn("rounded-pill px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", tones[status], className)}>
      {statusLabels[status]}
    </span>
  );
}
