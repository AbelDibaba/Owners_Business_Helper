import * as React from 'react';
import { Drawer as DrawerPrimitive } from 'vaul';
import { cn } from '../../lib/utils.ts';

// shadcn/ui Drawer (vaul): the phone bottom sheet. It slides up from the bottom edge, where the
// Add button that opens it sits (origin-aware).
export const Drawer = DrawerPrimitive.Root;
export const DrawerTrigger = DrawerPrimitive.Trigger;
export const DrawerClose = DrawerPrimitive.Close;

export function DrawerContent({ className, children, ...props }: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  return (
    <DrawerPrimitive.Portal>
      <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45" />
      <DrawerPrimitive.Content
        className={cn('fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85vh] max-w-lg flex-col rounded-t-[20px] border bg-card px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-card-foreground', className)}
        {...props}
      >
        <div aria-hidden className="mx-auto mb-3 h-1 w-9 shrink-0 rounded-full bg-input" />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  );
}

export function DrawerTitle({ className, ...props }: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return <DrawerPrimitive.Title className={cn('text-xl font-bold', className)} {...props} />;
}

export function DrawerDescription({ className, ...props }: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return <DrawerPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />;
}
