"use client";

import * as LabelPrimitive from "@radix-ui/react-label";
import * as React from "react";

import { cn } from "@/lib/cn";

/**
 * Hotel PMS — Label (shadcn/ui, task 3.6, Req 14.11, 14.12).
 *
 * Radix Label primitive: связывает текст с контролом через `htmlFor`,
 * обеспечивая доступность форм. `peer-disabled` гасит лейбл вместе с
 * задизейбленным input'ом.
 */
const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn(
      "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
      className,
    )}
    {...props}
  />
));
Label.displayName = LabelPrimitive.Root.displayName;

export { Label };
